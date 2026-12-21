# Game Launcher

A Windows app that shows your installed **Steam** and **Epic Games** games in one library and launches them.

Built with Tauri 2 (Rust) and React.

## Features
- Finds installed Steam games (every Steam library folder) and Epic games automatically
- Launches through Steam and Epic, so DRM, cloud saves and overlays still work
- Steam cover art, search, store filters and favorites

## Download
Every push to `main` builds an installer. Open the **Actions** tab, pick the latest run, and download `game-launcher-windows`.

## Run from source
You need [Node.js](https://nodejs.org), [Rust](https://rustup.rs) and the [Tauri Windows prerequisites](https://tauri.app/start/prerequisites/).

```
npm install
npm run tauri dev      # run in development
npm run tauri build    # build the installer
```

## Roadmap
- Epic cover art
- Playtime tracking and recently played
- GOG, EA, Ubisoft and custom .exe games
