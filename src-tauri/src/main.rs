#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod data;
mod epic;
mod net;
mod others;
mod playtime;
mod steam;

use data::{now, today, Art, CustomGame, Data, Folder, Settings, WishItem};
use serde::Serialize;
use serde_json::{json, Value};
use std::path::Path;
use std::sync::Mutex;
use std::time::Duration;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, State, WindowEvent};
use tauri_plugin_autostart::ManagerExt as _;
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_notification::NotificationExt;

#[derive(Clone, Debug, Default)]
pub enum Launch {
    #[default]
    None,
    Url(String),
    Exe { path: String, args: Vec<String>, cwd: Option<String> },
    Shell(String),
}

#[derive(Serialize, Clone, Debug, Default)]
pub struct Game {
    pub key: String,
    pub id: String,
    pub name: String,
    pub store: String,
    #[serde(skip)]
    pub launch: Launch,
    pub cover: Option<String>,
    pub hero: Option<String>,
    pub logo: Option<String>,
    pub install_path: Option<String>,
    pub size_bytes: Option<u64>,
    pub version: Option<String>,
    pub playtime_secs: u64,
    pub last_played: Option<i64>,
    pub custom: bool,
}

impl Game {
    pub fn new(store: &str, id: String, name: String, launch: Launch) -> Self {
        Game { key: format!("{store}:{id}"), id, name, store: store.into(), launch, ..Default::default() }
    }

    /// Path prefix used to detect this game's process.
    fn track(&self) -> Option<String> {
        if self.custom {
            if let Launch::Exe { path, .. } = &self.launch {
                return Some(playtime::track_prefix(path, true));
            }
        }
        self.install_path.as_deref().map(|p| playtime::track_prefix(p, false))
    }
}

struct AppState {
    games: Mutex<Vec<Game>>,
    data: Mutex<Data>,
    running: Mutex<Vec<String>>,
}

type S<'a> = State<'a, AppState>;

fn find(state: &S, key: &str) -> Result<Game, String> {
    state.games.lock().unwrap().iter().find(|g| g.key == key).cloned().ok_or_else(|| "Game not found — try refreshing".into())
}

fn apply_data(g: &mut Game, d: &Data) {
    g.playtime_secs = d.playtime.get(&g.key).copied().unwrap_or(0);
    g.last_played = d.last_played.get(&g.key).copied();
    if let Some(a) = d.art.get(&g.key) {
        if a.cover.is_some() { g.cover = a.cover.clone(); }
        if a.hero.is_some() { g.hero = a.hero.clone(); }
        if a.logo.is_some() { g.logo = a.logo.clone(); }
    }
}

fn custom_game(c: &CustomGame) -> Game {
    let dir = Path::new(&c.exe).parent().map(|p| p.to_string_lossy().to_string());
    let mut g = Game::new("custom", c.id.clone(), c.name.clone(), Launch::Exe { path: c.exe.clone(), args: c.args.clone(), cwd: dir.clone() });
    g.install_path = dir;
    g.custom = true;
    g
}

// ---------------- Library ----------------

#[tauri::command]
async fn get_games(state: S<'_>) -> Result<Vec<Game>, String> {
    let customs = state.data.lock().unwrap().custom_games.clone();
    let mut games = tauri::async_runtime::spawn_blocking(|| {
        let mut v = steam::scan();
        v.extend(epic::scan());
        v.extend(others::scan());
        v
    })
    .await
    .map_err(|e| e.to_string())?;
    games.extend(customs.iter().map(custom_game));
    {
        let d = state.data.lock().unwrap();
        games.iter_mut().for_each(|g| apply_data(g, &d));
    }
    *state.games.lock().unwrap() = games.clone();
    Ok(games)
}

#[tauri::command]
fn get_running(state: S) -> Vec<String> {
    state.running.lock().unwrap().clone()
}

fn do_launch(g: &Game) -> Result<(), String> {
    match &g.launch {
        Launch::Url(u) => open::that_detached(u).map_err(|e| e.to_string()),
        Launch::Shell(s) => std::process::Command::new("explorer.exe").arg(s).spawn().map(|_| ()).map_err(|e| e.to_string()),
        Launch::Exe { path, args, cwd } => {
            if !Path::new(path).exists() {
                return Err("The game's file is missing".into());
            }
            if !path.to_lowercase().ends_with(".exe") {
                return open::that_detached(path).map_err(|e| e.to_string());
            }
            let mut cmd = std::process::Command::new(path);
            cmd.args(args);
            if let Some(dir) = cwd {
                cmd.current_dir(dir);
            }
            cmd.spawn().map(|_| ()).map_err(|e| e.to_string())
        }
        Launch::None => Err("Couldn't find how to start this game".into()),
    }
}

#[tauri::command]
fn launch_game(state: S, key: String) -> Result<(), String> {
    let g = find(&state, &key)?;
    do_launch(&g)?;
    let mut d = state.data.lock().unwrap();
    d.last_played.insert(key, now());
    d.save();
    Ok(())
}

