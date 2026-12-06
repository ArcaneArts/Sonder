use std::{
    io::{ErrorKind, Write},
    path::{Path, PathBuf},
};
use tauri::{AppHandle, Manager};
use tauri_plugin_fs::FsExt;

pub fn allowed(app: &AppHandle, path: &Path) -> Result<PathBuf, String> {
    let canonical = path.canonicalize().map_err(|e| e.to_string())?;
    let library = app
        .path()
        .document_dir()
        .map_err(|e| e.to_string())?
        .join("Sonder");
    if canonical.starts_with(library) || app.fs_scope().is_allowed(&canonical) {
        Ok(canonical)
    } else {
        Err("Choose the project folder again to grant access.".into())
    }
}
fn replace(path: &Path, base: &str, body: &str) -> Result<bool, String> {
    let disk = match std::fs::read_to_string(path) {
        Ok(s) => s,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(false),
        Err(e) => return Err(e.to_string()),
    };
    if disk == body {
        return Ok(true);
    }
    if disk != base {
        return Ok(false);
    }
    let mut temp = tempfile::NamedTempFile::new_in(path.parent().ok_or("Missing project folder")?)
        .map_err(|e| e.to_string())?;
    temp.write_all(body.as_bytes())
        .and_then(|_| temp.as_file().sync_all())
        .map_err(|e| e.to_string())?;
    temp.persist(path).map_err(|e| e.to_string())?;
    Ok(true)
}
#[cfg(target_os = "macos")]
fn coordinated(path: &Path, base: &str, body: &str) -> Result<bool, String> {
    use objc2_foundation::{NSFileCoordinator, NSFileCoordinatorWritingOptions, NSString, NSURL};
    use std::{cell::RefCell, ptr::NonNull};
    let result = RefCell::new(Ok(false));
    let accessor = block2::RcBlock::new(|url: NonNull<NSURL>| {
        // Foundation supplies a live coordinated URL for the duration of this callback.
        let target = unsafe { url.as_ref() }.to_file_path();
        *result.borrow_mut() = target
            .ok_or_else(|| "Invalid project file URL".into())
            .and_then(|p| replace(&p, base, body));
    });
    let url = NSURL::fileURLWithPath(&NSString::from_str(&path.to_string_lossy()));
    let mut error = None;
    NSFileCoordinator::new().coordinateWritingItemAtURL_options_error_byAccessor(
        &url,
        NSFileCoordinatorWritingOptions::ForReplacing,
        Some(&mut error),
        &accessor,
    );
    if let Some(e) = error {
        return Err(e.to_string());
    }
    drop(accessor);
    result.into_inner()
}
#[tauri::command]
pub async fn save_chapter(
    app: AppHandle,
    path: PathBuf,
    base: String,
    body: String,
) -> Result<bool, String> {
    let path = match path.canonicalize() {
        Ok(_) => allowed(&app, &path)?,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(false),
        Err(e) => return Err(e.to_string()),
    };
    #[cfg(target_os = "macos")]
    return coordinated(&path, &base, &body);
    #[cfg(not(target_os = "macos"))]
    return replace(&path, &base, &body);
}
