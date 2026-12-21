import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

type Store = "steam" | "epic";
type Game = { id: string; name: string; store: Store; launch_url: string; cover: string | null };
type Filter = "all" | "favorites" | Store;

const loadSet = (key: string) => {
  try { return new Set<string>(JSON.parse(localStorage.getItem(key) ?? "[]")); } catch { return new Set<string>(); }
};
const saveSet = (key: string, s: Set<string>) => {
  try { localStorage.setItem(key, JSON.stringify([...s])); } catch { /* ignore */ }
};
const key = (g: Game) => `${g.store}:${g.id}`;

export default function App() {
  const [games, setGames] = useState<Game[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [favs, setFavs] = useState(() => loadSet("favorites"));
  const [status, setStatus] = useState<string | null>(null);

  const refresh = async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await invoke<Game[]>("get_games");
      list.sort((a, b) => a.name.localeCompare(b.name));
      setGames(list);
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { refresh(); }, []);

  const toggleFav = (g: Game) => {
    const next = new Set(favs);
    next.has(key(g)) ? next.delete(key(g)) : next.add(key(g));
    setFavs(next);
    saveSet("favorites", next);
  };

  const play = async (g: Game) => {
    try {
      await invoke("launch_game", { url: g.launch_url });
      setStatus(`Launching ${g.name}…`);
    } catch (e) {
      setStatus(`Couldn't launch ${g.name}: ${e}`);
    }
    setTimeout(() => setStatus(null), 3000);
  };

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return games.filter((g) =>
      (filter === "all" || (filter === "favorites" ? favs.has(key(g)) : g.store === filter)) &&
      (!q || g.name.toLowerCase().includes(q))
    );
  }, [games, query, filter, favs]);

  const count = (f: Filter) =>
    f === "all" ? games.length : f === "favorites" ? games.filter((g) => favs.has(key(g))).length : games.filter((g) => g.store === f).length;

  return (
    <div className="app">
      <aside className="sidebar">
        <h1>Game Launcher</h1>
        {(["all", "favorites", "steam", "epic"] as Filter[]).map((f) => (
          <button key={f} className={filter === f ? "nav active" : "nav"} onClick={() => setFilter(f)}>
            <span>{f === "all" ? "All games" : f === "favorites" ? "Favorites" : f === "steam" ? "Steam" : "Epic Games"}</span>
            <span className="count">{count(f)}</span>
          </button>
        ))}
        <button className="refresh" onClick={refresh} disabled={loading}>
          {loading ? "Scanning…" : "Refresh library"}
        </button>
      </aside>

      <main className="main">
        <input className="search" placeholder="Search games…" value={query} onChange={(e) => setQuery(e.target.value)} />
        {error && <p className="msg error">{error}</p>}
        {!loading && !error && shown.length === 0 && (
          <p className="msg">{games.length === 0 ? "No installed Steam or Epic games found." : "No games match."}</p>
        )}
        <div className="grid">
          {shown.map((g) => (
            <div key={key(g)} className="card" onDoubleClick={() => play(g)}>
              <div className="cover">
                {g.cover ? (
                  <img src={g.cover} alt="" loading="lazy" onError={(e) => ((e.target as HTMLImageElement).style.display = "none")} />
                ) : null}
                <span className="initials">{g.name.slice(0, 2).toUpperCase()}</span>
                <span className={`badge ${g.store}`}>{g.store === "steam" ? "Steam" : "Epic"}</span>
                <button className={favs.has(key(g)) ? "fav on" : "fav"} onClick={() => toggleFav(g)} title="Favorite">★</button>
              </div>
              <div className="info">
                <span className="name" title={g.name}>{g.name}</span>
                <button className="play" onClick={() => play(g)}>Play</button>
              </div>
            </div>
          ))}
        </div>
      </main>
      {status && <div className="toast">{status}</div>}
    </div>
  );
}
