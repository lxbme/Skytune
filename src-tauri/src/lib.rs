mod autoplay;
mod sheet_io;
mod theme_io;
mod win32_window;

use tauri::{ipc::Response, AppHandle, State};

#[tauri::command]
fn list_project_sheets() -> Vec<sheet_io::DiscoveredSheetItem> {
    sheet_io::discover_project_sheets()
}

#[tauri::command]
fn read_sheet_file(path: String) -> Result<String, String> {
    sheet_io::read_sheet_text(&path)
}

#[tauri::command]
fn write_sheet_file(path: String, content: String, utf16le: bool) -> Result<(), String> {
    sheet_io::write_sheet_text(&path, &content, utf16le)
}

#[tauri::command]
fn read_audio_bytes(path: String) -> Result<Response, String> {
    let bytes = sheet_io::read_binary_file(&path)?;
    Ok(Response::new(bytes))
}

#[tauri::command]
fn read_theme_file(path: String) -> Result<String, String> {
    theme_io::read_theme_file(&path)
}

#[tauri::command]
fn list_installed_themes(app: AppHandle) -> Result<Vec<String>, String> {
    theme_io::list_installed_themes(&app)
}

#[tauri::command]
fn save_installed_theme(app: AppHandle, id: String, content: String) -> Result<String, String> {
    theme_io::save_installed_theme(&app, &id, &content)
}

#[tauri::command]
fn delete_installed_theme(app: AppHandle, id: String) -> Result<(), String> {
    theme_io::delete_installed_theme(&app, &id)
}

#[tauri::command]
fn set_always_on_top(window: tauri::Window, enabled: bool) -> Result<(), String> {
    window
        .set_always_on_top(enabled)
        .map_err(|e| format!("set_always_on_top failed: {e}"))
}

#[tauri::command]
fn list_pc_windows() -> Vec<win32_window::PcWindowInfo> {
    win32_window::list_visible_windows()
}

#[tauri::command]
fn get_privilege_status() -> win32_window::PrivilegeStatus {
    win32_window::PrivilegeStatus {
        self_elevated: win32_window::is_current_process_elevated(),
    }
}

#[tauri::command]
fn relaunch_as_admin(app: AppHandle) -> Result<(), String> {
    win32_window::relaunch_as_admin()?;
    app.exit(0);
    Ok(())
}

#[tauri::command]
fn autoplay_test_key(
    manager: State<'_, autoplay::AutoPlayManager>,
    req: autoplay::TestKeyRequest,
) -> Result<autoplay::TestKeyResult, String> {
    manager.test_single_key(req)
}

#[tauri::command]
fn autoplay_start(
    app: AppHandle,
    manager: State<'_, autoplay::AutoPlayManager>,
    req: autoplay::AutoPlayStartRequest,
) -> Result<autoplay::AutoPlayStatePayload, String> {
    manager.start(app, req)
}

#[tauri::command]
fn autoplay_pause(manager: State<'_, autoplay::AutoPlayManager>, paused: bool) -> bool {
    manager.set_paused(paused)
}

#[tauri::command]
fn autoplay_stop(manager: State<'_, autoplay::AutoPlayManager>) {
    manager.stop();
}

#[tauri::command]
fn autoplay_set_speed(manager: State<'_, autoplay::AutoPlayManager>, speed: f64) {
    manager.set_speed(speed);
}

#[tauri::command]
fn autoplay_status(manager: State<'_, autoplay::AutoPlayManager>) -> autoplay::AutoPlayStatePayload {
    manager.get_status()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(autoplay::AutoPlayManager::default())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            list_project_sheets,
            read_sheet_file,
            write_sheet_file,
            read_audio_bytes,
            read_theme_file,
            list_installed_themes,
            save_installed_theme,
            delete_installed_theme,
            set_always_on_top,
            list_pc_windows,
            get_privilege_status,
            relaunch_as_admin,
            autoplay_test_key,
            autoplay_start,
            autoplay_pause,
            autoplay_stop,
            autoplay_set_speed,
            autoplay_status,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Sky-Tune Studio");
}