#[tauri::command]
async fn add_custom_game(app: AppHandle, state: S<'_>) -> Result<Option<Game>, String> {
    let Some(file) = app.dialog().file().set_title("Choose a game to add").add_filter("Games", &["exe", "lnk", "bat", "url"]).blocking_pick_file() else {
        return Ok(None);
    };
    let path = file.into_path().map_err(|e| e.to_string())?;
    let name = path.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_else(|| "Game".into());
    let c = CustomGame { id: format!("{}", now()), name, exe: path.to_string_lossy().to_string(), args: vec![] };
    let g = custom_game(&c);
    {
        let mut d = state.data.lock().unwrap();
        d.custom_games.push(c);
        d.save();
    }
    state.games.lock().unwrap().push(g.clone());
    Ok(Some(g))
}

#[tauri::command]
fn rename_custom_game(state: S, key: String, name: String) -> Result<(), String> {
    let name = name.trim().to_string();
    if name.is_empty() {
        return Err("Name can't be empty".into());
    }
    let mut d = state.data.lock().unwrap();
    let c = d.custom_games.iter_mut().find(|c| format!("custom:{}", c.id) == key).ok_or("Not a custom game")?;
    c.name = name.clone();
    d.save();
    drop(d);
    if let Some(g) = state.games.lock().unwrap().iter_mut().find(|g| g.key == key) {
        g.name = name;
    }
    Ok(())
}

#[tauri::command]
fn remove_custom_game(state: S, key: String) {
    let mut d = state.data.lock().unwrap();
    d.custom_games.retain(|c| format!("custom:{}", c.id) != key);
    d.save();
    state.games.lock().unwrap().retain(|g| g.key != key);
}

#[tauri::command]
async fn folder_size(path: String) -> Result<u64, String> {
    fn walk(p: &Path) -> u64 {
        std::fs::read_dir(p)
            .into_iter()
            .flatten()
            .flatten()
            .map(|e| match e.file_type() {
                Ok(t) if t.is_dir() => walk(&e.path()),
                Ok(t) if t.is_file() => e.metadata().map(|m| m.len()).unwrap_or(0),
                _ => 0,
            })
            .sum()
    }
    tauri::async_runtime::spawn_blocking(move || walk(Path::new(&path))).await.map_err(|e| e.to_string())
}

#[tauri::command]
fn uninstall_game(state: S, key: String) -> Result<String, String> {
    let g = find(&state, &key)?;
    let open = |u: &str| open::that_detached(u).map_err(|e| e.to_string());
    match g.store.as_str() {
        "steam" => open(&format!("steam://uninstall/{}", g.id)).map(|_| "Steam will ask you to confirm.".into()),
        "gog" => {
            let unins = g.install_path.as_deref().map(|p| Path::new(p).join("unins000.exe")).filter(|p| p.exists());
            match unins {
                Some(p) => std::process::Command::new(p).spawn().map(|_| "GOG uninstaller opened.".into()).map_err(|e| e.to_string()),
                None => open("ms-settings:appsfeatures").map(|_| "Remove it from Windows' installed apps list.".into()),
            }
        }
        "epic" => open("com.epicgames.launcher://store/library").map(|_| "Uninstall it from the Epic library (… menu → Uninstall).".into()),
        "custom" => Err("Custom games aren't installed by a store. Use “Remove from library” instead.".into()),
        _ => open("ms-settings:appsfeatures").map(|_| "Remove it from Windows' installed apps list.".into()),
    }
}

#[tauri::command]
fn open_folder(path: String) -> Result<(), String> {
    if !Path::new(&path).is_dir() {
        return Err("Folder not found".into());
    }
    open::that_detached(&path).map_err(|e| e.to_string())
}

#[tauri::command]
fn open_store_page(app_id: String) -> Result<(), String> {
    if !app_id.chars().all(|c| c.is_ascii_digit()) {
        return Err("Invalid app id".into());
    }
    open::that_detached(format!("steam://store/{app_id}")).map_err(|e| e.to_string())
}

#[tauri::command]
fn open_url(url: String) -> Result<(), String> {
    if !url.starts_with("https://") {
        return Err("Only https links can be opened".into());
    }
    open::that_detached(&url).map_err(|e| e.to_string())
}

// ---------------- Stats, free games, friends ----------------

#[tauri::command]
fn get_daily(state: S) -> Value {
    let mut d = state.data.lock().unwrap();
    let cutoff = today() - 400;
    d.daily.retain(|day, _| *day >= cutoff);
    json!({ "today": today(), "days": d.daily })
}

#[tauri::command]
async fn free_games() -> Result<Value, String> {
    net::free_games().await
}

