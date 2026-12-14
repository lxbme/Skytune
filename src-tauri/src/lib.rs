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
fn get_sheets_dir() -> Result<String, String> {
    sheet_io::get_sheets_dir_string()
}

#[tauri::command]
fn list_managed_sheets() -> Result<Vec<sheet_io::ManagedSheetItem>, String> {
    sheet_io::list_managed_sheets()
}

#[tauri::command]
fn import_sheet_file(source_path: String) -> Result<sheet_io::ImportSheetResult, String> {
    sheet_io::import_sheet_file(&source_path)
}

#[tauri::command]
fn import_sheet_bytes(
    file_name: String,
    bytes: Vec<u8>,
) -> Result<sheet_io::ImportSheetResult, String> {
    sheet_io::import_sheet_bytes(&file_name, &bytes)
}

#[tauri::command]
fn save_managed_sheet(
    file_name: String,
    content: String,
    utf16le: bool,
) -> Result<sheet_io::ManagedSheetItem, String> {
    sheet_io::save_managed_sheet(&file_name, &content, utf16le)
}

#[tauri::command]
fn delete_managed_sheet(file_name: String) -> Result<(), String> {
    sheet_io::delete_managed_sheet(&file_name)
}

#[tauri::command]
fn reorder_managed_sheets(
    ordered_file_names: Vec<String>,
) -> Result<Vec<sheet_io::ManagedSheetItem>, String> {
    sheet_io::reorder_managed_sheets(&ordered_file_names)
}

#[tauri::command]
fn rename_managed_sheet(
    file_name: String,
    new_name: String,
) -> Result<sheet_io::ManagedSheetItem, String> {
    sheet_io::rename_managed_sheet(&file_name, &new_name)
}

#[tauri::command]
fn duplicate_managed_sheet(file_name: String) -> Result<sheet_io::ManagedSheetItem, String> {
    sheet_io::duplicate_managed_sheet(&file_name)
}

#[tauri::command]
fn open_sheets_folder(select_file: Option<String>) -> Result<(), String> {
    sheet_io::open_sheets_folder(select_file.as_deref())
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
        .setup(|_| {
            // Ensure `<exe_dir>/sheets` exists immediately on launch
            let _ = sheet_io::resolve_sheets_dir();
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_project_sheets,
            get_sheets_dir,
            list_managed_sheets,
            import_sheet_file,
            import_sheet_bytes,
            save_managed_sheet,
            delete_managed_sheet,
            reorder_managed_sheets,
            rename_managed_sheet,
            duplicate_managed_sheet,
            open_sheets_folder,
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
