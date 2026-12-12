#[cfg(target_os = "android")]
mod proxy;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(target_os = "android")]
    let builder = builder
        .plugin(proxy::init())
        .invoke_handler(tauri::generate_handler![proxy::proxy_request]);

    builder
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
