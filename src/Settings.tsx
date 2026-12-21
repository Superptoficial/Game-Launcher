import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { Update } from "./App";

type Settings = { sgdb_key: string; steam_api_key: string; minimize_to_tray: boolean; price_alerts: boolean; no_update_check: boolean };
const THEME_NAMES: Record<string, string> = { steam: "Steam", hydra: "Hydra", epic: "Epic Games", xbox: "Xbox", gog: "GOG Galaxy", playnite: "Playnite" };

export default function SettingsView({ theme, themes, setTheme, toast, onSaved, onUpdate, onInstall }: {
  theme: string; themes: string[]; setTheme: (t: string) => void; toast: (m: string) => void; onSaved: () => void;
  onUpdate: (u: Update | null) => void; onInstall: (u: Update) => void;
}) {
  const [version, setVersion] = useState("");
  const [checking, setChecking] = useState(false);
  const [found, setFound] = useState<Update | null | undefined>(undefined);
  useEffect(() => { invoke<string>("app_version").then(setVersion).catch(() => {}); }, []);
  const checkNow = async () => {
    setChecking(true);
    try { const u = await invoke<Update | null>("check_update"); setFound(u); onUpdate(u); }
    catch (e) { toast(`Couldn't check for updates: ${e}`); }
    finally { setChecking(false); }
  };
  const [s, setS] = useState<Settings | null>(null);
  const [autostart, setAutostart] = useState(false);
  const [steamId, setSteamId] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    invoke<{ settings: Settings; autostart: boolean; steam_id: string | null }>("get_settings").then((r) => {
      setS(r.settings); setAutostart(r.autostart); setSteamId(r.steam_id);
    });
  }, []);

  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => { setS((p) => p && { ...p, [k]: v }); setDirty(true); };
  const link = (url: string) => invoke("open_url", { url });

  const save = async () => {
    if (!s) return;
    try {
      await invoke("save_settings", { settings: s, autostart });
      setDirty(false);
      toast("Settings saved");
      onSaved();
    } catch (e) { toast(String(e)); }
  };

  if (!s) return <div className="page"><p className="msg">Loading…</p></div>;

  return (
    <div className="page settings">
      <div className="page-head"><h2>Settings</h2></div>

      <section className="set-group">
        <h3>Appearance</h3>
        <div className="theme-grid">
          {themes.map((t) => (
            <button key={t} className={t === theme ? "theme-tile active" : "theme-tile"} data-preview={t} onClick={() => setTheme(t)}>
              <span className="swatch" />{THEME_NAMES[t] ?? t}
            </button>
          ))}
        </div>
      </section>

      <section className="set-group">
        <h3>Windows</h3>
        <label className="check"><input type="checkbox" checked={autostart} onChange={(e) => { setAutostart(e.target.checked); setDirty(true); }} />
          <span><b>Start with Windows</b><small>Opens minimized in the tray when you sign in.</small></span></label>
        <label className="check"><input type="checkbox" checked={s.minimize_to_tray} onChange={(e) => set("minimize_to_tray", e.target.checked)} />
          <span><b>Close to tray</b><small>The ✕ button hides the window instead of quitting. Right-click the tray icon to launch favorites or quit.</small></span></label>
        <label className="check"><input type="checkbox" checked={s.price_alerts} onChange={(e) => set("price_alerts", e.target.checked)} />
          <span><b>Price alerts</b><small>Checks wishlist prices every 6 hours and notifies you when a game hits your target.</small></span></label>
      </section>

      <section className="set-group">
        <h3>Updates</h3>
        <div className="update-row">
          <span>Game Launcher {version}</span>
          <button className="btn" onClick={checkNow} disabled={checking}>{checking ? "Checking…" : "Check for updates"}</button>
          {found === null && <span className="muted">You're up to date.</span>}
          {found && <><span className="muted">Version {found.version} is available.</span><button className="btn primary" onClick={() => onInstall(found)}>Update now</button></>}
        </div>
        <label className="check"><input type="checkbox" checked={!s.no_update_check} onChange={(e) => set("no_update_check", !e.target.checked)} />
          <span><b>Check for updates on startup</b><small>Shows a notice when a new version is released on GitHub. Nothing installs without your click.</small></span></label>
      </section>

      <section className="set-group">
        <h3>SteamGridDB</h3>
        <p className="set-help">Adds cover art to Epic, GOG and other non-Steam games, and lets you choose custom covers, banners and logos. Get a free key from your <a onClick={() => link("https://www.steamgriddb.com/profile/preferences/api")}>SteamGridDB API page</a>.</p>
        <input className="field" type="password" placeholder="SteamGridDB API key" value={s.sgdb_key} onChange={(e) => set("sgdb_key", e.target.value)} />
      </section>

      <section className="set-group">
        <h3>Steam achievements</h3>
        <p className="set-help">Shows your achievement progress on game pages. Get a free Steam Web API key from <a onClick={() => link("https://steamcommunity.com/dev/apikey")}>steamcommunity.com/dev/apikey</a>. Your profile's game details must be public.</p>
        <input className="field" type="password" placeholder="Steam Web API key" value={s.steam_api_key} onChange={(e) => set("steam_api_key", e.target.value)} />
        <p className="set-help small">{steamId ? `Steam account found: ${steamId}` : "No Steam account found on this PC."}</p>
      </section>

      <div className="save-bar">
        <button className="btn primary" onClick={save} disabled={!dirty}>Save settings</button>
        {dirty && <span className="muted">Unsaved changes</span>}
      </div>
    </div>
  );
}
