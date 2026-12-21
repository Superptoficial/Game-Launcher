import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import GameDetails, { formatSize } from "./GameDetails";

type Store = "steam" | "epic";
export type Game = {
  id: string; name: string; store: Store; launch_url: string; cover: string | null;
  install_path: string | null; size_bytes: number | null; version: string | null;
};
type Filter = "all" | "favorites" | Store;
type Sort = "name" | "size";

const loadSet = (k: string) => {
  try { return new Set<string>(JSON.parse(localStorage.getItem(k) ?? "[]")); } catch { return new Set<string>(); }
};
const save = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } };
const key = (g: Game) => `${g.store}:${g.id}`;
const LABELS: Record<Filter, string> = { all: "All games", favorites: "Favorites", steam: "Steam", epic: "Epic Games" };

export default function App() {
  const [games, setGames] = useState<Game[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("name");
  const [size, setSize] = useState(() => Number(localStorage.getItem("cardSize")) || 160);
  const [favs, setFavs] = useState(() => loadSet("favorites"));
  const [theme, setTheme] = useState(() => ["steam", "hydra", "epic", "xbox", "gog", "playnite"].includes(localStorage.getItem("theme") ?? "") ? localStorage.getItem("theme")! : "steam");
  useEffect(() => { document.documentElement.dataset.theme = theme; try { localStorage.setItem("theme", theme); } catch { /* ignore */ }; }, [theme]);
  const [selected, setSelected] = useState<Game | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const refresh = async () => {
    setLoading(true); setError(null);
    try { setGames(await invoke<Game[]>("get_games")); }
    catch (e) { setError(String(e)); }
    finally { setLoading(false); }
  };
  useEffect(() => { refresh(); }, []);

  const toggleFav = (g: Game) => {
    const next = new Set(favs);
    next.has(key(g)) ? next.delete(key(g)) : next.add(key(g));
    setFavs(next); save("favorites", [...next]);
  };

  const play = async (g: Game) => {
    try { await invoke("launch_game", { url: g.launch_url }); setStatus(`Launching ${g.name}…`); }
    catch (e) { setStatus(`Couldn't launch ${g.name}: ${e}`); }
    setTimeout(() => setStatus(null), 3000);
  };

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return games
      .filter((g) => (filter === "all" || (filter === "favorites" ? favs.has(key(g)) : g.store === filter)) && (!q || g.name.toLowerCase().includes(q)))
      .sort((a, b) => sort === "size" ? (b.size_bytes ?? 0) - (a.size_bytes ?? 0) : a.name.localeCompare(b.name));
  }, [games, query, filter, favs, sort]);

  const count = (f: Filter) =>
    f === "all" ? games.length : f === "favorites" ? games.filter((g) => favs.has(key(g))).length : games.filter((g) => g.store === f).length;
  const totalSize = games.reduce((s, g) => s + (g.size_bytes ?? 0), 0);

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand"><span className="brand-mark">▶</span>Game Launcher</div>
        <input className="search" placeholder="Search" value={query} onChange={(e) => { setQuery(e.target.value); setSelected(null); }} />
        <div className="nav-group">Library</div>
        {(["all", "favorites", "steam", "epic"] as Filter[]).map((f) => (
          <button key={f} className={filter === f && !selected ? "nav active" : "nav"} onClick={() => { setFilter(f); setSelected(null); }}>
            <span className={`dot ${f}`} />
            <span className="nav-label">{LABELS[f]}</span>
            <span className="count">{count(f)}</span>
          </button>
        ))}
        <div className="sidebar-foot">
          <span>{games.length} games · {formatSize(totalSize)}</span>
          <select className="theme-picker" value={theme} onChange={(e) => setTheme(e.target.value)} title="Theme">
            <option value="steam">Steam</option>
            <option value="hydra">Hydra</option>
            <option value="epic">Epic Games</option>
            <option value="xbox">Xbox</option>
            <option value="gog">GOG Galaxy</option>
            <option value="playnite">Playnite</option>
          </select>
          <button className="refresh" onClick={refresh} disabled={loading} title="Rescan library">{loading ? "…" : "⟳"}</button>
        </div>
      </aside>

      <main className="main">
        {selected ? (
          <GameDetails game={selected} onBack={() => setSelected(null)} onPlay={() => play(selected)}
            fav={favs.has(key(selected))} onFav={() => toggleFav(selected)} />
        ) : (
          <div className="library">
            <div className="toolbar">
              <h2>{LABELS[filter]} <span>({shown.length})</span></h2>
              <div className="spacer" />
              <label className="tool">Sort by
                <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                  <option value="name">Alphabetical</option>
                  <option value="size">Size on disk</option>
                </select>
              </label>
              <input className="zoom" type="range" min={120} max={240} value={size} title="Card size"
                onChange={(e) => { setSize(+e.target.value); save("cardSize", +e.target.value); }} />
            </div>
            {error && <p className="msg error">{error}</p>}
            {loading && games.length === 0 && <p className="msg">Scanning your library…</p>}
            {!loading && !error && shown.length === 0 && (
              <p className="msg">{games.length === 0 ? "No installed Steam or Epic games found." : "No games match."}</p>
            )}
            <div className="grid" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${size}px, 1fr))` }}>
              {shown.map((g) => (
                <div key={key(g)} className="card" onClick={() => setSelected(g)} onDoubleClick={() => play(g)}>
                  <div className="cover">
                    {g.cover && <img src={g.cover} alt="" loading="lazy" onError={(e) => ((e.target as HTMLImageElement).style.display = "none")} />}
                    <span className="initials">{g.name}</span>
                    <span className={`badge ${g.store}`}>{g.store === "steam" ? "Steam" : "Epic"}</span>
                    <button className={favs.has(key(g)) ? "fav on" : "fav"} onClick={(e) => { e.stopPropagation(); toggleFav(g); }} title="Favorite">★</button>
                    <button className="quick-play" onClick={(e) => { e.stopPropagation(); play(g); }} title="Play">▶ Play</button>
                  </div>
                  <div className="info"><span className="name" title={g.name}>{g.name}</span></div>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>
      {status && <div className="toast">{status}</div>}
    </div>
  );
}
