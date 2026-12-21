use crate::Game;
use serde::Deserialize;
use std::fs;
use std::path::PathBuf;

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Manifest {
    display_name: String,
    app_name: String,
    catalog_namespace: String,
    catalog_item_id: String,
    #[serde(default)]
    b_is_incomplete_install: bool,
    #[serde(default)]
    install_location: Option<String>,
    #[serde(default)]
    install_size: Option<u64>,
    #[serde(default)]
    app_version_string: Option<String>,
    #[serde(default)]
    app_categories: Vec<String>,
}

fn manifests_dir() -> PathBuf {
    let base = std::env::var("ProgramData").unwrap_or_else(|_| r"C:\ProgramData".into());
    PathBuf::from(base).join(r"Epic\EpicGamesLauncher\Data\Manifests")
}

pub fn parse_manifest(text: &str) -> Option<Game> {
    let m: Manifest = serde_json::from_str(text).ok()?;
    // Skip half-installed games and non-game items (e.g. Unreal Engine, plugins).
    if m.b_is_incomplete_install || (!m.app_categories.is_empty() && !m.app_categories.iter().any(|c| c == "games")) {
        return None;
    }
    Some(Game {
        install_path: m.install_location,
        size_bytes: m.install_size,
        version: m.app_version_string,
        launch_url: format!(
            "com.epicgames.launcher://apps/{}%3A{}%3A{}?action=launch&silent=true",
            m.catalog_namespace, m.catalog_item_id, m.app_name
        ),
        id: m.app_name,
        name: m.display_name,
        store: "epic",
        cover: None,
    })
}

pub fn scan() -> Vec<Game> {
    let Ok(entries) = fs::read_dir(manifests_dir()) else { return vec![] };
    entries
        .flatten()
        .filter(|e| e.path().extension().is_some_and(|x| x == "item"))
        .filter_map(|e| fs::read_to_string(e.path()).ok())
        .filter_map(|t| parse_manifest(&t))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_manifest() {
        let json = r#"{"DisplayName":"Fortnite","AppName":"Fortnite","CatalogNamespace":"fn","CatalogItemId":"4fe7","bIsIncompleteInstall":false,"AppCategories":["public","games","applications"]}"#;
        let g = parse_manifest(json).unwrap();
        assert_eq!(g.name, "Fortnite");
        assert_eq!(g.launch_url, "com.epicgames.launcher://apps/fn%3A4fe7%3AFortnite?action=launch&silent=true");
    }

    #[test]
    fn skips_engine() {
        let json = r#"{"DisplayName":"Unreal Engine","AppName":"UE_5.3","CatalogNamespace":"ue","CatalogItemId":"x","AppCategories":["engines"]}"#;
        assert!(parse_manifest(json).is_none());
    }
}
