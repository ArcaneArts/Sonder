// Runs the shared writing UI against the production plugins in a real, hidden WKWebView.
use std::path::PathBuf;
use tauri::{Listener, Manager};
use tauri_plugin_fs::FsExt;
fn main() {
    let mut context = tauri::generate_context!();
    context.config_mut().identifier = "art.arcanearts.sonder.journey".into();
    context.config_mut().app.windows[0].visible = false;
    context.config_mut().app.windows[0].background_throttling =
        Some(tauri::utils::config::BackgroundThrottlingPolicy::Disabled);
    let root =
        PathBuf::from(std::env::var_os("SONDER_TEST_LIBRARY").expect("Run npm run test:desktop"));
    let library = root.clone();
    let phase = std::env::var("SONDER_TEST_PHASE").unwrap_or_default();
    // WebKit suspends animation frames in a hidden window. Exercise compositor effects without focusing this window.
    // SONDER_SHOTS=<folder> shows the unfocused window and saves a PNG at each journey shot.
    let shots = std::env::var("SONDER_SHOTS").ok();
    let shooting = shots.is_some();
    // WebKit only paints (and runs animation frames) in an ordered-in window. Phases that need
    // painting get one placed far off every display, beneath other windows and never activated,
    // so nothing appears on screen or takes a click.
    let shown = phase == "material" || shooting;
    if shown {
        let window = &mut context.config_mut().app.windows[0];
        window.visible = true;
        window.focus = false;
        window.always_on_bottom = true;
        // macOS keeps part of a titled window on screen; a borderless one can sit fully off.
        window.decorations = false;
        window.x = Some(-40000.0);
        window.y = Some(-40000.0);
    }
    let width = std::env::var("SONDER_TEST_WIDTH")
        .ok()
        .and_then(|w| w.parse::<f64>().ok())
        .unwrap_or(1200.0);
    context.config_mut().app.windows[0].width = width;
    let shot_folder = shots.clone();
    let exports = std::env::var_os("SONDER_TEST_EXPORTS").map(PathBuf::from);
    let mut builder = sonder::builder(Some(root.clone()), exports);
    builder = builder
        .setup(move |app| {
            app.fs_scope().allow_directory(&root, true)?;
            let handle = app.handle().clone();
            let shooter = app.handle().clone();
            let folder = shot_folder.clone();
            app.listen("journey-shot", move |event| {
                let name: String = serde_json::from_str(event.payload()).unwrap_or_default();
                let view = shooter.get_webview_window("main");
                match (&folder, view) {
                    (Some(folder), Some(view)) => snapshot(&view, format!("{folder}/{name}.png")),
                    (_, Some(view)) => {
                        let _ = view.eval("window.journeyShotDone && window.journeyShotDone()");
                    }
                    _ => {}
                }
            });
            app.listen("journey-progress", |event| {
                println!("Step {}", event.payload())
            });
            app.listen("journey-result", move |event| {
                println!("Sonder journey {}", event.payload());
                handle.exit(if event.payload() == "\"passed\"" {
                    0
                } else {
                    1
                });
            });
            Ok(())
        })
        .on_page_load(move |view, payload| {
            if matches!(payload.event(), tauri::webview::PageLoadEvent::Finished) {
                view.eval(format!(
                    "window.journeyPhase={}; window.journeyLibrary={}; window.journeyShots={}; {}",
                    serde_json::to_string(&phase).unwrap(),
                    serde_json::to_string(&library).unwrap(),
                    shooting,
                    include_str!("../../tests/desktop-journey.js")
                ))
                .unwrap();
            }
        });
    let app = builder.build(context).unwrap();
    // Never take focus from whatever the person is doing: hidden runs can't be activated at all,
    // and screenshot runs show a window without becoming the active app.
    #[cfg(target_os = "macos")]
    {
        let mut app = app;
        app.set_activation_policy(if shown {
            tauri::ActivationPolicy::Accessory
        } else {
            tauri::ActivationPolicy::Prohibited
        });
        app.run(|_, _| {});
    }
    #[cfg(not(target_os = "macos"))]
    app.run(|_, _| {});
}

// Renders the page offscreen with WebKit, writes a PNG, then lets the journey continue.
#[cfg(target_os = "macos")]
fn snapshot(view: &tauri::WebviewWindow, path: String) {
    let done = view.clone();
    let _ = view.with_webview(move |webview| unsafe {
        use objc2_app_kit::{NSBitmapImageFileType, NSBitmapImageRep, NSImage};
        use objc2_foundation::{NSDictionary, NSError};
        use objc2_web_kit::WKWebView;
        let wk: &WKWebView = &*(webview.inner() as *const WKWebView);
        let path = path.clone();
        let done = done.clone();
        let block = block2::RcBlock::new(move |image: *mut NSImage, error: *mut NSError| {
            let png = image.as_ref().and_then(|image| {
                let tiff = image.TIFFRepresentation()?;
                let rep = NSBitmapImageRep::imageRepWithData(&tiff)?;
                rep.representationUsingType_properties(NSBitmapImageFileType::PNG, &NSDictionary::new())
            });
            match png {
                Some(data) => match std::fs::write(&path, data.to_vec()) {
                    Ok(()) => println!("Shot {path}"),
                    Err(e) => println!("Shot {path} failed: {e}"),
                },
                None => println!("Shot {path} failed: {:?}", error.as_ref().map(|e| e.localizedDescription().to_string())),
            }
            let _ = done.eval("window.journeyShotDone && window.journeyShotDone()");
        });
        wk.takeSnapshotWithConfiguration_completionHandler(None, &block);
    });
}
#[cfg(not(target_os = "macos"))]
fn snapshot(view: &tauri::WebviewWindow, _path: String) {
    let _ = view.eval("window.journeyShotDone && window.journeyShotDone()");
}
