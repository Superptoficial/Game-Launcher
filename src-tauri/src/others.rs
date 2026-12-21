//! GOG, Ubisoft Connect, Battle.net, EA app and Xbox / Game Pass detection (Windows only).
use crate::Game;
#[allow(unused_imports)]
use crate::Launch;

pub fn scan() -> Vec<Game> {
    #[cfg(windows)]
    {
        let mut v = win::gog();
        v.extend(win::ubisoft());
        let entries = win::uninstall_entries();
        v.extend(win::battlenet(&entries));
        v.extend(win::ea(&entries));
        v.extend(win::xbox());
        v
    }
    #[cfg(not(windows))]
    {
        vec![]
    }
}

/// Battle.net product codes used by `battlenet://<code>`.
pub fn battlenet_code(name: &str) -> Option<&'static str> {
    const CODES: &[(&str, &str)] = &[
        ("World of Warcraft", "WoW"),
        ("Overwatch", "Pro"),
        ("Diablo IV", "Fen"),
        ("Diablo II: Resurrected", "OSI"),
        ("Diablo III", "D3"),
        ("Diablo Immortal", "ANBS"),
        ("Hearthstone", "WTCG"),
        ("Heroes of the Storm", "Hero"),
        ("StarCraft II", "S2"),
        ("StarCraft", "S1"),
        ("Warcraft III", "W3"),
        ("Warcraft Rumble", "GRY"),
        ("Call of Duty", "Fore"),
    ];
    CODES.iter().find(|(n, _)| name.contains(n)).map(|(_, c)| *c)
}

/// Picks the most likely game executable in a folder (largest .exe that isn't a helper tool).
pub fn main_exe(dir: &std::path::Path) -> Option<std::path::PathBuf> {
    const SKIP: &[&str] = &["unins", "crash", "setup", "install", "cleanup", "easyanticheat", "eac", "report", "redist", "vc_", "dxsetup", "touchup", "activation", "helper", "updater"];
    let mut best: Option<(u64, std::path::PathBuf)> = None;
    let mut consider = |p: std::path::PathBuf| {
        let name = p.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
        if !name.ends_with(".exe") || SKIP.iter().any(|s| name.contains(s)) {
            return;
        }
        let size = std::fs::metadata(&p).map(|m| m.len()).unwrap_or(0);
        if best.as_ref().map_or(true, |(s, _)| size > *s) {
            best = Some((size, p));
        }
    };
    for e in std::fs::read_dir(dir).ok()?.flatten() {
        let p = e.path();
        if p.is_file() {
            consider(p);
        } else if p.is_dir() {
            let sub = p.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
            if ["bin", "binaries", "game", "win64", "x64"].contains(&sub.as_str()) {
                for e2 in std::fs::read_dir(&p).into_iter().flatten().flatten() {
                    if e2.path().is_file() {
                        consider(e2.path());
                    }
                }
            }
        }
    }
    best.map(|(_, p)| p)
}

/// Reads display name and app id from an Xbox `MicrosoftGame.config`.
pub fn parse_xbox_config(text: &str) -> (Option<String>, Option<String>) {
    let attr = |src: &str, name: &str| -> Option<String> {
        let start = src.find(&format!("{name}=\""))? + name.len() + 2;
        let end = src[start..].find('"')? + start;
        Some(src[start..end].to_string())
    };
    let name = attr(text, "DefaultDisplayName").filter(|n| !n.starts_with("ms-resource:"));
    let app_id = text.find("<Executable").and_then(|i| attr(&text[i..], "Id"));
    (name, app_id)
}

#[cfg(windows)]
mod win {
    use super::*;
    use std::os::windows::process::CommandExt;
    use std::path::Path;
    use winreg::{enums::*, RegKey};

    pub struct Entry {
        pub key: String,
        pub name: String,
        pub publisher: String,
        pub location: String,
    }

