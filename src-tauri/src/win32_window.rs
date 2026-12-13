//! PC Windows HWND discovery, UIPI privilege inspection & sanctioned UAC relaunch helper.

use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PcWindowInfo {
    pub hwnd: usize,
    pub pid: u32,
    pub process_name: String,
    pub title: String,
    pub class_name: String,
    pub is_sky_candidate: bool,
    pub is_elevated: bool,
    pub uipi_blocked: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrivilegeStatus {
    pub self_elevated: bool,
}

#[cfg(windows)]
pub fn is_current_process_elevated() -> bool {
    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
    use windows_sys::Win32::Security::{
        GetTokenInformation, TokenElevation, TOKEN_ELEVATION, TOKEN_QUERY,
    };
    use windows_sys::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};

    unsafe {
        let mut token: HANDLE = std::ptr::null_mut();
        if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) == 0 {
            return false;
        }
        let mut elev = TOKEN_ELEVATION { TokenIsElevated: 0 };
        let mut ret_len: u32 = 0;
        let ok = GetTokenInformation(
            token,
            TokenElevation,
            (&mut elev as *mut TOKEN_ELEVATION).cast(),
            std::mem::size_of::<TOKEN_ELEVATION>() as u32,
            &mut ret_len,
        );
        CloseHandle(token);
        ok != 0 && elev.TokenIsElevated != 0
    }
}

#[cfg(not(windows))]
pub fn is_current_process_elevated() -> bool {
    false
}

#[cfg(windows)]
pub fn query_pid_info(pid: u32, self_elevated: bool) -> (String, bool) {
    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
    use windows_sys::Win32::Security::{
        GetTokenInformation, TokenElevation, TOKEN_ELEVATION, TOKEN_QUERY,
    };
    use windows_sys::Win32::System::Threading::{
        OpenProcess, OpenProcessToken, QueryFullProcessImageNameW,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };

    unsafe {
        let h_proc = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if h_proc.is_null() {
            // Unable to open with limited info from a standard process strongly implies elevated/protected
            return (String::new(), !self_elevated);
        }

        // Read executable basename
        let mut path_buf = vec![0u16; 512];
        let mut path_len = path_buf.len() as u32;
        let proc_name = if QueryFullProcessImageNameW(h_proc, 0, path_buf.as_mut_ptr(), &mut path_len)
            != 0
            && path_len > 0
        {
            let full = String::from_utf16_lossy(&path_buf[..path_len as usize]);
            full.rsplit(['\\', '/']).next().unwrap_or(&full).to_string()
        } else {
            String::new()
        };

        // Read elevation token
        let mut h_tok: HANDLE = std::ptr::null_mut();
        let elevated = if OpenProcessToken(h_proc, TOKEN_QUERY, &mut h_tok) != 0 {
            let mut elev = TOKEN_ELEVATION { TokenIsElevated: 0 };
            let mut ret_len: u32 = 0;
            let ok = GetTokenInformation(
                h_tok,
                TokenElevation,
                (&mut elev as *mut TOKEN_ELEVATION).cast(),
                std::mem::size_of::<TOKEN_ELEVATION>() as u32,
                &mut ret_len,
            );
            CloseHandle(h_tok);
            ok != 0 && elev.TokenIsElevated != 0
        } else {
            // Access denied opening process token from medium integrity -> process is elevated
            !self_elevated
        };

        CloseHandle(h_proc);
        (proc_name, elevated)
    }
}

