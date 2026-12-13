//! PC Windows Window-Handle (HWND) Keyboard Simulation Auto-Play Engine for Sky: Children of the Light.
//!
//! Features:
//! - Three Win32 dispatch modes:
//!   1. `foreground_send_input`: Focuses target HWND (`SetForegroundWindow`) + hardware scan-code
//!      `SendInput(KEYEVENTF_SCANCODE)` + live foreground focus guard (auto-pauses on Alt-Tab!).
//!      Recommended for native Vulkan/DX12 Sky PC (`TgcMainWindow` / `Sky.exe`).
//!   2. `post_message`: Background `PostMessageW(hwnd, WM_KEYDOWN/WM_KEYUP, vk, lparam_with_scancode)`
//!      without stealing focus (works on emulators & Win32 message-loop games).
//!   3. `foreground_post_message`: Focuses target HWND and delivers `PostMessageW`.
//! - Three 15-key PC layouts (`yuiop`, `qwert`, `12345`) + optional custom 15-key override.
//! - `<1ms` precision scheduler (`timeBeginPeriod(1)` + hybrid sleep/spin-wait) with non-blocking
//!   key-release queue (preserves exact chord & fast 16th-note timing, zero stuck keys on stop!).
//! - Global emergency hotkeys polled via `GetAsyncKeyState`: `F8` = Emergency Stop, `F9` = Pause/Resume.

use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DispatchMode {
    ForegroundSendInput,
    PostMessage,
    ForegroundPostMessage,
}

