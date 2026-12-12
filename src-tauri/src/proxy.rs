use serde::Deserialize;
use serde_json::{Value, json};
use tauri::plugin::{Builder, PluginHandle, TauriPlugin};
use tauri::{Manager, State, Wry};

pub struct Proxy(PluginHandle<Wry>);

pub fn init() -> TauriPlugin<Wry> {
    Builder::new("proxy")
        .setup(|app, api| {
            let handle =
                api.register_android_plugin("com.liquidglassproxy.client", "ProxyPlugin")?;
            app.manage(Proxy(handle));
            Ok(())
        })
        .build()
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "camelCase")]
pub enum Request {
    Status,
    Stats,
    ImportProfile { url: String },
    RefreshProfile,
    RemoveProfile,
    Start,
    Stop,
    SetMode { mode: String },
    SelectProxy { group: String, name: String },
    StartDelayTest { group: String, name: String },
    DelayResults { id: String },
    CancelDelayTest { id: String },
}

#[tauri::command]
pub async fn proxy_request(state: State<'_, Proxy>, request: Request) -> Result<Value, String> {
    use Request::*;
    let (method, payload) = match request {
        Status => ("status", json!({})),
        Stats => ("stats", json!({})),
        ImportProfile { url } => ("importProfile", json!({ "url": url })),
        RefreshProfile => ("refreshProfile", json!({})),
        RemoveProfile => ("removeProfile", json!({})),
        Start => ("start", json!({})),
        Stop => ("stop", json!({})),
        SetMode { mode } => ("setMode", json!({ "mode": mode })),
        SelectProxy { group, name } => ("selectProxy", json!({ "group": group, "name": name })),
        StartDelayTest { group, name } => {
            ("startDelayTest", json!({ "group": group, "name": name }))
        }
        DelayResults { id } => ("delayResults", json!({ "id": id })),
        CancelDelayTest { id } => ("cancelDelayTest", json!({ "id": id })),
    };
    state
        .0
        .run_mobile_plugin_async(method, payload)
        .await
        .map_err(|error| error.to_string())
}
