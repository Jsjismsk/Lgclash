use serde::{Deserialize, Serialize};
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

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum LogKind {
    Normal,
    Dns,
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "camelCase")]
pub enum Request {
    Status,
    Stats,
    RequestLog { kind: LogKind, revision: i64 },
    ClearRequestLog { kind: LogKind },
    ImportProfile { url: String },
    SelectProfile { id: String },
    RefreshProfile { id: String },
    RefreshAllProfiles,
    RemoveProfile { id: String },
    ProfileSource { id: String },
    OpenRepository,
    SetAppearance { mode: String },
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
        RequestLog { kind, revision } => {
            ("requestLog", json!({ "kind": kind, "revision": revision }))
        }
        ClearRequestLog { kind } => ("clearRequestLog", json!({ "kind": kind })),
        ImportProfile { url } => ("importProfile", json!({ "url": url })),
        SelectProfile { id } => ("selectProfile", json!({ "id": id })),
        RefreshProfile { id } => ("refreshProfile", json!({ "id": id })),
        RefreshAllProfiles => ("refreshAllProfiles", json!({})),
        RemoveProfile { id } => ("removeProfile", json!({ "id": id })),
        ProfileSource { id } => ("profileSource", json!({ "id": id })),
        OpenRepository => ("openRepository", json!({})),
        SetAppearance { mode } => ("setAppearance", json!({ "mode": mode })),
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
