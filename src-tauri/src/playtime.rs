//! Works out which games are running by matching process paths to install folders.
use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};

/// Lowercased, backslash-normalized path prefix used to match running processes to a game.
pub fn track_prefix(path: &str, is_exe: bool) -> String {
    let mut p = path.replace('/', "\\").to_lowercase();
    if !is_exe && !p.ends_with('\\') {
        p.push('\\');
    }
    p
}

pub fn refresh(sys: &mut System) {
    sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::new().with_exe(UpdateKind::OnlyIfNotSet));
}

/// Keys of games whose folder (or exe) matches a running process.
pub fn running(sys: &System, games: &[(String, String)]) -> Vec<String> {
    let exes: Vec<String> = sys.processes().values().filter_map(|p| p.exe()).map(|e| e.to_string_lossy().replace('/', "\\").to_lowercase()).collect();
    games
        .iter()
        .filter(|(_, prefix)| prefix.len() > 4 && exes.iter().any(|e| e.starts_with(prefix.as_str())))
        .map(|(k, _)| k.clone())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prefixes() {
        assert_eq!(track_prefix("C:/Games/Foo", false), "c:\\games\\foo\\");
        assert_eq!(track_prefix("C:\\Games\\Foo\\foo.exe", true), "c:\\games\\foo\\foo.exe");
    }
}
