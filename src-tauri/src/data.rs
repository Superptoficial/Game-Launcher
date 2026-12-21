//! Data saved between runs: playtime, custom games, artwork choices, settings and wishlist.
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(default)]
pub struct Settings {
    pub sgdb_key: String,
    pub steam_api_key: String,
    pub minimize_to_tray: bool,
    pub price_alerts: bool,
    /// Turns off the automatic update check on startup.
    pub no_update_check: bool,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct CustomGame {
    pub id: String,
    pub name: String,
    pub exe: String,
    #[serde(default)]
    pub args: Vec<String>,
}

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(default)]
pub struct Art {
    pub cover: Option<String>,
    pub hero: Option<String>,
    pub logo: Option<String>,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct WishItem {
    pub id: String,
    pub title: String,
    pub thumb: String,
    pub target: f64,
    #[serde(default)]
    pub price: Option<f64>,
    #[serde(default)]
    pub retail: Option<f64>,
    #[serde(default)]
    pub store: Option<String>,
    #[serde(default)]
    pub deal_id: Option<String>,
    #[serde(default)]
    pub notified: bool,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Folder {
    pub label: String,
    pub path: String,
}

#[derive(Serialize, Deserialize, Default)]
#[serde(default)]
pub struct Data {
    /// Seconds played per game, per day (days since 1970-01-01).
    pub daily: HashMap<i64, HashMap<String, u64>>,
    /// Folder shortcuts the user added to a game (saves, mods, configs).
    pub folders: HashMap<String, Vec<Folder>>,
    /// Daily lowest price per wishlist game: (day, price).
    pub price_history: HashMap<String, Vec<(i64, f64)>>,
    pub playtime: HashMap<String, u64>,
    pub last_played: HashMap<String, i64>,
    pub custom_games: Vec<CustomGame>,
    pub art: HashMap<String, Art>,
    pub settings: Settings,
    pub wishlist: Vec<WishItem>,
    pub tray_favorites: Vec<String>,
    #[serde(skip)]
    pub path: PathBuf,
}

impl Data {
    pub fn load(path: PathBuf) -> Self {
        let mut d: Data = std::fs::read_to_string(&path).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
        d.path = path;
        d
    }

    pub fn save(&self) {
        if let Some(dir) = self.path.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        if let Ok(text) = serde_json::to_string_pretty(self) {
            // Write to a temp file first so a crash can't leave a half-written file.
            let tmp = self.path.with_extension("tmp");
            if std::fs::write(&tmp, text).is_ok() {
                let _ = std::fs::rename(&tmp, &self.path);
            }
        }
    }
}

pub fn today() -> i64 {
    now().div_euclid(86_400)
}

pub fn now() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0)
}
