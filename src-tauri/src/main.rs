fn main() {
    sonder::builder(None)
        .run(tauri::generate_context!())
        .expect("Sonder could not start");
}
