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
    SetLanguage { english: bool },
    InstalledApps,
    AppIcons { packages: Vec<String> },
    RequestApps { uids: Vec<u32> },
    SessionLimits { query: Value },
    TrafficWindow { query: Value },
    InspectRules { query: Value },
    Sharing { operation: String, address: String, port: u16 },
    NetworkSettings,
    SetNetworkSettings { options: Value },
    Usage { clear: bool },
    Resources,
    UpdateResource {
        kind: String,
        #[serde(default)]
        name: String,
        options: Option<Value>,
    },
    ExportBackup { password: String, settings: String },
    ReadBackup { password: String },
    FinishRestore { token: String, confirm: bool },
    UpdateCheck,
    UpdateDownload { version: String },
    UpdateInstall { version: String },
    Status,
    Stats,
    RequestLog { kind: LogKind, revision: i64 },
    ClearRequestLog { kind: LogKind },
    CloseRequest { id: String, time: i64 },
    ReadClipboard,
    AddProxyTile,
    ImportProfile {
        url: String,
        #[serde(default)]
        name: String,
    },
    ImportLocalProfile { content: String, encoded: bool, name: String },
    OrganizeProfile { id: String, name: Option<String>, pinned: Option<bool> },
    SelectProfile { id: String },
    RefreshProfile { id: String },
    RefreshAllProfiles,
    RemoveProfile { id: String },
    ProfileSource { id: String },
    SubscriptionLink { id: String },
    ChangeSubscription { id: String, url: String },
    RuntimeProfile,
    ProfileOverrides { id: String },
    SetProfileOverrides { id: String, options: Value },
    OpenRepository { repository: Option<String> },
    SetAppearance { mode: String },
    Start,
    Stop,
    SetMode {
        mode: String,
        #[serde(default)]
        compact: bool,
    },
    SelectProxy { group: String, name: String },
    FavoriteNode { id: String, name: String, enabled: bool },
    StartDelayTest { group: String, name: String, subset: Option<Vec<String>> },
    DelayResults { id: String },
    CancelDelayTest { id: String },
}

#[tauri::command]
pub async fn proxy_request(
    webview: tauri::Webview,
    state: State<'_, Proxy>,
    request: Request,
) -> Result<Value, String> {
    use Request::*;
    let (method, payload) = match request {
        SetLanguage { english } => ("setLanguage", json!({ "english": english })),
        InstalledApps => ("installedApps", json!({})),
        AppIcons { packages } => ("appIcons", json!({ "packages": packages })),
        RequestApps { uids } => ("requestApps", json!({ "uids": uids })),
        SessionLimits { query } => ("sessionLimits", json!({ "query": query })),
        TrafficWindow { query } => ("trafficWindow", json!({ "query": query })),
        InspectRules { query } => ("inspectRules", json!({ "query": query })),
        Sharing { operation, address, port } => (
            "sharing", json!({ "operation": operation, "address": address, "port": port }),
        ),
        NetworkSettings => ("networkSettings", json!({})),
        SetNetworkSettings { options } => ("setNetworkSettings", json!({ "options": options })),
        Usage { clear } => ("usage", json!({ "clear": clear })),
        Resources => ("resources", json!({})),
        UpdateResource { kind, name, options } => (
            "updateResource",
            json!({ "kind": kind, "name": name, "options": options }),
        ),
        ExportBackup { password, settings } => (
            "exportBackup",
            json!({ "password": password, "settings": settings }),
        ),
        ReadBackup { password } => ("readBackup", json!({ "password": password })),
        FinishRestore { token, confirm } => (
            "finishRestore",
            json!({ "token": token, "confirm": confirm }),
        ),
        UpdateCheck => ("updateCheck", json!({})),
        UpdateDownload { version } => ("updateDownload", json!({ "version": version })),
        UpdateInstall { version } => ("updateInstall", json!({ "version": version })),
        Status => ("status", json!({})),
        Stats => ("stats", json!({})),
        RequestLog { kind, revision } => {
            ("requestLog", json!({ "kind": kind, "revision": revision }))
        }
        ClearRequestLog { kind } => ("clearRequestLog", json!({ "kind": kind })),
        CloseRequest { id, time } => ("closeRequest", json!({ "id": id, "time": time })),
        ReadClipboard => ("readClipboard", json!({})),
        AddProxyTile => ("addProxyTile", json!({})),
        ImportProfile { url, name } => ("importProfile", json!({ "url": url, "name": name })),
        ImportLocalProfile { content, encoded, name } => (
            "importLocalProfile",
            json!({ "content": content, "encoded": encoded, "name": name }),
        ),
        OrganizeProfile { id, name, pinned } => (
            "organizeProfile",
            json!({ "id": id, "name": name, "pinned": pinned }),
        ),
        SelectProfile { id } => ("selectProfile", json!({ "id": id })),
        RefreshProfile { id } => ("refreshProfile", json!({ "id": id })),
        RefreshAllProfiles => ("refreshAllProfiles", json!({})),
        RemoveProfile { id } => ("removeProfile", json!({ "id": id })),
        ProfileSource { id } => ("profileSource", json!({ "id": id })),
        SubscriptionLink { id } => ("subscriptionLink", json!({ "id": id })),
        ChangeSubscription { id, url } => ("changeSubscription", json!({ "id": id, "url": url })),
        RuntimeProfile => ("runtimeProfile", json!({})),
        ProfileOverrides { id } => ("profileOverrides", json!({ "id": id })),
        SetProfileOverrides { id, options } => (
            "setProfileOverrides",
            json!({ "id": id, "options": options }),
        ),
        OpenRepository { repository } => {
            // The About page and the native bridge share the same fixed destinations.
            let projects: std::collections::BTreeMap<&str, &str> =
                serde_json::from_str(include_str!("../../src/repositories.json"))
                    .map_err(|_| "无法读取项目列表。")?;
            let path = repository.as_deref().or_else(|| projects.get("lscla").copied())
                .ok_or("缺少项目地址。")?;
            if !projects.values().any(|&allowed| path == allowed) {
                return Err("未知的项目地址。".into());
            }
            ("openRepository", json!({ "repository": path }))
        }
        SetAppearance { mode } => ("setAppearance", json!({ "mode": mode })),
        Start => ("start", json!({})),
        Stop => ("stop", json!({})),
        SetMode { mode, compact } => ("setMode", json!({ "mode": mode, "compact": compact })),
        SelectProxy { group, name } => ("selectProxy", json!({ "group": group, "name": name })),
        FavoriteNode { id, name, enabled } => {
            ("favoriteNode", json!({ "id": id, "name": name, "enabled": enabled }))
        }
        StartDelayTest { group, name, subset } => {
            ("startDelayTest", json!({ "group": group, "name": name, "subset": subset }))
        }
        DelayResults { id } => ("delayResults", json!({ "id": id })),
        CancelDelayTest { id } => ("cancelDelayTest", json!({ "id": id })),
    };
    state
        .0
        .run_mobile_plugin_with_webview_async(&webview, method, payload)
        .await
        .map_err(|error| error.to_string())
}
