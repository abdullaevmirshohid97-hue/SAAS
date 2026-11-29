// =============================================================================
// CLARY Sklad — Windows desktop qobig'i (Tauri 2).
// =============================================================================
// • Interfeys serverdan (https://sklad.clary.uz) yuklanadi — sayt yangilansa
//   desktop ham darhol yangilanadi (qobiqni qayta o'rnatish shart emas).
// • Native: printerlar ro'yxati va raw chop etish (chek/yorliq so'rovsiz).
// • Google kirishi: tizim brauzeri → /desktop-auth.html → clary-sklad://
//   auth-callback#tokens → oyna https://sklad.clary.uz/login#tokens ga o'tadi va
//   supabase sessiyani o'zi o'rnatadi.
// • Oyna faqat sklad.clary.uz da; boshqa havolalar tizim brauzerida ochiladi.
// =============================================================================

mod printing;

use tauri::{Manager, Url};
use tauri_plugin_deep_link::DeepLinkExt;

const APP_ORIGIN: &str = "https://sklad.clary.uz";

fn allow_in_app(url: &Url) -> bool {
    match url.scheme() {
        "http" | "https" => match url.host_str() {
            Some(h) => {
                h == "sklad.clary.uz"
                    || h.ends_with(".sklad.clary.uz")
                    || h == "tauri.localhost"
                    || h == "localhost"
                    || h == "127.0.0.1"
            }
            None => false,
        },
        _ => true,
    }
}

fn nav_guard<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri::plugin::Builder::new("sklad-nav-guard")
        .on_navigation(|_webview, url| {
            if allow_in_app(url) {
                return true;
            }
            let _ = tauri_plugin_opener::open_url(url.as_str(), None::<&str>);
            false
        })
        .build()
}

/// clary-sklad://auth-callback#access_token=... → asosiy oyna login sahifasiga tokenlar bilan.
fn handle_deep_link<R: tauri::Runtime>(app: &tauri::AppHandle<R>, raw: &str) {
    let Ok(u) = Url::parse(raw) else { return };
    if u.scheme() != "clary-sklad" || u.host_str() != Some("auth-callback") {
        return;
    }
    let frag = u.fragment().unwrap_or("");
    if frag.is_empty() {
        return;
    }
    if let Some(w) = app.get_webview_window("main") {
        if let Ok(target) = Url::parse(&format!("{APP_ORIGIN}/login#{frag}")) {
            let _ = w.navigate(target);
        }
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

/// Faqat https havolani tizim brauzerida ochish (Google kirishi va h.k.).
#[tauri::command]
fn open_external(url: String) -> Result<(), String> {
    let u = Url::parse(&url).map_err(|e| e.to_string())?;
    if u.scheme() != "https" {
        return Err("Faqat https havola ochiladi".into());
    }
    tauri_plugin_opener::open_url(u.as_str(), None::<&str>).map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // single-instance BIRINCHI: deep-link ishlab turgan nusxaga yetkaziladi.
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(nav_guard())
        .setup(|app| {
            #[cfg(desktop)]
            {
                let _ = app.deep_link().register_all();
            }
            let handle = app.handle().clone();
            app.deep_link().on_open_url(move |event| {
                for u in event.urls() {
                    handle_deep_link(&handle, u.as_str());
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            printing::list_printers,
            printing::print_raw,
            open_external,
        ])
        .run(tauri::generate_context!())
        .expect("CLARY Sklad desktop ilovasini ishga tushirishda xato");
}