    pub fn uninstall_entries() -> Vec<Entry> {
        let roots = [
            (HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
            (HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall"),
            (HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Uninstall"),
        ];
        let mut out = Vec::new();
        for (hive, path) in roots {
            let Ok(root) = RegKey::predef(hive).open_subkey(path) else { continue };
            for key in root.enum_keys().flatten() {
                let Ok(k) = root.open_subkey(&key) else { continue };
                let get = |n: &str| k.get_value::<String, _>(n).unwrap_or_default();
                let name = get("DisplayName");
                if name.is_empty() {
                    continue;
                }
                out.push(Entry { key, name, publisher: get("Publisher"), location: get("InstallLocation").trim_matches('"').to_string() });
            }
        }
        out
    }

    pub fn gog() -> Vec<Game> {
        let Ok(root) = RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey(r"SOFTWARE\WOW6432Node\GOG.com\Games") else { return vec![] };
        root.enum_keys()
            .flatten()
            .filter_map(|id| {
                let k = root.open_subkey(&id).ok()?;
                let get = |n: &str| k.get_value::<String, _>(n).unwrap_or_default();
                let (name, exe, path) = (get("gameName"), get("exe"), get("path"));
                if name.is_empty() || exe.is_empty() || !Path::new(&exe).exists() {
                    return None;
                }
                let args = get("launchParam").split_whitespace().map(String::from).collect();
                let cwd = Some(get("workingDir")).filter(|s| !s.is_empty()).or(Some(path.clone()));
                let mut g = Game::new("gog", id, name, Launch::Exe { path: exe, args, cwd });
                g.install_path = Some(path);
                g.version = Some(get("ver")).filter(|s| !s.is_empty());
                Some(g)
            })
            .collect()
    }

    pub fn ubisoft() -> Vec<Game> {
        let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
        let Ok(root) = hklm.open_subkey(r"SOFTWARE\WOW6432Node\Ubisoft\Launcher\Installs") else { return vec![] };
        root.enum_keys()
            .flatten()
            .filter_map(|id| {
                let dir: String = root.open_subkey(&id).ok()?.get_value("InstallDir").ok()?;
                let dir = dir.replace('/', "\\");
                if !Path::new(&dir).exists() {
                    return None;
                }
                let name = hklm
                    .open_subkey(format!(r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\Uplay Install {id}"))
                    .and_then(|k| k.get_value::<String, _>("DisplayName"))
                    .ok()
                    .unwrap_or_else(|| Path::new(dir.trim_end_matches('\\')).file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or(id.clone()));
                let mut g = Game::new("ubisoft", id.clone(), name, Launch::Url(format!("uplay://launch/{id}/0")));
                g.install_path = Some(dir);
                Some(g)
            })
            .collect()
    }

    pub fn battlenet(entries: &[Entry]) -> Vec<Game> {
        entries
            .iter()
            .filter(|e| e.publisher == "Blizzard Entertainment" && e.name != "Battle.net" && !e.location.is_empty())
            .map(|e| {
                let url = match battlenet_code(&e.name) {
                    Some(code) => format!("battlenet://{code}"),
                    None => "battlenet://".to_string(),
                };
                let mut g = Game::new("battlenet", e.key.clone(), e.name.clone(), Launch::Url(url));
                g.install_path = Some(e.location.clone());
                g
            })
            .collect()
    }

    pub fn ea(entries: &[Entry]) -> Vec<Game> {
        entries
            .iter()
            .filter(|e| e.publisher.contains("Electronic Arts") && !e.name.starts_with("EA app") && !e.name.starts_with("Origin") && !e.location.is_empty())
            .filter_map(|e| {
                let exe = main_exe(Path::new(&e.location))?;
                let launch = Launch::Exe { path: exe.to_string_lossy().to_string(), args: vec![], cwd: exe.parent().map(|p| p.to_string_lossy().to_string()) };
                let mut g = Game::new("ea", e.key.clone(), e.name.clone(), launch);
                g.install_path = Some(e.location.clone());
                Some(g)
            })
            .collect()
    }

    pub fn xbox() -> Vec<Game> {
        let script = "Get-AppxPackage | Where-Object { $_.InstallLocation -and (Test-Path (Join-Path $_.InstallLocation 'MicrosoftGame.config')) } | Select-Object Name,PackageFamilyName,InstallLocation | ConvertTo-Json -Compress";
        let Ok(out) = std::process::Command::new("powershell")
            .args(["-NoProfile", "-NonInteractive", "-Command", script])
            .creation_flags(0x0800_0000) // CREATE_NO_WINDOW
            .output()
        else {
            return vec![];
        };
        let Ok(json) = serde_json::from_slice::<serde_json::Value>(&out.stdout) else { return vec![] };
        let items = match json {
            serde_json::Value::Array(a) => a,
            v @ serde_json::Value::Object(_) => vec![v],
            _ => vec![],
        };
        items
            .iter()
            .filter_map(|p| {
                let pfn = p["PackageFamilyName"].as_str()?.to_string();
                let loc = p["InstallLocation"].as_str()?.to_string();
                let text = std::fs::read_to_string(Path::new(&loc).join("MicrosoftGame.config")).ok()?;
                let (name, app_id) = parse_xbox_config(&text);
                let name = name.unwrap_or_else(|| p["Name"].as_str().unwrap_or(&pfn).to_string());
                let launch = Launch::Shell(format!("shell:AppsFolder\\{pfn}!{}", app_id.unwrap_or_else(|| "Game".into())));
                let mut g = Game::new("xbox", pfn, name, launch);
                g.install_path = Some(loc);
                Some(g)
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn battlenet_codes() {
        assert_eq!(battlenet_code("Overwatch"), Some("Pro"));
        assert_eq!(battlenet_code("Diablo II: Resurrected"), Some("OSI"));
        assert_eq!(battlenet_code("StarCraft II"), Some("S2"));
        assert_eq!(battlenet_code("Unknown"), None);
    }

    #[test]
    fn xbox_config() {
        let cfg = r#"<Game><Identity Name="X"/><ExecutableList><Executable Name="game.exe" Id="Game" /></ExecutableList><ShellVisuals DefaultDisplayName="Forza Horizon 5" /></Game>"#;
        assert_eq!(parse_xbox_config(cfg), (Some("Forza Horizon 5".into()), Some("Game".into())));
    }
}
