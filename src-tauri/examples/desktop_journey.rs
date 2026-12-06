// Runs the shared writing UI against the production plugins in a real, hidden WKWebView.
use std::path::PathBuf;
use tauri::Listener;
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
    if phase == "material" {
        context.config_mut().app.windows[0].visible = true;
        context.config_mut().app.windows[0].focus = false;
    }
    let width = std::env::var("SONDER_TEST_WIDTH")
        .ok()
        .and_then(|w| w.parse::<f64>().ok())
        .unwrap_or(1200.0);
    context.config_mut().app.windows[0].width = width;
    let mut builder = sonder::builder(Some(root.clone()));
    builder = builder
        .setup(move |app| {
            app.fs_scope().allow_directory(&root, true)?;
            let handle = app.handle().clone();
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
                    "window.journeyPhase={}; window.journeyLibrary={}; {}",
                    serde_json::to_string(&phase).unwrap(),
                    serde_json::to_string(&library).unwrap(),
                    include_str!("../../tests/desktop-journey.js")
                ))
                .unwrap();
            }
        });
    builder.run(context).unwrap();
}