impl DispatchMode {
    pub fn as_str(&self) -> &'static str {
        match self {
            DispatchMode::ForegroundSendInput => "foreground_send_input",
            DispatchMode::PostMessage => "post_message",
            DispatchMode::ForegroundPostMessage => "foreground_post_message",
        }
    }

    pub fn requires_foreground(&self) -> bool {
        matches!(
            self,
            DispatchMode::ForegroundSendInput | DispatchMode::ForegroundPostMessage
        )
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoPlayNote {
    pub time_ms: u64,
    pub key_idx: u8,
    pub layer: u8,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoPlayStartRequest {
    pub target_hwnd: usize,
    pub dispatch_mode: DispatchMode,
    pub key_layout: String,
    pub custom_keys: Option<Vec<String>>,
    pub speed: f64,
    pub start_time_ms: u64,
    pub hold_ms: Option<u64>,
    pub countdown_sec: Option<u32>,
    pub pause_on_focus_loss: Option<bool>,
    pub notes: Vec<AutoPlayNote>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TestKeyRequest {
    pub target_hwnd: usize,
    pub dispatch_mode: DispatchMode,
    pub key_layout: String,
    pub custom_keys: Option<Vec<String>>,
    pub key_idx: u8,
    pub hold_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TestKeyResult {
    pub ok: bool,
    pub key_idx: u8,
    pub key_label: String,
    pub vk: u16,
    pub scancode: u16,
    pub dispatch_mode: String,
    pub window_valid: bool,
    pub uipi_blocked: bool,
    pub foreground_matched: bool,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoPlayStatePayload {
    pub status: String, // idle | countdown | playing | paused | stopped | finished | error
    pub countdown_remaining: u32,
    pub current_time_ms: u64,
    pub total_duration_ms: u64,
    pub notes_sent: usize,
    pub total_notes: usize,
    pub target_hwnd: usize,
    pub dispatch_mode: String,
    pub message: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoPlayNoteEvent {
    pub key_idx: u8,
    pub layer: u8,
    pub time_ms: u64,
}

/// Convert a single character label (e.g. "y", ";", ",", ".", "/", "1") into a Win32 Virtual-Key code.
pub fn char_to_vk(s: &str) -> Option<u16> {
    let ch = s.trim().chars().next()?;
    let upper = ch.to_ascii_uppercase();
    match upper {
        'A'..='Z' => Some(upper as u16),
        '0'..='9' => Some(upper as u16),
        ';' | ':' => Some(0xBA), // VK_OEM_1
        '=' | '+' => Some(0xBB), // VK_OEM_PLUS
        ',' | '<' => Some(0xBC), // VK_OEM_COMMA
        '-' | '_' => Some(0xBD), // VK_OEM_MINUS
        '.' | '>' => Some(0xBE), // VK_OEM_PERIOD
        '/' | '?' => Some(0xBF), // VK_OEM_2
        '[' | '{' => Some(0xDB), // VK_OEM_4
        ']' | '}' => Some(0xDD), // VK_OEM_6
        _ => None,
    }
}

/// Build the 15-key Win32 Virtual-Key table for the selected PC keyboard layout.
pub fn build_vk_table(layout: &str, custom_keys: Option<&[String]>) -> Result<([u16; 15], [String; 15]), String> {
    let raw_labels: Vec<String> = if let Some(custom) = custom_keys {
        if custom.len() == 15 {
            custom.to_vec()
        } else {
            return Err(format!("custom_keys must have 15 entries, got {}", custom.len()));
        }
    } else {
        let preset: [&str; 15] = match layout.to_lowercase().as_str() {
            "qwert" => [
                "Q", "W", "E", "R", "T",
                "A", "S", "D", "F", "G",
                "Z", "X", "C", "V", "B",
            ],
            "12345" => [
                "1", "2", "3", "4", "5",
                "Q", "W", "E", "R", "T",
                "A", "S", "D", "F", "G",
            ],
            _ => [
                "Y", "U", "I", "O", "P",
                "H", "J", "K", "L", ";",
                "N", "M", ",", ".", "/",
            ],
        };
        preset.iter().map(|s| (*s).to_string()).collect()
    };

    let mut vks = [0u16; 15];
    let mut labels: [String; 15] = std::array::from_fn(|_| String::new());
    for (i, lbl) in raw_labels.iter().enumerate() {
        let vk = char_to_vk(lbl).ok_or_else(|| format!("Unsupported key label at slot {i}: {lbl:?}"))?;
        vks[i] = vk;
        labels[i] = lbl.to_ascii_uppercase();
    }
    Ok((vks, labels))
}

#[cfg(windows)]
mod win32_input {
    use super::DispatchMode;
    use crate::win32_window::{is_current_process_elevated, query_pid_info};
    use windows_sys::Win32::Foundation::HWND;
    use windows_sys::Win32::Media::{timeBeginPeriod, timeEndPeriod};
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        GetAsyncKeyState, MapVirtualKeyW, SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT,
        KEYEVENTF_KEYUP, KEYEVENTF_SCANCODE, MAPVK_VK_TO_VSC, VK_F8, VK_F9,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, GetWindowThreadProcessId, IsIconic, IsWindow, PostMessageW,
        SetForegroundWindow, ShowWindow, SW_RESTORE, WM_KEYDOWN, WM_KEYUP,
    };

    pub struct HighResTimerGuard;

    impl HighResTimerGuard {
        pub fn enter() -> Self {
            unsafe {
                timeBeginPeriod(1);
            }
            Self
        }
    }

    impl Drop for HighResTimerGuard {
        fn drop(&mut self) {
            unsafe {
                timeEndPeriod(1);
            }
        }
    }

    pub fn is_window_valid(hwnd: usize) -> bool {
        if hwnd == 0 {
            return false;
        }
        unsafe { IsWindow(hwnd as HWND) != 0 }
    }

    pub fn check_uipi_blocked(hwnd: usize) -> bool {
        if hwnd == 0 {
            return false;
        }
        let self_elev = is_current_process_elevated();
        if self_elev {
            return false;
        }
        let mut pid: u32 = 0;
        unsafe {
            GetWindowThreadProcessId(hwnd as HWND, &mut pid);
        }
        if pid == 0 {
            return false;
        }
        let (_, target_elev) = query_pid_info(pid, self_elev);
        target_elev && !self_elev
    }

    pub fn focus_window(hwnd: usize) -> bool {
        if !is_window_valid(hwnd) {
            return false;
        }
        unsafe {
            let h = hwnd as HWND;
            if IsIconic(h) != 0 {
                ShowWindow(h, SW_RESTORE);
            }
            SetForegroundWindow(h);
            // Give DWM a tiny moment to complete focus switch
            for _ in 0..8 {
                if GetForegroundWindow() == h {
                    return true;
                }
                std::thread::sleep(std::time::Duration::from_millis(25));
            }
            GetForegroundWindow() == h
        }
    }

    pub fn is_foreground(hwnd: usize) -> bool {
        if hwnd == 0 {
            return false;
        }
        unsafe { GetForegroundWindow() == (hwnd as HWND) }
    }

    pub fn vk_to_scancode(vk: u16) -> u16 {
        unsafe { MapVirtualKeyW(vk as u32, MAPVK_VK_TO_VSC) as u16 }
    }

    /// Press or release a single key via the chosen Win32 dispatch mode.
    pub fn send_key_event(hwnd: usize, mode: DispatchMode, vk: u16, scancode: u16, is_up: bool) {
        unsafe {
            match mode {
                DispatchMode::ForegroundSendInput => {
                    let mut flags = KEYEVENTF_SCANCODE;
                    if is_up {
                        flags |= KEYEVENTF_KEYUP;
                    }
                    let input = INPUT {
                        r#type: INPUT_KEYBOARD,
                        Anonymous: INPUT_0 {
                            ki: KEYBDINPUT {
                                wVk: 0, // Pure hardware scan code mode (preferred by DirectX/Vulkan engines!)
                                wScan: scancode,
                                dwFlags: flags,
                                time: 0,
                                dwExtraInfo: 0,
                            },
                        },
                    };
                    SendInput(1, &input, std::mem::size_of::<INPUT>() as i32);
                }
                DispatchMode::PostMessage | DispatchMode::ForegroundPostMessage => {
                    let h = hwnd as HWND;
                    let scan_bits = ((scancode as usize) & 0xFF) << 16;
                    if !is_up {
                        let lparam = (1usize | scan_bits) as isize;
                        PostMessageW(h, WM_KEYDOWN, vk as usize, lparam);
                    } else {
                        // Bits 30 (previous key state = 1) & 31 (transition state = 1) + repeat=1
                        let lparam = (0xC000_0001usize | scan_bits) as isize;
                        PostMessageW(h, WM_KEYUP, vk as usize, lparam);
                    }
                }
            }
        }
    }

    /// Poll global hotkeys without hooks: returns (stop_f8_pressed, toggle_pause_f9_pressed).
    pub fn poll_global_hotkeys() -> (bool, bool) {
        unsafe {
            let f8 = (GetAsyncKeyState(VK_F8 as i32) as u16 & 0x8000) != 0;
            let f9 = (GetAsyncKeyState(VK_F9 as i32) as u16 & 0x8000) != 0;
            (f8, f9)
        }
    }
}

#[cfg(not(windows))]
mod win32_input {
    use super::DispatchMode;
    pub struct HighResTimerGuard;
    impl HighResTimerGuard {
        pub fn enter() -> Self { Self }
    }
    pub fn is_window_valid(_hwnd: usize) -> bool { false }
    pub fn check_uipi_blocked(_hwnd: usize) -> bool { false }
    pub fn focus_window(_hwnd: usize) -> bool { false }
    pub fn is_foreground(_hwnd: usize) -> bool { false }
    pub fn vk_to_scancode(_vk: u16) -> u16 { 0 }
    pub fn send_key_event(_hwnd: usize, _mode: DispatchMode, _vk: u16, _scancode: u16, _is_up: bool) {}
    pub fn poll_global_hotkeys() -> (bool, bool) { (false, false) }
}

struct ActiveSession {
    stop_flag: Arc<AtomicBool>,
    pause_flag: Arc<AtomicBool>,
    speed_bits: Arc<AtomicU64>,
}

pub struct AutoPlayManager {
    session: Mutex<Option<ActiveSession>>,
    state: Arc<Mutex<AutoPlayStatePayload>>,
}

impl Default for AutoPlayManager {
    fn default() -> Self {
        Self {
            session: Mutex::new(None),
            state: Arc::new(Mutex::new(AutoPlayStatePayload {
                status: "idle".to_string(),
                countdown_remaining: 0,
                current_time_ms: 0,
                total_duration_ms: 0,
                notes_sent: 0,
                total_notes: 0,
                target_hwnd: 0,
                dispatch_mode: DispatchMode::ForegroundSendInput.as_str().to_string(),
                message: None,
            })),
        }
    }
}

impl AutoPlayManager {
    pub fn get_status(&self) -> AutoPlayStatePayload {
        self.state.lock().unwrap().clone()
    }

    pub fn stop(&self) {
        if let Ok(mut guard) = self.session.lock() {
            if let Some(sess) = guard.take() {
                sess.stop_flag.store(true, Ordering::SeqCst);
            }
        }
    }

    pub fn set_paused(&self, paused: bool) -> bool {
        if let Ok(guard) = self.session.lock() {
            if let Some(sess) = guard.as_ref() {
                sess.pause_flag.store(paused, Ordering::SeqCst);
                return true;
            }
        }
        false
    }

    pub fn set_speed(&self, speed: f64) {
        let clamped = speed.clamp(0.25, 2.0);
        if let Ok(guard) = self.session.lock() {
            if let Some(sess) = guard.as_ref() {
                sess.speed_bits.store(clamped.to_bits(), Ordering::SeqCst);
            }
        }
    }

    pub fn test_single_key(&self, req: TestKeyRequest) -> Result<TestKeyResult, String> {
        if req.key_idx > 14 {
            return Err(format!("key_idx out of range (0..14): {}", req.key_idx));
        }
        let (vks, labels) = build_vk_table(&req.key_layout, req.custom_keys.as_deref())?;
        let vk = vks[req.key_idx as usize];
        let label = labels[req.key_idx as usize].clone();
        let scancode = win32_input::vk_to_scancode(vk);
        let valid = win32_input::is_window_valid(req.target_hwnd);
        let uipi_blocked = win32_input::check_uipi_blocked(req.target_hwnd);

        if !valid {
            return Ok(TestKeyResult {
                ok: false,
                key_idx: req.key_idx,
                key_label: label,
                vk,
                scancode,
                dispatch_mode: req.dispatch_mode.as_str().to_string(),
                window_valid: false,
                uipi_blocked,
                foreground_matched: false,
                message: "目标窗口句柄已失效，请刷新窗口列表重新选择。".to_string(),
            });
        }

        if uipi_blocked {
            return Ok(TestKeyResult {
                ok: false,
                key_idx: req.key_idx,
                key_label: label,
                vk,
                scancode,
                dispatch_mode: req.dispatch_mode.as_str().to_string(),
                window_valid: true,
                uipi_blocked: true,
                foreground_matched: false,
                message: "检测到目标窗口正以管理员权限运行（UIPI 隔离会拦截按键），请先点击「以管理员身份重启 Studio」。".to_string(),
            });
        }

        let mut fg_matched = true;
        if req.dispatch_mode.requires_foreground() {
            fg_matched = win32_input::focus_window(req.target_hwnd);
            if !fg_matched {
                return Ok(TestKeyResult {
                    ok: false,
                    key_idx: req.key_idx,
                    key_label: label,
                    vk,
                    scancode,
                    dispatch_mode: req.dispatch_mode.as_str().to_string(),
                    window_valid: true,
                    uipi_blocked: false,
                    foreground_matched: false,
                    message: "未能将光遇窗口切换至前台，请手动点击一下光遇窗口后再试。".to_string(),
                });
            }
            std::thread::sleep(Duration::from_millis(60));
        }

        let hold_ms = req.hold_ms.unwrap_or(50).clamp(15, 200);
        win32_input::send_key_event(req.target_hwnd, req.dispatch_mode, vk, scancode, false);
        std::thread::sleep(Duration::from_millis(hold_ms));
        win32_input::send_key_event(req.target_hwnd, req.dispatch_mode, vk, scancode, true);

        let msg = if req.dispatch_mode == DispatchMode::PostMessage {
            format!("已向后台句柄发送单键 {label} (VK=0x{vk:02X}, Scan=0x{scancode:02X})；如光遇无声，请切换为「前台句柄 + 硬件扫描码」。")
        } else {
            format!("已聚焦光遇窗口并触发硬件扫描码 {label} (VK=0x{vk:02X}, Scan=0x{scancode:02X})！")
        };

        Ok(TestKeyResult {
            ok: true,
            key_idx: req.key_idx,
            key_label: label,
            vk,
            scancode,
            dispatch_mode: req.dispatch_mode.as_str().to_string(),
            window_valid: true,
            uipi_blocked: false,
            foreground_matched: fg_matched,
            message: msg,
        })
    }

    pub fn start(&self, app: AppHandle, req: AutoPlayStartRequest) -> Result<AutoPlayStatePayload, String> {
        if !win32_input::is_window_valid(req.target_hwnd) {
            return Err("目标窗口句柄无效或已关闭，请先刷新并选择《光·遇》窗口。".to_string());
        }
        if win32_input::check_uipi_blocked(req.target_hwnd) {
            return Err(
                "目标《光·遇》进程具有管理员权限，受 Windows UIPI 保护当前无法投递按键；请点击「以管理员身份重启 Studio」后再弹奏。"
                    .to_string(),
            );
        }
        let (vks, _labels) = build_vk_table(&req.key_layout, req.custom_keys.as_deref())?;
        let scancodes: [u16; 15] = std::array::from_fn(|i| win32_input::vk_to_scancode(vks[i]));

        // Filter and sort notes from start_time_ms onward
        let mut queue: Vec<AutoPlayNote> = req
            .notes
            .into_iter()
            .filter(|n| n.key_idx <= 14 && n.time_ms >= req.start_time_ms)
            .collect();
        queue.sort_by_key(|n| (n.time_ms, n.key_idx));
        if queue.is_empty() {
            return Err("当前进度之后没有可弹奏的音符（请将进度条拖回开头）。".to_string());
        }

        // Stop any existing run cleanly first
        self.stop();

        let total_notes = queue.len();
        let total_duration_ms = queue.last().map(|n| n.time_ms + 500).unwrap_or(0);
        let hold_ms = req.hold_ms.unwrap_or(45).clamp(15, 160);
        let countdown_sec = req
            .countdown_sec
            .unwrap_or(if req.dispatch_mode.requires_foreground() { 2 } else { 0 })
            .min(10);
        let pause_on_focus_loss = req
            .pause_on_focus_loss
            .unwrap_or(req.dispatch_mode.requires_foreground());

        let stop_flag = Arc::new(AtomicBool::new(false));
        let pause_flag = Arc::new(AtomicBool::new(false));
        let speed_bits = Arc::new(AtomicU64::new(req.speed.clamp(0.25, 2.0).to_bits()));

        {
            let mut guard = self.session.lock().unwrap();
            *guard = Some(ActiveSession {
                stop_flag: Arc::clone(&stop_flag),
                pause_flag: Arc::clone(&pause_flag),
                speed_bits: Arc::clone(&speed_bits),
            });
        }

        let init_state = AutoPlayStatePayload {
            status: if countdown_sec > 0 { "countdown" } else { "playing" }.to_string(),
            countdown_remaining: countdown_sec,
            current_time_ms: req.start_time_ms,
            total_duration_ms,
            notes_sent: 0,
            total_notes,
            target_hwnd: req.target_hwnd,
            dispatch_mode: req.dispatch_mode.as_str().to_string(),
            message: Some(if countdown_sec > 0 {
                format!("{countdown_sec} 秒后自动切入光遇开始弹奏（按 F8 急停 / F9 暂停）")
            } else {
                "正在自动弹奏（按 F8 急停 / F9 暂停）".to_string()
            }),
        };
        {
            let mut st = self.state.lock().unwrap();
            *st = init_state.clone();
        }
        let _ = app.emit("autoplay:state", &init_state);

        let shared_state = Arc::clone(&self.state);
        let target_hwnd = req.target_hwnd;
        let dispatch_mode = req.dispatch_mode;
        let start_time_ms = req.start_time_ms;

        std::thread::spawn(move || {
            let _timer_guard = win32_input::HighResTimerGuard::enter();

            let emit_state = |status: &str,
                              countdown: u32,
                              cur_ms: u64,
                              sent: usize,
                              msg: Option<String>| {
                let payload = AutoPlayStatePayload {
                    status: status.to_string(),
                    countdown_remaining: countdown,
                    current_time_ms: cur_ms,
                    total_duration_ms,
                    notes_sent: sent,
                    total_notes,
                    target_hwnd,
                    dispatch_mode: dispatch_mode.as_str().to_string(),
                    message: msg,
                };
                if let Ok(mut s) = shared_state.lock() {
                    *s = payload.clone();
                }
                let _ = app.emit("autoplay:state", &payload);
            };

            // Track currently held keys: (release_instant, key_idx)
            let mut held_keys: Vec<(Instant, u8)> = Vec::with_capacity(16);
            let release_all = |held: &mut Vec<(Instant, u8)>| {
                for (_, kidx) in held.drain(..) {
                    win32_input::send_key_event(
                        target_hwnd,
                        dispatch_mode,
                        vks[kidx as usize],
                        scancodes[kidx as usize],
                        true,
                    );
                }
            };

            // Countdown phase
            let mut prev_f9 = false;
            for rem in (1..=countdown_sec).rev() {
                emit_state(
                    "countdown",
                    rem,
                    start_time_ms,
                    0,
                    Some(format!("{rem} 秒后切入《光·遇》开始弹奏（F8 急停）")),
                );
                let step_end = Instant::now() + Duration::from_secs(1);
                while Instant::now() < step_end {
                    let (f8, _) = win32_input::poll_global_hotkeys();
                    if f8 || stop_flag.load(Ordering::SeqCst) {
                        emit_state("stopped", 0, start_time_ms, 0, Some("已取消倒计时并停止。".to_string()));
                        return;
                    }
                    std::thread::sleep(Duration::from_millis(15));
                }
            }

            // Focus game window right before starting if foreground mode
            if dispatch_mode.requires_foreground() && !win32_input::focus_window(target_hwnd) {
                emit_state(
                    "error",
                    0,
                    start_time_ms,
                    0,
                    Some("无法将《光·遇》切至前台，请确认窗口未处于受限全屏状态后重试。".to_string()),
                );
                return;
            }
            if dispatch_mode.requires_foreground() {
                std::thread::sleep(Duration::from_millis(80));
            }

            let mut song_pos_ms: f64 = start_time_ms as f64;
            let mut last_wall = Instant::now();
            let mut last_ui_emit = Instant::now();
            let mut idx: usize = 0;
            let mut was_paused = false;

            emit_state(
                "playing",
                0,
                start_time_ms,
                0,
                Some("自动弹奏中…（F8 急停 · F9 暂停/继续）".to_string()),
            );

            loop {
                let now = Instant::now();

                // 1. Check stop flag, window validity, and F8/F9 global hotkeys
                let (f8, f9) = win32_input::poll_global_hotkeys();
                if f8 || stop_flag.load(Ordering::SeqCst) {
                    release_all(&mut held_keys);
                    emit_state(
                        "stopped",
                        0,
                        song_pos_ms as u64,
                        idx,
                        Some(if f8 {
                            "已通过全局热键 F8 急停并释放所有按键。".to_string()
                        } else {
                            "已停止自动弹奏。".to_string()
                        }),
                    );
                    return;
                }
                if f9 && !prev_f9 {
                    let cur = pause_flag.load(Ordering::SeqCst);
                    pause_flag.store(!cur, Ordering::SeqCst);
                }
                prev_f9 = f9;

                if !win32_input::is_window_valid(target_hwnd) {
                    release_all(&mut held_keys);
                    emit_state("stopped", 0, song_pos_ms as u64, idx, Some("目标窗口已关闭，自动停止。".to_string()));
                    return;
                }

                // 2. Release any keys whose hold_ms elapsed
                let mut i = 0;
                while i < held_keys.len() {
                    if now >= held_keys[i].0 {
                        let (_, kidx) = held_keys.swap_remove(i);
                        win32_input::send_key_event(
                            target_hwnd,
                            dispatch_mode,
                            vks[kidx as usize],
                            scancodes[kidx as usize],
                            true,
                        );
                    } else {
                        i += 1;
                    }
                }

                // 3. Foreground focus safety guard
                if pause_on_focus_loss && dispatch_mode.requires_foreground() && !win32_input::is_foreground(target_hwnd) {
                    if !pause_flag.load(Ordering::SeqCst) {
                        pause_flag.store(true, Ordering::SeqCst);
                        release_all(&mut held_keys);
                        was_paused = true;
                        emit_state(
                            "paused",
                            0,
                            song_pos_ms as u64,
                            idx,
                            Some("检测到已切离《光·遇》窗口，已自动安全暂停（切回光遇后按 F9 或点击继续）。".to_string()),
                        );
                    }
                }

                // 4. Handle paused state cleanly
                if pause_flag.load(Ordering::SeqCst) {
                    if !was_paused {
                        release_all(&mut held_keys);
                        was_paused = true;
                        emit_state(
                            "paused",
                            0,
                            song_pos_ms as u64,
                            idx,
                            Some("已暂停（按 F9 或点击继续恢复，F8 停止）。".to_string()),
                        );
                    }
                    last_wall = Instant::now();
                    std::thread::sleep(Duration::from_millis(12));
                    continue;
                } else if was_paused {
                    if dispatch_mode.requires_foreground() {
                        win32_input::focus_window(target_hwnd);
                        std::thread::sleep(Duration::from_millis(50));
                    }
                    was_paused = false;
                    last_wall = Instant::now();
                    emit_state(
                        "playing",
                        0,
                        song_pos_ms as u64,
                        idx,
                        Some("已恢复自动弹奏（F8 急停 · F9 暂停）。".to_string()),
                    );
                }

                // 5. Advance musical clock using live speed multiplier
                let dt_ms = now.saturating_duration_since(last_wall).as_secs_f64() * 1000.0;
                last_wall = now;
                let live_speed = f64::from_bits(speed_bits.load(Ordering::Relaxed)).clamp(0.25, 2.0);
                song_pos_ms += dt_ms * live_speed;

                // 6. Fire all notes due at `song_pos_ms`
                while idx < queue.len() && (queue[idx].time_ms as f64) <= song_pos_ms {
                    let note = &queue[idx];
                    let kidx = note.key_idx;

                    // If this exact key is already held (rapid repeat), release cleanly before re-pressing
                    if let Some(pos) = held_keys.iter().position(|&(_, k)| k == kidx) {
                        held_keys.swap_remove(pos);
                        win32_input::send_key_event(
                            target_hwnd,
                            dispatch_mode,
                            vks[kidx as usize],
                            scancodes[kidx as usize],
                            true,
                        );
                        std::thread::sleep(Duration::from_millis(4));
                    }

                    win32_input::send_key_event(
                        target_hwnd,
                        dispatch_mode,
                        vks[kidx as usize],
                        scancodes[kidx as usize],
                        false,
                    );
                    held_keys.push((Instant::now() + Duration::from_millis(hold_ms), kidx));

                    let _ = app.emit(
                        "autoplay:note",
                        AutoPlayNoteEvent {
                            key_idx: kidx,
                            layer: note.layer,
                            time_ms: note.time_ms,
                        },
                    );
                    idx += 1;
                }

                // 7. Check completion (wait until all held keys are released)
                if idx >= queue.len() && held_keys.is_empty() {
                    emit_state(
                        "finished",
                        0,
                        total_duration_ms,
                        idx,
                        Some(format!("演奏完成！共精准触发 {idx} 个音符。")),
                    );
                    return;
                }

                // 8. Emit periodic UI playhead sync (~15Hz)
                if now.saturating_duration_since(last_ui_emit) >= Duration::from_millis(65) {
                    last_ui_emit = now;
                    emit_state("playing", 0, song_pos_ms as u64, idx, None);
                }

                // 9. Compute exact wait until next note or next key-up event (hybrid sleep / spin)
                let mut next_wait_ms: f64 = 10.0;
                if idx < queue.len() {
                    let rem_song = (queue[idx].time_ms as f64 - song_pos_ms).max(0.0);
                    next_wait_ms = next_wait_ms.min(rem_song / live_speed);
                }
                for (rel_t, _) in &held_keys {
                    let rem_rel = rel_t.saturating_duration_since(Instant::now()).as_secs_f64() * 1000.0;
                    next_wait_ms = next_wait_ms.min(rem_rel);
                }

                if next_wait_ms > 4.0 {
                    std::thread::sleep(Duration::from_millis((next_wait_ms - 2.0).min(8.0) as u64));
                } else if next_wait_ms > 0.4 {
                    std::thread::yield_now();
                }
            }
        });

        Ok(init_state)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_all_three_pc_keyboard_layouts() {
        let (y_vks, y_lbl) = build_vk_table("yuiop", None).unwrap();
        assert_eq!(y_vks[0], b'Y' as u16);
        assert_eq!(y_vks[9], 0xBA); // ';'
        assert_eq!(y_vks[12], 0xBC); // ','
        assert_eq!(y_vks[13], 0xBE); // '.'
        assert_eq!(y_vks[14], 0xBF); // '/'
        assert_eq!(y_lbl[14], "/");

        let (q_vks, _) = build_vk_table("qwert", None).unwrap();
        assert_eq!(q_vks[0], b'Q' as u16);
        assert_eq!(q_vks[14], b'B' as u16);

        let (n_vks, _) = build_vk_table("12345", None).unwrap();
        assert_eq!(n_vks[0], b'1' as u16);
        assert_eq!(n_vks[5], b'Q' as u16);
        assert_eq!(n_vks[14], b'G' as u16);
    }

    #[test]
    fn supports_custom_15_key_mapping_and_rejects_wrong_length() {
        let custom: Vec<String> = ["1","2","3","4","5","q","w","e","r","t","a","s","d","f","g"]
            .into_iter().map(String::from).collect();
        let (vks, _) = build_vk_table("yuiop", Some(&custom)).unwrap();
        assert_eq!(vks[0], b'1' as u16);
        assert!(build_vk_table("yuiop", Some(&custom[..5])).is_err());
    }
}
