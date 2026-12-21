import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import GameDetails from "./GameDetails";
import ArtPicker from "./ArtPicker";
import Storage from "./Storage";
import Wishlist from "./Wishlist";
import SettingsView from "./Settings";
import BigPicture from "./BigPicture";
import FreeGames from "./FreeGames";
import Stats from "./Stats";
import Friends from "./Friends";
import QuickSearch, { Command } from "./QuickSearch";
import { Ask, Confirm, ContextMenu, MenuItem } from "./ui";
import { convertFileSrc } from "@tauri-apps/api/core";
import News from "./News";
import { Background, Collection, CustomTheme, DEFAULT_CUSTOM, Game, Meta, SMART, STATUS_LABEL, STORE_NAMES, STORE_SHORT, Status, formatPlaytime, formatSize, loadJSON, saveJSON } from "./types";

export type Update = { version: string; current: string; notes: string; url: string; page: string };
type View = "library" | "details" | "storage" | "wishlist" | "settings" | "free" | "stats" | "friends" | "news";
type Sort = "name" | "size" | "playtime" | "recent";
type Dialog =
  | { kind: "newCollection"; addKey?: string }
  | { kind: "renameCollection"; id: string }
  | { kind: "renameGame"; game: Game }
  | { kind: "removeGame"; game: Game }
  | { kind: "deleteCollection"; id: string };

const FILTER_LABEL: Record<string, string> = { all: "All games", favorites: "Favorites", recent: "Recently played", hidden: "Hidden" };
const THEMES = ["steam", "hydra", "epic", "xbox", "gog", "playnite", "custom"];
const arr = (v: unknown): string[] => Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];

