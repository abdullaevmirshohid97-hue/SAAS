// =============================================================================
// Silent print — chek (ESC/POS `GS v 0`) va yorliq (TSPL `BITMAP`) baytlari
// frontend'da RASM sifatida tayyorlanadi; bu yer faqat Windows spooler'ga
// raw yuboradi. Kirill/QR/logotip printer kodlash jadvaliga bog'liq emas.
// =============================================================================

/// Tizimdagi printerlar (sozlamada tanlash uchun).
#[tauri::command]
pub fn list_printers() -> Vec<String> {
    printers::get_printers()
        .into_iter()
        .map(|p| p.name)
        .collect()
}

/// Tayyor baytlarni (base64) printerga yuborish. Nom bo'sh — Windows standart printeri.
#[tauri::command]
pub fn print_raw(printer_name: String, data_base64: String) -> Result<(), String> {
    use base64::Engine as _;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data_base64.trim())
        .map_err(|e| format!("Ma'lumot dekod xato: {e}"))?;
    if bytes.is_empty() {
        return Err("Bo'sh ma'lumot".into());
    }
    if bytes.len() > 8 * 1024 * 1024 {
        return Err("Ma'lumot juda katta".into());
    }
    send_raw_to_printer(&resolve_printer_name(&printer_name)?, &bytes)
}

fn resolve_printer_name(name: &str) -> Result<String, String> {
    if !name.trim().is_empty() {
        return Ok(name.to_string());
    }
    printers::get_printers()
        .into_iter()
        .find(|p| p.is_default)
        .map(|p| p.name)
        .ok_or_else(|| "Standart printer o'rnatilmagan".to_string())
}

/// `printers` crate'ga bog'liq yagona joy (clinic desktop bilan bir xil API, 2.x).
fn send_raw_to_printer(name: &str, bytes: &[u8]) -> Result<(), String> {
    let printer =
        printers::get_printer_by_name(name).ok_or_else(|| format!("Printer topilmadi: {name}"))?;
    printer
        .print(bytes, printers::common::base::job::PrinterJobOptions::none())
        .map(|_| ())
        .map_err(|e| format!("Chop etishda xato: {e:?}"))
}
