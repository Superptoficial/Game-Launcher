use crate::Game;
use std::fs;
use std::path::{Path, PathBuf};

// Tools/runtimes that show up as "installed apps" but aren't games.
const SKIP_IDS: &[&str] = &["228980", "1070560", "1391110", "1628350", "1493710"];

fn steam_root() -> Option<PathBuf> {
    #[cfg(windows)]
    {
        use winreg::{enums::HKEY_CURRENT_USER, RegKey};
        if let Ok(k) = RegKey::predef(HKEY_CURRENT_USER).open_subkey("Software\\Valve\\Steam") {
            if let Ok(p) = k.get_value::<String, _>("SteamPath") {
                let p = PathBuf::from(p.replace('/', "\\"));
                if p.exists() {
                    return Some(p);
                }
            }
        }
    }
    let fallback = PathBuf::from(r"C:\Program Files (x86)\Steam");
    fallback.exists().then_some(fallback)
}

/// Extracts `"key"  "value"` pairs from Valve's KeyValues (VDF/ACF) text.
pub fn kv_pairs(text: &str) -> Vec<(String, String)> {
    text.lines()
        .filter_map(|line| {
            let parts: Vec<&str> = line.split('"').collect();
            // Expected: ["\t", key, "\t\t", value, ""]
            if parts.len() >= 5 {
                Some((parts[1].to_lowercase(), parts[3].replace("\\\\", "\\")))
            } else {
                None
            }
        })
        .collect()
}

pub fn library_paths(root: &Path) -> Vec<PathBuf> {
    let mut libs = vec![root.to_path_buf()];
    if let Ok(text) = fs::read_to_string(root.join("steamapps").join("libraryfolders.vdf")) {
        for (k, v) in kv_pairs(&text) {
            if k == "path" {
                let p = PathBuf::from(v);
                if !libs.iter().any(|l| l.to_string_lossy().eq_ignore_ascii_case(&p.to_string_lossy())) {
                    libs.push(p);
                }
            }
        }
    }
    libs
}

pub fn parse_manifest(text: &str) -> Option<Game> {
    let pairs = kv_pairs(text);
    let get = |key: &str| pairs.iter().find(|(k, _)| k == key).map(|(_, v)| v.clone());
    let id = get("appid")?;
    let name = get("name")?;
    if SKIP_IDS.contains(&id.as_str()) || name.starts_with("Steamworks") || name.starts_with("Proton") || name.starts_with("Steam Linux Runtime") {
        return None;
    }
    Some(Game {
        install_path: get("installdir"),
        size_bytes: get("sizeondisk").and_then(|v| v.parse().ok()),
        version: get("buildid"),
        launch_url: format!("steam://rungameid/{id}"),
        cover: Some(format!("https://cdn.cloudflare.steamstatic.com/steam/apps/{id}/library_600x900.jpg")),
        id,
        name,
        store: "steam",
    })
}

pub fn scan() -> Vec<Game> {
    let Some(root) = steam_root() else { return vec![] };
    let mut games = Vec::new();
    for lib in library_paths(&root) {
        let Ok(entries) = fs::read_dir(lib.join("steamapps")) else { continue };
        for e in entries.flatten() {
            let name = e.file_name().to_string_lossy().to_string();
            if name.starts_with("appmanifest_") && name.ends_with(".acf") {
                if let Some(mut g) = fs::read_to_string(e.path()).ok().and_then(|t| parse_manifest(&t)) {
                    g.install_path = g.install_path.map(|d| lib.join("steamapps").join("common").join(d).to_string_lossy().to_string());
                    if !games.iter().any(|x: &Game| x.id == g.id) {
                        games.push(g);
                    }
                }
            }
        }
    }
    games
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_manifest() {
        let acf = "\"AppState\"\n{\n\t\"appid\"\t\t\"570\"\n\t\"name\"\t\t\"Dota 2\"\n\t\"installdir\"\t\t\"dota 2 beta\"\n}\n";
        let g = parse_manifest(acf).unwrap();
        assert_eq!(g.id, "570");
        assert_eq!(g.name, "Dota 2");
        assert_eq!(g.launch_url, "steam://rungameid/570");
    }

    #[test]
    fn skips_redist() {
        let acf = "\t\"appid\"\t\t\"228980\"\n\t\"name\"\t\t\"Steamworks Common Redistributables\"\n";
        assert!(parse_manifest(acf).is_none());
    }

    #[test]
    fn parses_library_paths() {
        let vdf = "\"libraryfolders\"\n{\n\t\"0\"\n\t{\n\t\t\"path\"\t\t\"D:\\\\SteamLibrary\"\n\t}\n}\n";
        let pairs = kv_pairs(vdf);
        assert!(pairs.contains(&("path".into(), "D:\\SteamLibrary".into())));
    }
}