#[tauri::command]
async fn steam_friends(state: S<'_>) -> Result<Value, String> {
    let key = state.data.lock().unwrap().settings.steam_api_key.clone();
    if key.is_empty() {
        return Err("no_key".into());
    }
    let steam_id = steam::current_steam_id().ok_or("Couldn't find your Steam account on this PC")?;
    net::steam_friends(&key, &steam_id).await
}

// ---------------- Save / mod / config folders ----------------

fn clean_name(name: &str) -> String {
    name.chars().filter(|c| !matches!(c, '™' | '®' | '©' | ':' | '?' | '*' | '"' | '<' | '>' | '|' | '/' | '\\')).collect::<String>().trim().to_string()
}

/// Known save/mod/config folders that exist for this game, plus the ones the user added.
#[tauri::command]
fn game_folders(state: S, key: String) -> Result<Vec<Folder>, String> {
    let g = find(&state, &key)?;
    let mut out: Vec<Folder> = Vec::new();
    let mut push = |label: &str, p: std::path::PathBuf| {
        let path = p.to_string_lossy().to_string();
        if p.is_dir() && !out.iter().any(|f| f.path.eq_ignore_ascii_case(&path)) {
            out.push(Folder { label: label.into(), path });
        }
    };
    let mut names = vec![clean_name(&g.name)];
    if let Some(dir) = g.install_path.as_deref().and_then(|p| Path::new(p).file_name()).map(|n| n.to_string_lossy().to_string()) {
        if !names.contains(&dir) {
            names.push(dir);
        }
    }
    let env = |k: &str| std::env::var(k).ok().map(std::path::PathBuf::from);
    let home = env("USERPROFILE");
    for n in &names {
        if n.is_empty() {
            continue;
        }
        if let Some(h) = &home {
            push("Saves (My Games)", h.join("Documents").join("My Games").join(n));
            push("Saves (Saved Games)", h.join("Saved Games").join(n));
            push("Documents folder", h.join("Documents").join(n));
            push("Config (LocalLow)", h.join("AppData").join("LocalLow").join(n));
        }
        if let Some(p) = env("APPDATA") { push("Config (AppData)", p.join(n)); }
        if let Some(p) = env("LOCALAPPDATA") { push("Config (Local AppData)", p.join(n)); }
    }
    if let Some(inst) = g.install_path.as_deref().map(Path::new) {
        for (label, sub) in [("Mods", "Mods"), ("Mods", "mods"), ("BepInEx (mods)", "BepInEx"), ("Plugins", "plugins")] {
            push(label, inst.join(sub));
        }
    }
    if g.store == "steam" {
        if let (Some(root), Some(id)) = (steam::root(), steam::current_steam_id()) {
            if let Ok(id64) = id.parse::<u64>() {
                let account = id64.saturating_sub(76561197960265728);
                push("Steam Cloud saves", root.join("userdata").join(account.to_string()).join(&g.id));
            }
        }
        if let Some(lib) = g.install_path.as_deref().and_then(|p| Path::new(p).parent()).and_then(|p| p.parent()) {
            push("Steam Workshop", lib.join("workshop").join("content").join(&g.id));
        }
    }
    let custom = state.data.lock().unwrap().folders.get(&key).cloned().unwrap_or_default();
    for f in custom {
        if !out.iter().any(|x| x.path.eq_ignore_ascii_case(&f.path)) {
            out.push(Folder { label: format!("★ {}", f.label), path: f.path });
        }
    }
    Ok(out)
}

#[tauri::command]
async fn add_game_folder(app: AppHandle, state: S<'_>, key: String) -> Result<bool, String> {
    let Some(dir) = app.dialog().file().set_title("Choose a folder for this game").blocking_pick_folder() else {
        return Ok(false);
    };
    let path = dir.into_path().map_err(|e| e.to_string())?;
    let label = path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| "Folder".into());
    let mut d = state.data.lock().unwrap();
    d.folders.entry(key).or_default().push(Folder { label, path: path.to_string_lossy().to_string() });
    d.save();
    Ok(true)
}

#[tauri::command]
fn remove_game_folder(state: S, key: String, path: String) {
    let mut d = state.data.lock().unwrap();
    if let Some(list) = d.folders.get_mut(&key) {
        list.retain(|f| f.path != path);
    }
    d.save();
}

// ---------------- Backup ----------------

/// Saves playtime, custom games, art, wishlist, folders and the UI's local data to one JSON file.
#[tauri::command]
async fn export_backup(app: AppHandle, state: S<'_>, local: Value) -> Result<bool, String> {
    let Some(file) = app.dialog().file().add_filter("Backup", &["json"]).set_file_name("game-launcher-backup.json").blocking_save_file() else {
        return Ok(false);
    };
    let path = file.into_path().map_err(|e| e.to_string())?;
    let text = {
        let d = state.data.lock().unwrap();
        let mut settings = serde_json::to_value(&d.settings).unwrap_or(Value::Null);
        // API keys stay on this PC.
        settings["sgdb_key"] = json!("");
        settings["steam_api_key"] = json!("");
        serde_json::to_string_pretty(&json!({
            "app": "game-launcher", "backup_version": 1, "created": now(),
            "local": local,
            "data": {
                "playtime": d.playtime, "last_played": d.last_played, "daily": d.daily, "custom_games": d.custom_games,
                "art": d.art, "wishlist": d.wishlist, "folders": d.folders, "tray_favorites": d.tray_favorites, "settings": settings,
            }
        }))
        .map_err(|e| e.to_string())?
    };
    std::fs::write(&path, text).map_err(|e| e.to_string())?;
    Ok(true)
}

