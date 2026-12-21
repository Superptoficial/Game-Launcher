#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod epic;
mod steam;

use serde::Serialize;
use std::path::Path;

#[derive(Serialize, Clone, Debug)]
pub struct Game {
    pub id: String,
    pub name: String,
    pub store: &'static str,
    pub launch_url: String,
    pub cover: Option<String>,
    pub install_path: Option<String>,
    pub size_bytes: Option<u64>,
    pub version: Option<String>,
}

#[tauri::command]
fn get_games() -> Vec<Game> {
    let mut games = steam::scan();
    games.extend(epic::scan());
    games
}

#[tauri::command]
fn launch_game(url: String) -> Result<(), String> {
    // Only allow the store protocols we generate ourselves.
    if !(url.starts_with("steam://rungameid/") || url.starts_with("com.epicgames.launcher://apps/")) {
        return Err("Unsupported launch URL".into());
    }
    open::that_detached(&url).map_err(|e| e.to_string())
}

/// Steam store page data (description, screenshots, developer, etc.).
#[tauri::command]
async fn steam_details(app_id: String) -> Result<serde_json::Value, String> {
    if app_id.is_empty() || !app_id.chars().all(|c| c.is_ascii_digit()) {
        return Err("Invalid app id".into());
    }
    let url = format!("https://store.steampowered.com/api/appdetails?appids={app_id}&l=english");
    let json: serde_json::Value = reqwest::get(&url).await.map_err(|e| e.to_string())?
        .json().await.map_err(|e| e.to_string())?;
    let entry = &json[&app_id];
    if entry["success"].as_bool() != Some(true) {
        return Err("No store page for this game".into());
    }
    Ok(entry["data"].clone())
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

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![get_games, launch_game, steam_details, open_folder, open_store_page])
        .run(tauri::generate_context!())
        .expect("error while running Game Launcher");
}
