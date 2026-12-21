# Game Launcher

A Windows app that puts all your PC games in one library and launches them.

Built with Tauri 2 (Rust) and React.

## Features
- **Every store in one place:** Steam, Epic Games, GOG, Ubisoft Connect, Battle.net, EA app and Xbox / Game Pass are found automatically. Add anything else (emulators, indie games) with **＋** at the bottom left.
- **Playtime tracking:** see hours played, last played, and a "Continue playing" row.
- **Collections, favorites and hidden games:** right-click any game.
- **Game pages:** description, screenshots, news & patch notes, system requirements and Steam achievements. Non-Steam games are matched to their Steam store page.
- **Custom artwork:** pick covers, banners and logos from SteamGridDB. Missing covers are filled in automatically.
- **Big screen mode (🎮):** full-screen and controller-friendly.
- **Random game (🎲)** for when you can't decide.
- **Storage:** see what takes the most space and uninstall through the store.
- **Wishlist & price alerts:** best prices across stores (via CheapShark), with a notification when a game hits your target price.
- **Tray icon, close to tray and start with Windows.**
- **Themes:** Steam, Hydra, Epic Games, Xbox, GOG Galaxy and Playnite.

## Optional API keys (Settings)
- **SteamGridDB** (free): artwork for non-Steam games and custom art. Get one at https://www.steamgriddb.com/profile/preferences/api
- **Steam Web API** (free): achievements. Get one at https://steamcommunity.com/dev/apikey. Your Steam profile's game details must be public.

## Download
Every push to `main` builds an installer. Open the **Actions** tab, pick the latest run, and download `game-launcher-windows`.

## Run from source
You need [Node.js](https://nodejs.org), [Rust](https://rustup.rs) and the [Tauri Windows prerequisites](https://tauri.app/start/prerequisites/).

```
npm install
npm run tauri dev      # run in development
npm run tauri build    # build the installer
```
