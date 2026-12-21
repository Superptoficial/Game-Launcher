import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { Game } from "./App";

type SteamData = {
  short_description?: string;
  about_the_game?: string;
  developers?: string[];
  publishers?: string[];
  release_date?: { date?: string };
  genres?: { description: string }[];
  categories?: { description: string }[];
  metacritic?: { score: number };
  screenshots?: { id: number; path_thumbnail: string; path_full: string }[];
  header_image?: string;
  pc_requirements?: { minimum?: string; recommended?: string } | [];
  website?: string | null;
};

const cache = new Map<string, SteamData>();

// Steam returns HTML; we only show its plain text.
const text = (html?: string) => {
  if (!html) return "";
  const doc = new DOMParser().parseFromString(html.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|li|h\d)>/gi, "\n"), "text/html");
  return (doc.body.textContent ?? "").replace(/\n{3,}/g, "\n\n").trim();
};

export const formatSize = (b?: number | null) => {
  if (!b) return "—";
  const gb = b / 1024 ** 3;
  return gb >= 1 ? `${gb.toFixed(1)} GB` : `${(b / 1024 ** 2).toFixed(0)} MB`;
};

const hero = (g: Game) => (g.store === "steam" ? `https://cdn.cloudflare.steamstatic.com/steam/apps/${g.id}/library_hero.jpg` : null);
const logo = (g: Game) => (g.store === "steam" ? `https://cdn.cloudflare.steamstatic.com/steam/apps/${g.id}/logo.png` : null);

export default function GameDetails({ game, onBack, onPlay, fav, onFav }: {
  game: Game; onBack: () => void; onPlay: () => void; fav: boolean; onFav: () => void;
}) {
  const [data, setData] = useState<SteamData | null>(cache.get(game.id) ?? null);
  const [err, setErr] = useState<string | null>(null);
  const [shot, setShot] = useState<string | null>(null);
  const [logoOk, setLogoOk] = useState(true);
  const [heroOk, setHeroOk] = useState(true);

  useEffect(() => {
    setErr(null); setLogoOk(true); setHeroOk(true);
    if (game.store !== "steam") { setData(null); return; }
    if (cache.has(game.id)) { setData(cache.get(game.id)!); return; }
    setData(null);
    invoke<SteamData>("steam_details", { appId: game.id })
      .then((d) => { cache.set(game.id, d); setData(d); })
      .catch((e) => setErr(String(e)));
  }, [game]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && (shot ? setShot(null) : onBack());
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shot, onBack]);

  const req = data?.pc_requirements && !Array.isArray(data.pc_requirements) ? data.pc_requirements : null;
  const rows: [string, string | undefined][] = [
    ["Developer", data?.developers?.join(", ")],
    ["Publisher", data?.publishers?.join(", ")],
    ["Release date", data?.release_date?.date],
    ["Size on disk", formatSize(game.size_bytes)],
    ["Version", game.version ?? undefined],
  ];

  return (
    <div className="details">
      <div className={`hero ${game.store}`}>
        {hero(game) && heroOk && <img className="hero-img" src={hero(game)!} alt="" onError={() => setHeroOk(false)} />}
        <div className="hero-fade" />
        <button className="back" onClick={onBack}>‹ Library</button>
        <div className="hero-title">
          {logo(game) && logoOk
            ? <img className="hero-logo" src={logo(game)!} alt={game.name} onError={() => setLogoOk(false)} />
            : <h2>{game.name}</h2>}
        </div>
      </div>

      <div className="actionbar">
        <button className="play big" onClick={onPlay}>▶ Play</button>
        <div className="stat"><span>Store</span><b>{game.store === "steam" ? "Steam" : "Epic Games"}</b></div>
        <div className="stat"><span>Size</span><b>{formatSize(game.size_bytes)}</b></div>
        {data?.metacritic && <div className="stat"><span>Metacritic</span><b className="meta">{data.metacritic.score}</b></div>}
        <div className="spacer" />
        <button className={fav ? "icon-btn on" : "icon-btn"} onClick={onFav} title="Favorite">★</button>
        {game.install_path && <button className="icon-btn" title="Browse local files" onClick={() => invoke("open_folder", { path: game.install_path })}>📁</button>}
        {game.store === "steam" && <button className="icon-btn" title="Store page" onClick={() => invoke("open_store_page", { appId: game.id })}>🛒</button>}
      </div>

      <div className="details-body">
        <div className="col-main">
          {game.store === "steam" && !data && !err && <p className="msg">Loading store info…</p>}
          {err && <p className="msg">Couldn't load store info ({err}).</p>}
          {game.store === "epic" && <p className="msg">Store details are only available for Steam games right now.</p>}

          {data?.short_description && <p className="lead">{text(data.short_description)}</p>}

          {!!data?.screenshots?.length && (
            <section>
              <h3>Screenshots</h3>
              <div className="shots">
                {data.screenshots.slice(0, 8).map((s) => (
                  <img key={s.id} src={s.path_thumbnail} alt="" onClick={() => setShot(s.path_full)} />
                ))}
              </div>
            </section>
          )}

          {data?.about_the_game && (
            <section>
              <h3>About this game</h3>
              <p className="about">{text(data.about_the_game)}</p>
            </section>
          )}

          {req?.minimum && (
            <section>
              <h3>System requirements</h3>
              <div className="reqs">
                <p>{text(req.minimum)}</p>
                {req.recommended && <p>{text(req.recommended)}</p>}
              </div>
            </section>
          )}
        </div>

        <aside className="col-side">
          {data?.header_image && <img className="header-img" src={data.header_image} alt="" />}
          <div className="panel">
            {rows.filter(([, v]) => v).map(([k, v]) => (
              <div className="row" key={k}><span>{k}</span><b>{v}</b></div>
            ))}
          </div>
          {!!data?.genres?.length && (
            <div className="panel">
              <h4>Genres</h4>
              <div className="tags">{data.genres.map((g) => <span key={g.description}>{g.description}</span>)}</div>
            </div>
          )}
          {!!data?.categories?.length && (
            <div className="panel">
              <h4>Features</h4>
              <ul className="features">{data.categories.slice(0, 8).map((c) => <li key={c.description}>{c.description}</li>)}</ul>
            </div>
          )}
          {game.install_path && (
            <div className="panel">
              <h4>Install folder</h4>
              <p className="path" title={game.install_path}>{game.install_path}</p>
            </div>
          )}
        </aside>
      </div>

      {shot && <div className="lightbox" onClick={() => setShot(null)}><img src={shot} alt="" /></div>}
    </div>
  );
}
