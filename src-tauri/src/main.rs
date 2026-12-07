fn main() {
    sonder::builder(None, None)
        .run(tauri::generate_context!())
        .expect("Sonder could not start");
}