/// Restores a backup file. Returns the UI's local data so the front end can put it back.
#[tauri::command]
async fn import_backup(app: AppHandle, state: S<'_>) -> Result<Option<Value>, String> {
    let Some(file) = app.dialog().file().add_filter("Backup", &["json"]).blocking_pick_file() else {
        return Ok(None);
    };
    let path = file.into_path().map_err(|e| e.to_string())?;
    let v: Value = serde_json::from_str(&std::fs::read_to_string(&path).map_err(|e| e.to_string())?).map_err(|_| "That file isn't a Game Launcher backup")?;
    if v["app"] != "game-launcher" {
        return Err("That file isn't a Game Launcher backup".into());
    }
    let b = &v["data"];
    let take = |k: &str| b[k].clone();
    {
        let mut d = state.data.lock().unwrap();
        macro_rules! restore {
            ($field:ident) => {
                if let Ok(x) = serde_json::from_value(take(stringify!($field))) {
                    d.$field = x;
                }
            };
        }
        restore!(playtime);
        restore!(last_played);
        restore!(daily);
        restore!(custom_games);
        restore!(art);
        restore!(wishlist);
        restore!(folders);
        restore!(tray_favorites);
        if let Ok(mut s) = serde_json::from_value::<Settings>(take("settings")) {
            // Keep this PC's API keys.
            s.sgdb_key = d.settings.sgdb_key.clone();
            s.steam_api_key = d.settings.steam_api_key.clone();
            d.settings = s;
        }
        d.save();
    }
    Ok(Some(v["local"].clone()))
}

// ---------------- Prices, status, updates feed ----------------

#[tauri::command]
async fn game_deals(state: S<'_>, key: String) -> Result<Value, String> {
    let g = find(&state, &key)?;
    let steam = (g.store == "steam").then_some(g.id.as_str());
    net::game_deals(steam, &g.name).await
}

#[tauri::command]
async fn wishlist_deals(id: String) -> Result<Value, String> {
    net::deals_for_id(&id).await
}

#[tauri::command]
fn price_history(state: S, id: String) -> Vec<(i64, f64)> {
    state.data.lock().unwrap().price_history.get(&id).cloned().unwrap_or_default()
}

#[tauri::command]
async fn server_status() -> Value {
    net::server_status().await
}

/// Latest news for several Steam games at once, newest first.
#[tauri::command]
async fn updates_feed(app_ids: Vec<String>) -> Result<Value, String> {
    let ids: Vec<String> = app_ids.into_iter().filter(|i| digits(i).is_ok()).take(40).collect();
    let handles: Vec<_> = ids
        .into_iter()
        .map(|id| tauri::async_runtime::spawn(async move { (id.clone(), net::steam_news(&id).await) }))
        .collect();
    let mut items = Vec::new();
    for h in handles {
        if let Ok((id, Ok(Value::Array(list)))) = h.await {
            for mut n in list.into_iter().take(3) {
                n["app_id"] = json!(id);
                items.push(n);
            }
        }
    }
    items.sort_by(|a, b| b["date"].as_i64().cmp(&a["date"].as_i64()));
    Ok(Value::Array(items))
}

// ---------------- Mod managers ----------------

fn mod_tool_paths() -> Vec<(String, std::path::PathBuf)> {
    let env = |k: &str| std::env::var(k).ok().map(std::path::PathBuf::from);
    let mut c: Vec<(&str, Option<std::path::PathBuf>)> = vec![
        ("Vortex (Nexus Mods)", env("ProgramFiles").map(|p| p.join(r"Black Tree Gaming Ltd\Vortex\Vortex.exe"))),
        ("r2modman (Thunderstore)", env("LOCALAPPDATA").map(|p| p.join(r"Programs\r2modman\r2modman.exe"))),
        ("Gale (Thunderstore)", env("LOCALAPPDATA").map(|p| p.join(r"Gale\gale.exe"))),
        ("CurseForge", env("LOCALAPPDATA").map(|p| p.join(r"Programs\CurseForge Windows\CurseForge.exe"))),
        ("Mod Organizer 2", env("ProgramFiles").map(|p| p.join(r"Mod Organizer 2\ModOrganizer.exe"))),
        ("Modrinth App", env("LOCALAPPDATA").map(|p| p.join(r"Modrinth App\Modrinth App.exe"))),
    ];
    c.push(("Modrinth App", env("ProgramFiles").map(|p| p.join(r"Modrinth App\Modrinth App.exe"))));
    let mut out: Vec<(String, std::path::PathBuf)> = Vec::new();
    for (name, path) in c {
        if let Some(p) = path.filter(|p| p.exists()) {
            if !out.iter().any(|(n, _)| n == name) {
                out.push((name.to_string(), p));
            }
        }
    }
    out
}

