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
    let shown = phase == "material" || shooting;
    if shown {
        context.config_mut().app.windows[0].visible = true;
        context.config_mut().app.windows[0].focus = false;
    }
    let width = std::env::var("SONDER_TEST_WIDTH")
        .ok()
        .and_then(|w| w.parse::<f64>().ok())
        .unwrap_or(1200.0);
    context.config_mut().app.windows[0].width = width;
    let shot_folder = shots.clone();
    let mut builder = sonder::builder(Some(root.clone()));
    builder = builder
        .setup(move |app| {
            app.fs_scope().allow_directory(&root, true)?;
            let handle = app.handle().clone();
            let shooter = app.handle().clone();
            let folder = shot_folder.clone();
            app.listen("journey-shot", move |event| {
                let name: String = serde_json::from_str(event.payload()).unwrap_or_default();
                if let Some(folder) = &folder {
                    let path = format!("{folder}/{name}.png");
                    let status = std::process::Command::new("swift")
                        .args(["tests/window-shot.swift", &std::process::id().to_string(), &path])
                        .status();
                    println!("Shot {path} {status:?}");
                }
                if let Some(view) = shooter.get_webview_window("main") {
                    let _ = view.eval("window.journeyShotDone && window.journeyShotDone()");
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