export default function App() {
  const [games, setGames] = useState<Game[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState<Sort>(() => loadJSON("sort", "name"));
  const [size, setSize] = useState<number>(() => loadJSON("cardSize", 160));
  // Earlier versions saved favorites as "steam:123" keys too, so they carry over.
  const [favs, setFavs] = useState<string[]>(() => arr(loadJSON("favorites", [])));
  const [hidden, setHidden] = useState<string[]>(() => arr(loadJSON("hidden", [])));
  const [collections, setCollections] = useState<Collection[]>(() => loadJSON("collections", []));
  const [theme, setTheme] = useState<string>(() => {
    const raw = localStorage.getItem("theme") ?? "";
    const t = raw.replace(/"/g, "");
    return THEMES.includes(t) ? t : "steam";
  });
  const [meta, setMeta] = useState<Record<string, Meta>>(() => loadJSON("meta", {}));
  const [custom, setCustom] = useState<CustomTheme>(() => ({ ...DEFAULT_CUSTOM, ...loadJSON("customTheme", {}) }));
  const [bg, setBg] = useState<Background | null>(() => loadJSON("background", null));
  const [view, setView] = useState<View>("library");
  const [selected, setSelected] = useState<string | null>(null);
  const [running, setRunning] = useState<string[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; game: Game } | null>(null);
  const [colMenu, setColMenu] = useState<{ x: number; y: number; id: string } | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [artFor, setArtFor] = useState<Game | null>(null);
  const [bigPicture, setBigPicture] = useState(false);
  const [update, setUpdate] = useState<Update | null>(null);
  const [installing, setInstalling] = useState(false);
  const [quick, setQuick] = useState(false);

  // Ctrl+K opens quick search from anywhere.
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setQuick((v) => !v); }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);
  const toastTimer = useRef<number>();
  const mainRef = useRef<HTMLElement>(null);
  useEffect(() => { mainRef.current?.scrollTo(0, 0); }, [view, selected, filter]);

  const toast = useCallback((msg: string) => {
    setStatus(msg);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setStatus(null), 3500);
  }, []);

  useEffect(() => { document.documentElement.dataset.theme = theme; saveJSON("theme", theme); }, [theme]);
  useEffect(() => saveJSON("favorites", favs), [favs]);
  useEffect(() => saveJSON("meta", meta), [meta]);
  useEffect(() => saveJSON("background", bg), [bg]);
  useEffect(() => {
    saveJSON("customTheme", custom);
    const r = document.documentElement.style;
    const vars: Record<string, string> = { "--c-bg": custom.bg, "--c-side": custom.side, "--c-accent": custom.accent, "--c-play": custom.play, "--c-text": custom.text, "--c-radius": `${custom.radius}px`, "--c-font": `"${custom.font}", "Segoe UI", sans-serif` };
    for (const [k, v] of Object.entries(vars)) theme === "custom" ? r.setProperty(k, v) : r.removeProperty(k);
  }, [custom, theme]);
  const setGameMeta = (key: string, m: Partial<Meta>) => setMeta((all) => ({ ...all, [key]: { ...all[key], ...m } }));
  const allTags = useMemo(() => [...new Set(Object.values(meta).flatMap((m) => m.tags ?? []))].sort(), [meta]);
  useEffect(() => saveJSON("hidden", hidden), [hidden]);
  useEffect(() => saveJSON("collections", collections), [collections]);
  useEffect(() => saveJSON("sort", sort), [sort]);
  useEffect(() => { if (games.length) invoke("set_tray_favorites", { keys: favs }).catch(() => {}); }, [favs, games.length]);

  const refresh = useCallback(async () => {
    setLoading(true); setError(null);
    try { setGames(await invoke<Game[]>("get_games")); }
    catch (e) { setError(String(e)); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);

  // Check GitHub for a newer version a few seconds after start.
  useEffect(() => {
    const t = window.setTimeout(async () => {
      try {
        const r = await invoke<{ settings: { no_update_check: boolean } }>("get_settings");
        if (!r.settings.no_update_check) setUpdate(await invoke<Update | null>("check_update"));
      } catch { /* offline */ }
    }, 4000);
    return () => window.clearTimeout(t);
  }, []);
  const installUpdate = async (u: Update) => {
    setInstalling(true);
    toast(`Downloading version ${u.version}…`);
    try { await invoke("install_update", { url: u.url }); }
    catch (e) { setInstalling(false); toast(`Update failed: ${e}`); }
  };

  // Fill in missing artwork from SteamGridDB (once per game) when a key is set.
  const artRun = useRef(0);
  const fillArt = useCallback(async (list: Game[]) => {
    const run = ++artRun.current;
    const tried: string[] = loadJSON("artTried", []);
    for (const g of list.filter((x) => !x.cover && !tried.includes(x.key))) {
      if (run !== artRun.current) return;
      try {
        const art = await invoke<{ cover: string | null; hero: string | null; logo: string | null }>("auto_art", { key: g.key });
        setGames((l) => l.map((x) => x.key === g.key ? { ...x, cover: art.cover ?? x.cover, hero: art.hero ?? x.hero, logo: art.logo ?? x.logo } : x));
      } catch (e) {
        if (String(e) === "no_key") return;
      }
      tried.push(g.key);
      saveJSON("artTried", tried);
    }
  }, []);
  useEffect(() => { if (!loading && games.length) fillArt(games); }, [loading]); // eslint-disable-line react-hooks/exhaustive-deps

  // Running games; when one closes, reload to pick up the new playtime.
  const prevRunning = useRef<string[]>([]);
  useEffect(() => {
    const t = window.setInterval(async () => {
      try {
        const r = await invoke<string[]>("get_running");
        if (prevRunning.current.some((k) => !r.includes(k))) refresh();
        prevRunning.current = r;
        setRunning(r);
      } catch { /* ignore */ }
    }, 5000);
    return () => window.clearInterval(t);
  }, [refresh]);

  const isFav = (g: Game) => favs.includes(g.key);
  const toggleFav = (g: Game) => setFavs((f) => f.includes(g.key) ? f.filter((k) => k !== g.key) : [...f, g.key]);
  const toggleHidden = (g: Game) => setHidden((h) => h.includes(g.key) ? h.filter((k) => k !== g.key) : [...h, g.key]);
  const toggleInCollection = (id: string, key: string) =>
    setCollections((cs) => cs.map((c) => c.id !== id ? c : { ...c, keys: c.keys.includes(key) ? c.keys.filter((k) => k !== key) : [...c.keys, key] }));

  const play = async (g: Game) => {
    try {
      await invoke("launch_game", { key: g.key });
      toast(`Launching ${g.name}…`);
      setGames((list) => list.map((x) => x.key === g.key ? { ...x, last_played: Date.now() / 1000 } : x));
    } catch (e) { toast(`Couldn't launch ${g.name}: ${e}`); }
  };

  const open = (g: Game) => { setSelected(g.key); setView("details"); };
  const selectedGame = games.find((g) => g.key === selected) ?? null;

  const addGame = async () => {
    try {
      const g = await invoke<Game | null>("add_custom_game");
      if (g) { setGames((l) => [...l, g]); toast(`Added ${g.name}`); fillArt([g]); }
    } catch (e) { toast(String(e)); }
  };

  const random = () => {
    const pool = games.filter((g) => !hidden.includes(g.key));
    if (!pool.length) return;
    const g = pool[Math.floor(Math.random() * pool.length)];
    open(g);
    toast(`🎲 How about ${g.name}?`);
  };

  const visible = useMemo(() => games.filter((g) => !hidden.includes(g.key)), [games, hidden]);
  const inFilter = useCallback((g: Game, f: string) => {
    if (f === "hidden") return hidden.includes(g.key);
    if (hidden.includes(g.key)) return false;
    if (f === "all") return true;
    if (f === "favorites") return favs.includes(g.key);
    if (f === "recent") return !!g.last_played;
    if (f.startsWith("store:")) return g.store === f.slice(6);
    if (f.startsWith("col:")) return !!collections.find((c) => c.id === f.slice(4))?.keys.includes(g.key);
    if (f.startsWith("smart:")) return !!SMART.find((x) => x.id === f.slice(6))?.test(g, meta[g.key]);
    if (f.startsWith("status:")) { const st = meta[g.key]?.status; return f === "status:finished" ? st === "finished" || st === "completed" : st === f.slice(7); }
    if (f.startsWith("tag:")) return !!meta[g.key]?.tags?.includes(f.slice(4));
    return true;
  }, [hidden, favs, collections, meta]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = games.filter((g) => inFilter(g, filter) && (!q || g.name.toLowerCase().includes(q)));
    const s = filter === "recent" ? "recent" : sort;
    return list.sort((a, b) =>
      s === "size" ? (b.size_bytes ?? 0) - (a.size_bytes ?? 0)
      : s === "playtime" ? b.playtime_secs - a.playtime_secs
      : s === "recent" ? (b.last_played ?? 0) - (a.last_played ?? 0)
      : a.name.localeCompare(b.name));
  }, [games, query, filter, sort, inFilter]);

  const recent = useMemo(() => visible.filter((g) => g.last_played).sort((a, b) => (b.last_played ?? 0) - (a.last_played ?? 0)).slice(0, 5), [visible]);
  const stores = useMemo(() => Object.keys(STORE_NAMES).filter((s) => games.some((g) => g.store === s)), [games]);
  const count = (f: string) => games.filter((g) => inFilter(g, f)).length;
  const totalSize = visible.reduce((s, g) => s + (g.size_bytes ?? 0), 0);

  const go = (f: string) => { setFilter(f); setView("library"); };
  const filterLabel = filter.startsWith("store:") ? STORE_NAMES[filter.slice(6)]
    : filter.startsWith("col:") ? collections.find((c) => c.id === filter.slice(4))?.name ?? "Collection"
    : filter.startsWith("smart:") ? SMART.find((x) => x.id === filter.slice(6))?.label
    : filter.startsWith("status:") ? (filter === "status:finished" ? "Finished" : STATUS_LABEL[filter.slice(7) as Status])
    : filter.startsWith("tag:") ? `#${filter.slice(4)}`
    : FILTER_LABEL[filter];

  const menuItems = (g: Game): MenuItem[] => [
    { label: running.includes(g.key) ? "Running" : "Play", onClick: () => play(g) },
    { label: "Game details", onClick: () => open(g) },
    "sep",
    { label: "Favorite", checked: isFav(g), onClick: () => toggleFav(g) },
    { label: "Add to collection", sub: [
      ...collections.map((c) => ({ label: c.name, checked: c.keys.includes(g.key), onClick: () => toggleInCollection(c.id, g.key) })),
      ...(collections.length ? ["sep" as const] : []),
      { label: "New collection…", onClick: () => setDialog({ kind: "newCollection", addKey: g.key }) },
    ] },
    { label: "Set status", sub: [
      ...(Object.keys(STATUS_LABEL) as Status[]).map((st) => ({ label: STATUS_LABEL[st], checked: meta[g.key]?.status === st, onClick: () => setGameMeta(g.key, { status: meta[g.key]?.status === st ? undefined : st }) })),
    ] },
    { label: hidden.includes(g.key) ? "Unhide" : "Hide from library", onClick: () => toggleHidden(g) },
    "sep",
    { label: "Change artwork…", onClick: () => setArtFor(g) },
    ...(g.install_path ? [{ label: "Open install folder", onClick: () => { invoke("open_folder", { path: g.install_path }).catch((e) => toast(String(e))); } }] : []),
    ...(g.custom ? ["sep" as const, { label: "Rename…", onClick: () => setDialog({ kind: "renameGame", game: g }) }, { label: "Remove from library", danger: true, onClick: () => setDialog({ kind: "removeGame", game: g }) }] : []),
  ];

  const card = (g: Game) => (
    <div key={g.key} className="card" onClick={() => open(g)} onDoubleClick={() => play(g)}
      onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, game: g }); }}>
      <div className="cover">
        {g.cover && <img src={g.cover} alt="" loading="lazy" onError={(e) => ((e.target as HTMLImageElement).style.display = "none")} />}
        <span className="initials">{g.name}</span>
        <span className={`badge ${g.store}`}>{STORE_SHORT[g.store] ?? g.store}</span>
        {running.includes(g.key) ? <span className="running-badge">● Running</span>
          : meta[g.key]?.status && <span className={`status-chip ${meta[g.key]!.status}`}>{STATUS_LABEL[meta[g.key]!.status!]}</span>}
        <button className={isFav(g) ? "fav on" : "fav"} onClick={(e) => { e.stopPropagation(); toggleFav(g); }} title="Favorite">★</button>
        <button className="quick-play" onClick={(e) => { e.stopPropagation(); play(g); }} title="Play">▶ Play</button>
      </div>
      <div className="info">
        <span className="name" title={g.name}>{g.name}</span>
        <span className="sub">{g.playtime_secs ? formatPlaytime(g.playtime_secs) : STORE_NAMES[g.store]}{meta[g.key]?.rating ? ` · ${"★".repeat(meta[g.key]!.rating!)}` : ""}</span>
      </div>
    </div>
  );

  const commands: Command[] = [
    { id: "lib", label: "Library", icon: "▦", run: () => go("all") },
    { id: "fav", label: "Favorites", icon: "★", run: () => go("favorites") },
    { id: "recent", label: "Recently played", icon: "🕘", run: () => go("recent") },
    ...collections.map((c) => ({ id: `col${c.id}`, label: c.name, hint: "Collection", icon: "▢", run: () => go(`col:${c.id}`) })),
    { id: "free", label: "Free games", icon: "🎁", run: () => setView("free") },
    { id: "stats", label: "Stats", icon: "📊", run: () => setView("stats") },
    { id: "friends", label: "Friends", icon: "👥", run: () => setView("friends") },
    { id: "news", label: "News & status", icon: "📰", run: () => setView("news") },
    { id: "storage", label: "Storage", icon: "▤", run: () => setView("storage") },
    ...SMART.map((x) => ({ id: `smart${x.id}`, label: x.label, hint: "Smart collection", icon: "✦", run: () => go(`smart:${x.id}`) })),
    { id: "wish", label: "Wishlist & prices", icon: "♥", run: () => setView("wishlist") },
    { id: "settings", label: "Settings", icon: "⚙", run: () => setView("settings") },
    { id: "random", label: "Pick a random game", icon: "🎲", run: random },
    { id: "big", label: "Big screen mode", icon: "🎮", run: () => setBigPicture(true) },
    { id: "add", label: "Add a game (.exe)", icon: "＋", run: addGame },
    { id: "rescan", label: "Rescan library", icon: "⟳", run: refresh },
  ];

  const navBtn = (f: string, label: string, n: number, dot?: string) => (
    <button key={f} className={filter === f && view === "library" ? "nav active" : "nav"} onClick={() => go(f)}>
      <span className={`dot ${dot ?? f}`} />
      <span className="nav-label">{label}</span>
      <span className="count">{n}</span>
    </button>
  );
  const toolBtn = (v: View, label: string, icon: string) => (
    <button key={v} className={view === v ? "nav active" : "nav"} onClick={() => setView(v)}>
      <span className="nav-icon">{icon}</span>
      <span className="nav-label">{label}</span>
    </button>
  );

  return (
    <div className={bg ? "app has-bg" : "app"}>
      {bg && (
        <div className="app-bg" style={{ filter: bg.blur ? `blur(${bg.blur}px)` : undefined }}>
          {bg.video
            ? <video src={convertFileSrc(bg.path)} autoPlay muted loop playsInline />
            : <img src={convertFileSrc(bg.path)} alt="" />}
          <div className="app-bg-dim" style={{ background: `rgba(0,0,0,${bg.dim / 100})` }} />
        </div>
      )}
      <aside className="sidebar">
        <div className="brand"><span className="brand-mark">▶</span>Game Launcher</div>
        <input className="search" placeholder="Search          Ctrl+K" value={query} onChange={(e) => { setQuery(e.target.value); setView("library"); }} />
        <div className="side-scroll">
          <div className="nav-group">Library</div>
          {["all", "favorites", "recent"].map((f) => navBtn(f, FILTER_LABEL[f], count(f)))}
          {stores.length > 1 && <>
            <div className="nav-group">Stores</div>
            {stores.map((s) => navBtn(`store:${s}`, STORE_NAMES[s], count(`store:${s}`), s))}
          </>}
          <div className="nav-group with-action">Collections
            <button className="mini" title="New collection" onClick={() => setDialog({ kind: "newCollection" })}>＋</button>
          </div>
          {collections.length === 0 && <div className="nav-empty">Right-click a game to add it to a collection</div>}
          {collections.map((c) => (
            <div key={c.id} onContextMenu={(e) => { e.preventDefault(); setColMenu({ x: e.clientX, y: e.clientY, id: c.id }); }}>
              {navBtn(`col:${c.id}`, c.name, c.keys.filter((k) => games.some((g) => g.key === k) && !hidden.includes(k)).length, "collection")}
            </div>
          ))}
          <div className="nav-group">Progress</div>
          {(["playing", "backlog", "finished", "dropped"] as Status[]).map((st) => navBtn(`status:${st}`, st === "finished" ? "Finished" : STATUS_LABEL[st], count(`status:${st}`), `st-${st}`))}
          <div className="nav-group">Smart collections</div>
          {SMART.map((x) => navBtn(`smart:${x.id}`, x.label, count(`smart:${x.id}`), "smart"))}
          {allTags.length > 0 && <>
            <div className="nav-group">Tags</div>
            {allTags.map((t) => navBtn(`tag:${t}`, `#${t}`, count(`tag:${t}`), "tag"))}
          </>}
          {hidden.length > 0 && navBtn("hidden", "Hidden", count("hidden"), "hidden")}
          <div className="nav-group">Tools</div>
          {toolBtn("free", "Free games", "🎁")}
          {toolBtn("stats", "Stats", "📊")}
          {toolBtn("friends", "Friends", "👥")}
          {toolBtn("news", "News & status", "📰")}
          {toolBtn("storage", "Storage", "▤")}
          {toolBtn("wishlist", "Wishlist & prices", "♥")}
          {toolBtn("settings", "Settings", "⚙")}
        </div>
        {update && (
          <div className="update-box">
            <b>Update available</b>
            <span>Version {update.version} is out (you have {update.current}).</span>
            <div className="update-actions">
              <button className="btn primary" disabled={installing} onClick={() => installUpdate(update)}>{installing ? "Installing…" : "Update now"}</button>
              <button className="btn" onClick={() => invoke("open_url", { url: update.page })}>What's new</button>
              <button className="x" title="Later" onClick={() => setUpdate(null)}>✕</button>
            </div>
          </div>
        )}
        <div className="sidebar-foot">
          <span title={`${visible.length} games · ${formatSize(totalSize)}`}>{visible.length} games · {formatSize(totalSize)}</span>
          <button className="refresh" onClick={addGame} title="Add a game (.exe)">＋</button>
          <button className="refresh" onClick={random} title="Pick a random game">🎲</button>
          <button className="refresh" onClick={() => setBigPicture(true)} title="Big screen mode (controller)">🎮</button>
          <button className="refresh" onClick={refresh} disabled={loading} title="Rescan library">{loading ? "…" : "⟳"}</button>
        </div>
      </aside>

      <main className="main" ref={mainRef}>
        {view === "details" && selectedGame ? (
          <GameDetails game={selectedGame} running={running.includes(selectedGame.key)} onBack={() => setView("library")} onPlay={() => play(selectedGame)}
            fav={isFav(selectedGame)} onFav={() => toggleFav(selectedGame)} onArt={() => setArtFor(selectedGame)}
            onMenu={(x, y) => setMenu({ x, y, game: selectedGame })} toast={toast}
            meta={meta[selectedGame.key] ?? {}} setMeta={(m) => setGameMeta(selectedGame.key, m)} allTags={allTags} />
        ) : view === "storage" ? (
          <Storage games={visible} toast={toast} onOpen={open} />
        ) : view === "free" ? (
          <FreeGames toast={toast} />
        ) : view === "stats" ? (
          <Stats games={visible} onOpen={open} />
        ) : view === "friends" ? (
          <Friends toast={toast} goSettings={() => setView("settings")} />
        ) : view === "news" ? (
          <News games={visible} toast={toast} onOpen={open} />
        ) : view === "wishlist" ? (
          <Wishlist toast={toast} />
        ) : view === "settings" ? (
          <SettingsView theme={theme} themes={THEMES} setTheme={setTheme} toast={toast}
            onSaved={() => { saveJSON("artTried", []); fillArt(games); }}
            onUpdate={(u) => setUpdate(u)} onInstall={installUpdate}
            custom={custom} setCustom={setCustom} bg={bg} setBg={setBg} />
        ) : (
          <div className="library">
            {filter === "all" && !query && recent.length > 0 && (
              <div className="continue">
                <h2 className="row-title">Continue playing</h2>
                <div className="continue-row">
                  {recent.map((g) => (
                    <div key={g.key} className="wide-card" onClick={() => open(g)} onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, game: g }); }}>
                      {(g.hero || g.cover) && <img src={g.hero ?? g.cover!} alt="" onError={(e) => ((e.target as HTMLImageElement).style.display = "none")} />}
                      <div className="wide-shade" />
                      <div className="wide-info">
                        <b>{g.name}</b>
                        <span>{running.includes(g.key) ? "● Running now" : `${formatPlaytime(g.playtime_secs)}${g.playtime_secs ? " played" : ""}`}</span>
                      </div>
                      <button className="quick-play" onClick={(e) => { e.stopPropagation(); play(g); }}>▶ Play</button>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div className="toolbar">
              <h2>{filterLabel} <span>({shown.length})</span></h2>
              <div className="spacer" />
              {filter !== "recent" && (
                <label className="tool">Sort by
                  <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                    <option value="name">Alphabetical</option>
                    <option value="recent">Last played</option>
                    <option value="playtime">Hours played</option>
                    <option value="size">Size on disk</option>
                  </select>
                </label>
              )}
              <input className="zoom" type="range" min={120} max={240} value={size} title="Card size"
                onChange={(e) => { setSize(+e.target.value); saveJSON("cardSize", +e.target.value); }} />
            </div>
            {error && <p className="msg error">{error}</p>}
            {loading && games.length === 0 && <p className="msg">Scanning your library…</p>}
            {!loading && !error && shown.length === 0 && (
              <p className="msg">{games.length === 0 ? "No installed games found. Use ＋ at the bottom left to add one." : filter.startsWith("col:") ? "This collection is empty. Right-click a game → Add to collection." : "No games here."}</p>
            )}
            <div className="grid" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${size}px, 1fr))` }}>
              {shown.map(card)}
            </div>
          </div>
        )}
      </main>

      {quick && <QuickSearch games={visible} onOpen={open} onPlay={play} onClose={() => setQuick(false)} commands={commands} />}
      {bigPicture && <BigPicture games={visible} recent={recent} favorites={visible.filter(isFav)} running={running} onPlay={play} onExit={() => setBigPicture(false)} />}
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menuItems(menu.game)} onClose={() => setMenu(null)} />}
      {colMenu && <ContextMenu x={colMenu.x} y={colMenu.y} onClose={() => setColMenu(null)} items={[
        { label: "Rename…", onClick: () => setDialog({ kind: "renameCollection", id: colMenu.id }) },
        { label: "Delete collection", danger: true, onClick: () => setDialog({ kind: "deleteCollection", id: colMenu.id }) },
      ]} />}
      {artFor && <ArtPicker game={artFor} onClose={() => setArtFor(null)} toast={toast}
        onChange={(art) => setGames((l) => l.map((x) => x.key === artFor.key ? { ...x, ...art } : x))} />}
      {dialog?.kind === "newCollection" && <Ask title="New collection" placeholder="e.g. Co-op with friends" onClose={() => setDialog(null)}
        onOk={(name) => setCollections((c) => [...c, { id: String(Date.now()), name, keys: dialog.addKey ? [dialog.addKey] : [] }])} />}
      {dialog?.kind === "renameCollection" && <Ask title="Rename collection" initial={collections.find((c) => c.id === dialog.id)?.name} onClose={() => setDialog(null)}
        onOk={(name) => setCollections((cs) => cs.map((c) => c.id === dialog.id ? { ...c, name } : c))} />}
      {dialog?.kind === "deleteCollection" && <Confirm title="Delete collection" ok="Delete" onClose={() => setDialog(null)}
        text={`Delete “${collections.find((c) => c.id === dialog.id)?.name}”? The games stay in your library.`}
        onOk={() => { setCollections((cs) => cs.filter((c) => c.id !== dialog.id)); if (filter === `col:${dialog.id}`) setFilter("all"); }} />}
      {dialog?.kind === "renameGame" && <Ask title="Rename game" initial={dialog.game.name} onClose={() => setDialog(null)}
        onOk={(name) => { invoke("rename_custom_game", { key: dialog.game.key, name }).then(() => setGames((l) => l.map((x) => x.key === dialog.game.key ? { ...x, name } : x))).catch((e) => toast(String(e))); }} />}
      {dialog?.kind === "removeGame" && <Confirm title="Remove game" ok="Remove" onClose={() => setDialog(null)}
        text={`Remove “${dialog.game.name}” from the launcher? Its files stay on your PC.`}
        onOk={() => { invoke("remove_custom_game", { key: dialog.game.key }).then(() => { setGames((l) => l.filter((x) => x.key !== dialog.game.key)); setView("library"); }); }} />}
      {status && <div className="toast">{status}</div>}
    </div>
  );
}