#[tauri::command]
fn mod_tools() -> Vec<Value> {
    mod_tool_paths().into_iter().map(|(n, p)| json!({ "name": n, "path": p.to_string_lossy() })).collect()
}

#[tauri::command]
fn open_tool(path: String) -> Result<(), String> {
    // Only programs we detected ourselves can be started.
    let p = mod_tool_paths().into_iter().find(|(_, p)| p.to_string_lossy() == path).ok_or("Unknown program")?.1;
    std::process::Command::new(&p).current_dir(p.parent().unwrap_or(Path::new("."))).spawn().map(|_| ()).map_err(|e| e.to_string())
}

// ---------------- Custom background ----------------

/// Copies a chosen image or video into the app's folder and returns its path.
#[tauri::command]
async fn set_background(app: AppHandle) -> Result<Option<String>, String> {
    let Some(file) = app.dialog().file().set_title("Choose a background").add_filter("Images and videos", &["jpg", "jpeg", "png", "webp", "gif", "mp4", "webm"]).blocking_pick_file() else {
        return Ok(None);
    };
    let src = file.into_path().map_err(|e| e.to_string())?;
    let ext = src.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_else(|| "png".into());
    let meta = std::fs::metadata(&src).map_err(|e| e.to_string())?;
    if meta.len() > 300 * 1024 * 1024 {
        return Err("That file is too big (max 300 MB)".into());
    }
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    for e in std::fs::read_dir(&dir).into_iter().flatten().flatten() {
        if e.file_name().to_string_lossy().starts_with("background.") {
            let _ = std::fs::remove_file(e.path());
        }
    }
    let dest = dir.join(format!("background.{ext}"));
    std::fs::copy(&src, &dest).map_err(|e| e.to_string())?;
    Ok(Some(dest.to_string_lossy().to_string()))
}

#[tauri::command]
fn clear_background(app: AppHandle) {
    if let Ok(dir) = app.path().app_data_dir() {
        for e in std::fs::read_dir(&dir).into_iter().flatten().flatten() {
            if e.file_name().to_string_lossy().starts_with("background.") {
                let _ = std::fs::remove_file(e.path());
            }
        }
    }
}

// ---------------- Drives ----------------

#[derive(Serialize)]
struct Drive {
    letter: String,
    name: String,
    total: u64,
    free: u64,
}

#[tauri::command]
fn get_drives() -> Vec<Drive> {
    let disks = sysinfo::Disks::new_with_refreshed_list();
    let mut out: Vec<Drive> = disks
        .list()
        .iter()
        .filter_map(|d| {
            let mount = d.mount_point().to_string_lossy().to_string();
            let letter = mount.chars().next().filter(|c| c.is_ascii_alphabetic())?.to_ascii_uppercase();
            Some(Drive { letter: format!("{letter}:"), name: d.name().to_string_lossy().to_string(), total: d.total_space(), free: d.available_space() })
        })
        .collect();
    out.sort_by(|a, b| a.letter.cmp(&b.letter));
    out.dedup_by(|a, b| a.letter == b.letter);
    out
}

// ---------------- Updates ----------------

const REPO: &str = "Superptoficial/Game-Launcher";

fn version_tuple(v: &str) -> (u64, u64, u64) {
    let mut p = v.trim_start_matches('v').split(['.', '-']).map(|x| x.parse::<u64>().unwrap_or(0));
    (p.next().unwrap_or(0), p.next().unwrap_or(0), p.next().unwrap_or(0))
}

/// Looks for a newer release on GitHub. Returns null when up to date.
#[tauri::command]
async fn check_update(app: AppHandle) -> Result<Value, String> {
    let current = app.package_info().version.to_string();
    let res = reqwest::Client::builder()
        .user_agent("GameLauncher-updater")
        .build()
        .map_err(|e| e.to_string())?
        .get(format!("https://api.github.com/repos/{REPO}/releases/latest"))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if res.status().as_u16() == 404 {
        // Private repos look like "not found" to an unsigned-in request.
        return Err("Can't reach the releases page. The GitHub repo may be private.".into());
    }
    if !res.status().is_success() {
        return Err(format!("GitHub answered HTTP {}", res.status().as_u16()));
    }
    let rel: Value = res.json().await.map_err(|e| e.to_string())?;
    let tag = rel["tag_name"].as_str().unwrap_or_default().to_string();
    if version_tuple(&tag) <= version_tuple(&current) {
        return Ok(Value::Null);
    }
    let url = rel["assets"]
        .as_array()
        .and_then(|a| a.iter().find(|x| x["name"].as_str().is_some_and(|n| n.ends_with("-setup.exe"))))
        .and_then(|x| x["browser_download_url"].as_str())
        .ok_or("The new release has no installer yet")?;
    Ok(json!({ "version": tag.trim_start_matches('v'), "current": current, "notes": rel["body"], "url": url, "page": rel["html_url"] }))
}

