fn main() {
    // Interfeys masofadan (https://sklad.clary.uz) yuklanadi — Tauri masofaviy
    // sahifaga faqat capabilities'da aniq ruxsat berilgan buyruqlarni ochadi.
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&["list_printers", "print_raw", "open_external"]),
    ))
    .expect("tauri-build xatosi");
}
