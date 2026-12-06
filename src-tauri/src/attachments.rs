use std::path::PathBuf;

#[tauri::command]
pub async fn preview_file(app: tauri::AppHandle, path: PathBuf) -> Result<(), String> {
    let path = crate::save::allowed(&app, &path)?;
    #[cfg(target_os = "macos")]
    std::process::Command::new("/usr/bin/qlmanage")
        .arg("-p")
        .arg(path)
        .spawn()
        .map_err(|e| e.to_string())?;
    #[cfg(not(target_os = "macos"))]
    tauri_plugin_opener::open_path(path.to_string_lossy(), None::<&str>)
        .map_err(|e| e.to_string())?;
    Ok(())
}