/// Downloads the new installer and runs it; the app closes so it can be replaced.
#[tauri::command]
async fn install_update(app: AppHandle, url: String) -> Result<(), String> {
    let prefix = format!("https://github.com/{REPO}/releases/download/");
    if !url.starts_with(&prefix) || !url.ends_with("-setup.exe") {
        return Err("Unexpected download link".into());
    }
    let bytes = reqwest::Client::builder()
        .user_agent("GameLauncher-updater")
        .build()
        .map_err(|e| e.to_string())?
        .get(&url)
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|e| e.to_string())?
        .bytes()
        .await
        .map_err(|e| e.to_string())?;
    let path = std::env::temp_dir().join("GameLauncher-update-setup.exe");
    std::fs::write(&path, &bytes).map_err(|e| e.to_string())?;
    // /P = passive install (progress bar, no questions), /R = reopen the app afterwards.
    std::process::Command::new(&path).args(["/P", "/R"]).spawn().map_err(|e| e.to_string())?;
    app.exit(0);
    Ok(())
}

#[tauri::command]
fn app_version(app: AppHandle) -> String {
    app.package_info().version.to_string()
}

// ---------------- Store info, news, achievements ----------------

fn digits(id: &str) -> Result<(), String> {
    if !id.is_empty() && id.chars().all(|c| c.is_ascii_digit()) { Ok(()) } else { Err("Invalid app id".into()) }
}

/// Store page data for any game. Non-Steam games are matched to Steam by name.
#[tauri::command]
async fn store_info(state: S<'_>, key: String) -> Result<Value, String> {
    let g = find(&state, &key)?;
    let app_id = if g.store == "steam" {
        g.id.clone()
    } else {
        net::find_steam_app(&g.name).await?.ok_or("No store info found for this game")?
    };
    let data = net::steam_details(&app_id).await?;
    Ok(json!({ "app_id": app_id, "matched": g.store != "steam", "data": data }))
}

#[tauri::command]
async fn steam_news(app_id: String) -> Result<Value, String> {
    digits(&app_id)?;
    net::steam_news(&app_id).await
}

#[tauri::command]
async fn achievements(state: S<'_>, app_id: String) -> Result<Value, String> {
    digits(&app_id)?;
    let key = state.data.lock().unwrap().settings.steam_api_key.clone();
    if key.is_empty() {
        return Err("no_key".into());
    }
    let steam_id = steam::current_steam_id().ok_or("Couldn't find your Steam account")?;
    net::achievements(&app_id, &key, &steam_id).await
}

// ---------------- Artwork (SteamGridDB) ----------------

fn sgdb_key(state: &S) -> Result<String, String> {
    let k = state.data.lock().unwrap().settings.sgdb_key.clone();
    if k.is_empty() { Err("no_key".into()) } else { Ok(k) }
}

#[tauri::command]
async fn sgdb_search(state: S<'_>, name: String) -> Result<Value, String> {
    let key = sgdb_key(&state)?;
    net::sgdb_search(&name, &key).await
}

#[tauri::command]
async fn sgdb_images(state: S<'_>, kind: String, id: String, steam_app: bool) -> Result<Vec<String>, String> {
    let key = sgdb_key(&state)?;
    digits(&id)?;
    net::sgdb_images(&kind, &id, steam_app, &key).await
}

fn store_art(state: &S, key: &str, f: impl FnOnce(&mut Art)) -> Art {
    let mut d = state.data.lock().unwrap();
    let art = d.art.entry(key.to_string()).or_default();
    f(art);
    let out = art.clone();
    d.save();
    out
}

/// Sets (or clears, with `url: null`) a custom cover, hero or logo.
#[tauri::command]
fn set_art(state: S, key: String, kind: String, url: Option<String>) -> Result<Art, String> {
    if url.as_deref().is_some_and(|u| !u.starts_with("https://")) {
        return Err("Bad image URL".into());
    }
    let art = store_art(&state, &key, |a| match kind.as_str() {
        "cover" => a.cover = url,
        "hero" => a.hero = url,
        "logo" => a.logo = url,
        _ => {}
    });
    Ok(art)
}

