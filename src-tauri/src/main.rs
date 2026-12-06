fn main() {
    sonder::builder()
        .run(tauri::generate_context!())
        .expect("Sonder could not start");
}
