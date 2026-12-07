use std::{io::Write, path::PathBuf};
use tauri::{
    ipc::{InvokeBody, Request},
    AppHandle, State, WebviewWindow,
};
use tauri_plugin_dialog::DialogExt;

// The desktop journey sets a folder so exports land somewhere the test can read without a panel.
pub struct ExportFolder(pub Option<PathBuf>);

fn decode(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(b) = u8::from_str_radix(&value[i + 1..i + 3], 16) {
                out.push(b);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Shows the native save panel for a compiled manuscript and writes it atomically.
/// Returns the saved path, or nothing when the panel was cancelled.
#[tauri::command]
pub async fn save_export(
    app: AppHandle,
    window: WebviewWindow,
    folder: State<'_, ExportFolder>,
    request: Request<'_>,
) -> Result<Option<PathBuf>, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("The export arrived without its file.".into());
    };
    let header = |key: &str| {
        request
            .headers()
            .get(key)
            .and_then(|v| v.to_str().ok())
            .map(decode)
            .unwrap_or_default()
    };
    let name = header("x-name");
    let (label, extension) = (header("x-label"), header("x-extension"));
    if name.is_empty() || name.contains('/') || name.starts_with('.') {
        return Err("The export needs a file name without slashes.".into());
    }
    let path = match &folder.0 {
        Some(dir) => dir.join(&name),
        None => {
            let chosen = app
                .dialog()
                .file()
                .set_parent(&window)
                .set_file_name(&name)
                .add_filter(&label, &[extension.as_str()])
                .blocking_save_file();
            match chosen {
                Some(p) => p.into_path().map_err(|e| e.to_string())?,
                None => return Ok(None),
            }
        }
    };
    let parent = path.parent().ok_or("Choose a folder to save into.")?;
    let mut temp = tempfile::NamedTempFile::new_in(parent).map_err(|e| e.to_string())?;
    temp.write_all(bytes).map_err(|e| e.to_string())?;
    temp.as_file().sync_all().map_err(|e| e.to_string())?;
    temp.persist(&path).map_err(|e| e.to_string())?;
    Ok(Some(path))
}