/// Fills in missing art for a non-Steam game from SteamGridDB.
#[tauri::command]
async fn auto_art(state: S<'_>, key: String) -> Result<Art, String> {
    let api = sgdb_key(&state)?;
    let g = find(&state, &key)?;
    let results = net::sgdb_search(&g.name, &api).await?;
    let Some(id) = results.get(0).and_then(|r| r["id"].as_u64()).map(|i| i.to_string()) else {
        return Ok(store_art(&state, &key, |_| {}));
    };
    let first = |v: Result<Vec<String>, String>| v.ok().and_then(|l| l.into_iter().next());
    let cover = first(net::sgdb_images("grids", &id, false, &api).await);
    let hero = first(net::sgdb_images("heroes", &id, false, &api).await);
    let logo = first(net::sgdb_images("logos", &id, false, &api).await);
    Ok(store_art(&state, &key, |a| {
        a.cover = a.cover.take().or(cover);
        a.hero = a.hero.take().or(hero);
        a.logo = a.logo.take().or(logo);
    }))
}

// ---------------- Settings ----------------

#[tauri::command]
fn get_settings(app: AppHandle, state: S) -> Value {
    let s = state.data.lock().unwrap().settings.clone();
    json!({
        "settings": s,
        "autostart": app.autolaunch().is_enabled().unwrap_or(false),
        "steam_id": steam::current_steam_id(),
    })
}

#[tauri::command]
fn save_settings(app: AppHandle, state: S, settings: Settings, autostart: bool) -> Result<(), String> {
    {
        let mut d = state.data.lock().unwrap();
        d.settings = Settings { sgdb_key: settings.sgdb_key.trim().into(), steam_api_key: settings.steam_api_key.trim().into(), ..settings };
        d.save();
    }
    let al = app.autolaunch();
    (if autostart { al.enable() } else { al.disable() }).map_err(|e| format!("Couldn't change start-with-Windows: {e}"))
}

// ---------------- Tray ----------------

fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

fn tray_menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let state = app.state::<AppState>();
    let favs = state.data.lock().unwrap().tray_favorites.clone();
    let games = state.games.lock().unwrap().clone();
    let menu = Menu::new(app)?;
    menu.append(&MenuItem::with_id(app, "show", "Open Game Launcher", true, None::<&str>)?)?;
    let fav_games: Vec<&Game> = favs.iter().filter_map(|k| games.iter().find(|g| &g.key == k)).take(12).collect();
    if !fav_games.is_empty() {
        menu.append(&PredefinedMenuItem::separator(app)?)?;
        for g in fav_games {
            menu.append(&MenuItem::with_id(app, format!("play:{}", g.key), format!("▶  {}", g.name), true, None::<&str>)?)?;
        }
    }
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    menu.append(&MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?)?;
    Ok(menu)
}

fn refresh_tray(app: &AppHandle) {
    if let (Some(tray), Ok(menu)) = (app.tray_by_id("main"), tray_menu(app)) {
        let _ = tray.set_menu(Some(menu));
    }
}

#[tauri::command]
fn set_tray_favorites(app: AppHandle, state: S, keys: Vec<String>) {
    {
        let mut d = state.data.lock().unwrap();
        if d.tray_favorites == keys {
            return;
        }
        d.tray_favorites = keys;
        d.save();
    }
    refresh_tray(&app);
}

// ---------------- Wishlist / price alerts ----------------

#[tauri::command]
async fn deal_search(title: String) -> Result<Value, String> {
    net::deal_search(&title).await
}

#[tauri::command]
fn wishlist_get(state: S) -> Vec<WishItem> {
    state.data.lock().unwrap().wishlist.clone()
}

#[tauri::command]
fn wishlist_add(state: S, item: WishItem) -> Vec<WishItem> {
    let mut d = state.data.lock().unwrap();
    if !d.wishlist.iter().any(|w| w.id == item.id) {
        d.wishlist.push(item);
        d.save();
    }
    d.wishlist.clone()
}

#[tauri::command]
fn wishlist_remove(state: S, id: String) -> Vec<WishItem> {
    let mut d = state.data.lock().unwrap();
    d.wishlist.retain(|w| w.id != id);
    d.save();
    d.wishlist.clone()
}

#[tauri::command]
fn wishlist_set_target(state: S, id: String, target: f64) -> Vec<WishItem> {
    let mut d = state.data.lock().unwrap();
    if let Some(w) = d.wishlist.iter_mut().find(|w| w.id == id) {
        w.target = target.max(0.0);
        w.notified = false;
    }
    d.save();
    d.wishlist.clone()
}

