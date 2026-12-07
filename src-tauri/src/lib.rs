mod attachments;
mod export;
mod save;
use std::path::PathBuf;
use tauri::{Manager, State};
struct LibraryLocation(Option<PathBuf>);

#[tauri::command]
fn library_path(
    app: tauri::AppHandle,
    location: State<LibraryLocation>,
) -> Result<PathBuf, String> {
    if let Some(path) = &location.0 {
        return Ok(path.clone());
    }
    Ok(app
        .path()
        .document_dir()
        .map_err(|e| e.to_string())?
        .join("Sonder"))
}

pub fn builder(location: Option<PathBuf>, exports: Option<PathBuf>) -> tauri::Builder<tauri::Wry> {
    tauri::Builder::default()
        .manage(LibraryLocation(location))
        .manage(export::ExportFolder(exports))
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_persisted_scope::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            library_path,
            attachments::preview_file,
            save::save_chapter,
            export::save_export
        ])
}
