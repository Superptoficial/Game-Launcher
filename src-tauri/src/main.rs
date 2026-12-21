#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod epic;
mod steam;

use serde::Serialize;

#[derive(Serialize, Clone, Debug)]
pub struct Game {
    pub id: String,
    pub name: String,
    pub store: &'static str,
    pub launch_url: String,
    pub cover: Option<String>,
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

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![get_games, launch_game])
        .run(tauri::generate_context!())
        .expect("error while running Game Launcher");
}