/// Updates wishlist prices and sends a notification for anything at or below its target.
async fn update_prices(app: &AppHandle) -> Result<Vec<WishItem>, String> {
    let state = app.state::<AppState>();
    let ids: Vec<String> = state.data.lock().unwrap().wishlist.iter().map(|w| w.id.clone()).collect();
    let mut prices = Vec::new();
    for chunk in ids.chunks(25) {
        prices.extend(net::best_prices(chunk).await?);
    }
    let (list, alerts) = {
        let mut d = state.data.lock().unwrap();
        let alerts_on = d.settings.price_alerts;
        let mut alerts = Vec::new();
        let d = &mut *d;
        let d_hist = &mut d.price_history;
        for w in d.wishlist.iter_mut() {
            if let Some((_, p)) = prices.iter().find(|(id, _)| id == &w.id) {
                let day = today();
                let hist = d_hist.entry(w.id.clone()).or_default();
                match hist.last_mut() {
                    Some(last) if last.0 == day => last.1 = last.1.min(p.price),
                    _ => hist.push((day, p.price)),
                }
                w.price = Some(p.price);
                w.retail = Some(p.retail);
                w.store = Some(p.store.clone());
                w.deal_id = Some(p.deal_id.clone());
                if p.price <= w.target && !w.notified {
                    w.notified = true;
                    if alerts_on {
                        alerts.push(format!("{} is ${:.2} on {}", w.title, p.price, p.store));
                    }
                } else if p.price > w.target {
                    w.notified = false;
                }
            }
        }
        d.save();
        (d.wishlist.clone(), alerts)
    };
    for a in alerts {
        let _ = app.notification().builder().title("Price alert").body(a).show();
    }
    Ok(list)
}

#[tauri::command]
async fn wishlist_refresh(app: AppHandle) -> Result<Vec<WishItem>, String> {
    update_prices(&app).await
}

// ---------------- App ----------------

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, Some(vec!["--minimized"])))
        .setup(|app| {
            let path = app.path().app_data_dir()?.join("data.json");
            app.manage(AppState { games: Mutex::new(vec![]), data: Mutex::new(Data::load(path)), running: Mutex::new(vec![]) });

            let menu = tray_menu(app.handle())?;
            TrayIconBuilder::with_id("main")
                .icon(app.default_window_icon().cloned().expect("app icon"))
                .tooltip("Game Launcher")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, e| match e.id.as_ref() {
                    "show" => show_main(app),
                    "quit" => app.exit(0),
                    id if id.starts_with("play:") => {
                        let state = app.state::<AppState>();
                        let g = state.games.lock().unwrap().iter().find(|g| g.key == id[5..]).cloned();
                        if let Some(g) = g {
                            if do_launch(&g).is_ok() {
                                let mut d = state.data.lock().unwrap();
                                d.last_played.insert(g.key, now());
                                d.save();
                            }
                        }
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, e| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                        show_main(tray.app_handle());
                    }
                })
                .build(app)?;

            if std::env::args().any(|a| a == "--minimized") {
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.hide();
                }
            }

            // Playtime: every 10 s, see which games are running and add the time.
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                let mut sys = sysinfo::System::new();
                let mut ticks = 0u32;
                loop {
                    std::thread::sleep(Duration::from_secs(10));
                    let state = handle.state::<AppState>();
                    let tracked: Vec<(String, String)> = state.games.lock().unwrap().iter().filter_map(|g| g.track().map(|t| (g.key.clone(), t))).collect();
                    if tracked.is_empty() {
                        continue;
                    }
                    playtime::refresh(&mut sys);
                    let running = playtime::running(&sys, &tracked);
                    if !running.is_empty() {
                        let mut d = state.data.lock().unwrap();
                        let day = today();
                        for k in &running {
                            *d.daily.entry(day).or_default().entry(k.clone()).or_default() += 10;
                            *d.playtime.entry(k.clone()).or_default() += 10;
                            d.last_played.insert(k.clone(), now());
                        }
                        ticks += 1;
                        if ticks % 6 == 0 {
                            d.save();
                        }
                    } else if ticks % 6 != 0 {
                        ticks = 0;
                        state.data.lock().unwrap().save();
                    }
                    *state.running.lock().unwrap() = running;
                }
            });

            // Price alerts: check a minute after start, then every 6 hours.
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_secs(60));
                loop {
                    let enabled = {
                        let state = handle.state::<AppState>();
                        let d = state.data.lock().unwrap();
                        d.settings.price_alerts && !d.wishlist.is_empty()
                    };
                    if enabled {
                        let _ = tauri::async_runtime::block_on(update_prices(&handle));
                    }
                    std::thread::sleep(Duration::from_secs(6 * 3600));
                }
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let to_tray = window.state::<AppState>().data.lock().unwrap().settings.minimize_to_tray;
                if to_tray {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_games, get_running, launch_game, add_custom_game, rename_custom_game, remove_custom_game,
            folder_size, uninstall_game, get_drives, check_update, install_update, app_version,
            get_daily, free_games, steam_friends, game_deals, wishlist_deals, price_history, server_status, updates_feed, mod_tools, open_tool, set_background, clear_background, game_folders, add_game_folder, remove_game_folder, export_backup, import_backup, open_folder, open_store_page, open_url,
            store_info, steam_news, achievements,
            sgdb_search, sgdb_images, set_art, auto_art,
            get_settings, save_settings, set_tray_favorites,
            deal_search, wishlist_get, wishlist_add, wishlist_remove, wishlist_set_target, wishlist_refresh
        ])
        .run(tauri::generate_context!())
        .expect("error while running Game Launcher");
}
