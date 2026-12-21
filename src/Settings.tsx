import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { Update } from "./App";
import { Background, CustomTheme, DEFAULT_CUSTOM } from "./types";

type Settings = { sgdb_key: string; steam_api_key: string; minimize_to_tray: boolean; price_alerts: boolean; no_update_check: boolean };
const THEME_NAMES: Record<string, string> = { steam: "Steam", hydra: "Hydra", epic: "Epic Games", xbox: "Xbox", gog: "GOG Galaxy", playnite: "Playnite", custom: "Custom" };
const FONTS = ["Segoe UI", "Bahnschrift", "Consolas", "Georgia", "Trebuchet MS", "Verdana", "Arial Black"];

export default function SettingsView({ theme, themes, setTheme, toast, onSaved, onUpdate, onInstall, custom, setCustom, bg, setBg }: {
  theme: string; themes: string[]; setTheme: (t: string) => void; toast: (m: string) => void; onSaved: () => void;
  onUpdate: (u: Update | null) => void; onInstall: (u: Update) => void;
  custom: CustomTheme; setCustom: (c: CustomTheme) => void; bg: Background | null; setBg: (b: Background | null) => void;
}) {
  const pickBg = async () => {
    try {
      const path = await invoke<string | null>("set_background");
      if (path) setBg({ path, video: /\.(mp4|webm)$/i.test(path), dim: bg?.dim ?? 55, blur: bg?.blur ?? 0 });
    } catch (e) { toast(String(e)); }
  };
  const color = (k: keyof CustomTheme, label: string) => (
    <label className="color-field">
      <input type="color" value={custom[k] as string} onChange={(e) => setCustom({ ...custom, [k]: e.target.value })} />
      <span>{label}</span>
    </label>
  );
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
    const LOCAL_KEYS = ["favorites", "hidden", "collections", "notes", "theme", "sort", "cardSize", "artTried", "meta", "customTheme"];
  const exportBackup = async () => {
    const local: Record<string, unknown> = {};
    for (const k of LOCAL_KEYS) { const v = localStorage.getItem(k); if (v != null) { try { local[k] = JSON.parse(v); } catch { local[k] = v; } } }
    try { if (await invoke<boolean>("export_backup", { local })) toast("Backup saved"); }
    catch (e) { toast(`Backup failed: ${e}`); }
  };
  const importBackup = async () => {
    try {
      const local = await invoke<Record<string, unknown> | null>("import_backup");
      if (!local) return;
      for (const k of LOCAL_KEYS) if (k in local) localStorage.setItem(k, JSON.stringify(local[k]));
      toast("Backup restored — reloading…");
      window.setTimeout(() => window.location.reload(), 800);
    } catch (e) { toast(`Restore failed: ${e}`); }
  };

  if (!s) return;
    try {
      await invoke("save_settings", { settings: s, autostart });
      setDirty(false);
      toast("Settings saved");
      onSaved();
    } catch (e) { toast(String(e)); }
  };

  const LOCAL_KEYS = ["favorites", "hidden", "collections", "notes", "theme", "sort", "cardSize", "artTried", "meta", "customTheme"];
  const exportBackup = async () => {
    const local: Record<string, unknown> = {};
    for (const k of LOCAL_KEYS) { const v = localStorage.getItem(k); if (v != null) { try { local[k] = JSON.parse(v); } catch { local[k] = v; } } }
    try { if (await invoke<boolean>("export_backup", { local })) toast("Backup saved"); }
    catch (e) { toast(`Backup failed: ${e}`); }
  };
  const importBackup = async () => {
    try {
      const local = await invoke<Record<string, unknown> | null>("import_backup");
      if (!local) return;
      for (const k of LOCAL_KEYS) if (k in local) localStorage.setItem(k, JSON.stringify(local[k]));
      toast("Backup restored — reloading…");
      window.setTimeout(() => window.location.reload(), 800);
    } catch (e) { toast(`Restore failed: ${e}`); }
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

      {theme === "custom" && (
        <section className="set-group">
          <h3>Custom theme</h3>
          <div className="custom-grid">
            {color("bg", "Background")}
            {color("side", "Sidebar & panels")}
            {color("text", "Text")}
            {color("accent", "Accent")}
            {color("play", "Play button")}
          </div>
          <div className="custom-row">
            <label className="range-field">Corner roundness <input type="range" min={0} max={20} value={custom.radius} onChange={(e) => setCustom({ ...custom, radius: +e.target.value })} /><span>{custom.radius}px</span></label>
            <label className="range-field">Font
              <select className="field small" value={custom.font} onChange={(e) => setCustom({ ...custom, font: e.target.value })}>
                {FONTS.map((f) => <option key={f} value={f} style={{ fontFamily: f }}>{f}</option>)}
              </select>
            </label>
            <button className="btn" onClick={() => setCustom(DEFAULT_CUSTOM)}>Reset</button>
          </div>
        </section>
      )}

      <section className="set-group">
        <h3>Background</h3>
        <p className="set-help">Use your own picture or video behind the library. Videos play muted on a loop.</p>
        <div className="update-row">
          <button className="btn" onClick={pickBg}>{bg ? "Change background…" : "Choose image or video…"}</button>
          {bg && <button className="btn" onClick={() => { invoke("clear_background"); setBg(null); }}>Remove</button>}
        </div>
        {bg && (
          <div className="custom-row">
            <label className="range-field">Darken <input type="range" min={0} max={90} value={bg.dim} onChange={(e) => setBg({ ...bg, dim: +e.target.value })} /><span>{bg.dim}%</span></label>
            <label className="range-field">Blur <input type="range" min={0} max={30} value={bg.blur} onChange={(e) => setBg({ ...bg, blur: +e.target.value })} /><span>{bg.blur}px</span></label>
          </div>
        )}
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
        <h3>Backup</h3>
        <p className="set-help">Save your playtime, favorites, collections, hidden games, notes, custom games, artwork, folder shortcuts and wishlist to one file. Restore it after reinstalling Windows or on another PC. API keys aren't included.</p>
        <div className="update-row">
          <button className="btn" onClick={exportBackup}>Export backup…</button>
          <button className="btn" onClick={importBackup}>Restore from backup…</button>
        </div>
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