#[cfg(windows)]
pub fn list_visible_windows() -> Vec<PcWindowInfo> {
    use windows_sys::Win32::Foundation::{BOOL, HWND, LPARAM};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetClassNameW, GetWindowTextLengthW, GetWindowTextW,
        GetWindowThreadProcessId, IsWindowVisible,
    };

    struct EnumCtx {
        self_elevated: bool,
        list: Vec<PcWindowInfo>,
    }

    unsafe extern "system" fn enum_cb(hwnd: HWND, lparam: LPARAM) -> BOOL {
        if IsWindowVisible(hwnd) == 0 {
            return 1;
        }
        let title_len = GetWindowTextLengthW(hwnd);
        if title_len <= 0 {
            return 1;
        }

        let mut title_buf = vec![0u16; (title_len + 1) as usize];
        let copied = GetWindowTextW(hwnd, title_buf.as_mut_ptr(), title_buf.len() as i32);
        if copied <= 0 {
            return 1;
        }
        let title = String::from_utf16_lossy(&title_buf[..copied as usize])
            .trim()
            .to_string();
        if title.is_empty() {
            return 1;
        }

        let mut cls_buf = vec![0u16; 128];
        let cls_len = GetClassNameW(hwnd, cls_buf.as_mut_ptr(), cls_buf.len() as i32);
        let class_name = if cls_len > 0 {
            String::from_utf16_lossy(&cls_buf[..cls_len as usize])
        } else {
            String::new()
        };

        let mut pid: u32 = 0;
        GetWindowThreadProcessId(hwnd, &mut pid);

        let ctx = &mut *(lparam as *mut EnumCtx);
        let (process_name, is_elevated) = if pid > 0 {
            query_pid_info(pid, ctx.self_elevated)
        } else {
            (String::new(), false)
        };

        let lower_title = title.to_lowercase();
        let lower_proc = process_name.to_lowercase();
        let is_browser_or_ide = matches!(
            lower_proc.as_str(),
            "chrome.exe"
                | "msedge.exe"
                | "firefox.exe"
                | "brave.exe"
                | "code.exe"
                | "cursor.exe"
                | "t3 code.exe"
                | "electron.exe"
                | "windowsterminal.exe"
                | "pwsh.exe"
        );

        let is_native_sky =
            class_name == "TgcMainWindow" || lower_proc == "sky.exe";
        let is_title_sky = !is_browser_or_ide
            && !lower_title.contains("sky-tune")
            && (title.contains("光·遇")
                || title.contains("光遇")
                || lower_title == "sky"
                || lower_title.contains("sky: children of the light")
                || lower_title.contains("thatgamecompany"));

        let is_sky_candidate = is_native_sky || is_title_sky;
        let uipi_blocked = is_elevated && !ctx.self_elevated;

        ctx.list.push(PcWindowInfo {
            hwnd: hwnd as usize,
            pid,
            process_name,
            title,
            class_name,
            is_sky_candidate,
            is_elevated,
            uipi_blocked,
        });
        1
    }

    let self_elevated = is_current_process_elevated();
    let mut ctx = EnumCtx {
        self_elevated,
        list: Vec::new(),
    };
    unsafe {
        EnumWindows(Some(enum_cb), (&mut ctx as *mut EnumCtx) as LPARAM);
    }

    // Sort native TgcMainWindow / Sky.exe first, then other Sky candidates, then alphabetical
    ctx.list.sort_by(|a, b| {
        let a_native = a.class_name == "TgcMainWindow" || a.process_name.eq_ignore_ascii_case("Sky.exe");
        let b_native = b.class_name == "TgcMainWindow" || b.process_name.eq_ignore_ascii_case("Sky.exe");
        b_native
            .cmp(&a_native)
            .then_with(|| b.is_sky_candidate.cmp(&a.is_sky_candidate))
            .then_with(|| a.title.to_lowercase().cmp(&b.title.to_lowercase()))
    });
    ctx.list
}

#[cfg(not(windows))]
pub fn list_visible_windows() -> Vec<PcWindowInfo> {
    Vec::new()
}

/// Request Windows UAC elevation by launching a new elevated instance of the current executable
/// via the standard documented `ShellExecuteW(..., "runas", ...)` shell verb.
#[cfg(windows)]
pub fn relaunch_as_admin() -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::UI::Shell::ShellExecuteW;
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

    let exe = std::env::current_exe().map_err(|e| format!("current_exe failed: {e}"))?;
    let verb: Vec<u16> = "runas\0".encode_utf16().collect();
    let file: Vec<u16> = exe
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();

    let h_inst = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            verb.as_ptr(),
            file.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            SW_SHOWNORMAL,
        )
    };
    if (h_inst as isize) <= 32 {
        return Err("UAC elevation was cancelled or rejected by Windows.".to_string());
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn relaunch_as_admin() -> Result<(), String> {
    Err("UAC elevation is only supported on Windows.".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn enumerates_windows_without_panic() {
        let wins = list_visible_windows();
        for w in &wins {
            assert!(!w.title.is_empty());
            assert_ne!(w.hwnd, 0);
        }
        if let Some(first) = wins.first() {
            println!(
                "Top window: title={:?} proc={:?} class={:?} hwnd=0x{:X} sky={} elev={} uipi_blocked={}",
                first.title,
                first.process_name,
                first.class_name,
                first.hwnd,
                first.is_sky_candidate,
                first.is_elevated,
                first.uipi_blocked
            );
        }
    }
}
