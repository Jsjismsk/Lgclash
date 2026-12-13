#[cfg(target_os = "android")]
mod proxy;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(target_os = "android")]
    let builder = builder
        .plugin(proxy::init())
        .invoke_handler(tauri::generate_handler![proxy::proxy_request]);

    let app = builder
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    #[cfg(target_os = "android")]
    app.run(|app, event| match event {
        // Removing the UI task must not exit the Android process that owns
        // the VPN. Android can still reclaim it normally when it is idle.
        tauri::RunEvent::ExitRequested { code: None, api, .. } => api.prevent_exit(),
        tauri::RunEvent::ActivityRequested { activity_id, .. } => {
            // The previous window was destroyed, but the process survived.
            // Attach a fresh main WebView to the new Android activity.
            let config = &app.config().app.windows[0];
            if let Err(error) = tauri::WebviewWindowBuilder::from_config(app, config)
                .and_then(|window| window.activity_id(activity_id).build())
            {
                eprintln!("Could not restore the application window: {error}");
            }
        }
        _ => {}
    });
    #[cfg(not(target_os = "android"))]
    app.run(|_, _| {});
}
