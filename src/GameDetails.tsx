import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Game, Meta, STATUS_LABEL, STORE_NAMES, Status, formatAgo, formatPlaytime, formatSize, loadJSON, plainText, saveJSON } from "./types";
import { DealInfo, DealsTable } from "./Deals";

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
};
type StoreInfo = { app_id: string; matched: boolean; data: SteamData };
type News = { title: string; url: string; date: number; contents: string; feed: string };
type Folder = { label: string; path: string };
type Achievement = { name: string; description?: string; icon: string; achieved: boolean; unlocked: number | null };

const infoCache = new Map<string, StoreInfo | string>();
const newsCache = new Map<string, News[]>();

const dealsCache = new Map<string, DealInfo>();
type Tool = { name: string; path: string };
let toolsCache: Tool[] | null = null;

export default function GameDetails({ game, running, onBack, onPlay, fav, onFav, onArt, onMenu, toast, meta, setMeta, allTags }: {
  game: Game; running: boolean; onBack: () => void; onPlay: () => void; fav: boolean; onFav: () => void;
  onArt: () => void; onMenu: (x: number, y: number) => void; toast: (m: string) => void;
  meta: Meta; setMeta: (m: Partial<Meta>) => void; allTags: string[];
}) {
  const [deals, setDeals] = useState<DealInfo | undefined>(undefined);
  const [tools, setTools] = useState<Tool[]>(toolsCache ?? []);
  const [tagInput, setTagInput] = useState("");
  const [hoverStar, setHoverStar] = useState(0);
  useEffect(() => {
    let live = true;
    setDeals(dealsCache.get(game.key));
    if (!dealsCache.has(game.key)) invoke<DealInfo>("game_deals", { key: game.key }).then((d) => { dealsCache.set(game.key, d); if (live) setDeals(d); }).catch(() => live && setDeals(null));
    if (!toolsCache) invoke<Tool[]>("mod_tools").then((t) => { toolsCache = t; setTools(t); }).catch(() => {});
    return () => { live = false; };
  }, [game.key]);
  const addTag = (t: string) => {
    const tag = t.trim().toLowerCase().replace(/^#/, "").replace(/\s+/g, "-");
    if (tag && !(meta.tags ?? []).includes(tag)) setMeta({ tags: [...(meta.tags ?? []), tag] });
    setTagInput("");
  };
  const [info, setInfo] = useState<StoreInfo | null>(null);
  const [infoErr, setInfoErr] = useState<string | null>(null);
  const [news, setNews] = useState<News[] | null>(null);
  const [ach, setAch] = useState<Achievement[] | null>(null);
  const [achErr, setAchErr] = useState<string | null>(null);
  const [allAch, setAllAch] = useState(false);
  const [shot, setShot] = useState<string | null>(null);
  const [logoOk, setLogoOk] = useState(true);
  const [heroOk, setHeroOk] = useState(true);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [note, setNote] = useState("");

  const loadFolders = () => { invoke<Folder[]>("game_folders", { key: game.key }).then(setFolders).catch(() => setFolders([])); };
  useEffect(() => {
    loadFolders();
    setNote(loadJSON<Record<string, string>>("notes", {})[game.key] ?? "");
  }, [game.key]); // eslint-disable-line react-hooks/exhaustive-deps
  const saveNote = (text: string) => {
    setNote(text);
    const all = loadJSON<Record<string, string>>("notes", {});
    if (text.trim()) all[game.key] = text; else delete all[game.key];
    saveJSON("notes", all);
  };

  useEffect(() => {
    let live = true;
    setInfo(null); setInfoErr(null); setNews(null); setAch(null); setAchErr(null); setAllAch(false);
    setLogoOk(true); setHeroOk(true);
    const cached = infoCache.get(game.key);
    const load = cached ? Promise.resolve(cached) : invoke<StoreInfo>("store_info", { key: game.key }).catch((e) => String(e));
    load.then((r) => {
      infoCache.set(game.key, r);
      if (!live) return;
      if (typeof r === "string") { setInfoErr(r); return; }
      setInfo(r);
      const n = newsCache.get(r.app_id);
      (n ? Promise.resolve(n) : invoke<News[]>("steam_news", { appId: r.app_id })).then((list) => { newsCache.set(r.app_id, list); if (live) setNews(list); }).catch(() => live && setNews([]));
      if (game.store === "steam") {
        invoke<Achievement[]>("achievements", { appId: r.app_id }).then((a) => live && setAch(a)).catch((e) => live && setAchErr(String(e)));
      }
    });
    return () => { live = false; };
  }, [game.key, game.store]);

  useEffect(() => { setLogoOk(true); }, [game.logo]);
  useEffect(() => { setHeroOk(true); }, [game.hero]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && (shot ? setShot(null) : onBack());
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shot, onBack]);

  const data = info?.data;
  const req = data?.pc_requirements && !Array.isArray(data.pc_requirements) ? data.pc_requirements : null;
  const rows: [string, string | undefined][] = [
    ["Developer", data?.developers?.join(", ")],
    ["Publisher", data?.publishers?.join(", ")],
    ["Release date", data?.release_date?.date],
    ["Store", STORE_NAMES[game.store]],
    ["Size on disk", game.size_bytes ? formatSize(game.size_bytes) : undefined],
    ["Version", game.version ?? undefined],
  ];
  const got = ach?.filter((a) => a.achieved).length ?? 0;
  const achShown = ach ? [...ach].sort((a, b) => Number(b.achieved) - Number(a.achieved) || (b.unlocked ?? 0) - (a.unlocked ?? 0)).slice(0, allAch ? undefined : 24) : [];

  return (
    <div className="details">
      <div className={`hero ${game.store}`}>
        {game.hero && heroOk && <img className="hero-img" src={game.hero} alt="" onError={() => setHeroOk(false)} />}
        <div className="hero-fade" />
        <button className="back" onClick={onBack}>‹ Library</button>
        <div className="hero-title">
          {game.logo && logoOk
            ? <img className="hero-logo" src={game.logo} alt={game.name} onError={() => setLogoOk(false)} />
            : <h2>{game.name}</h2>}
        </div>
      </div>

      <div className="actionbar">
        <button className={running ? "play big is-running" : "play big"} onClick={onPlay}>{running ? "● Running" : "▶ Play"}</button>
        <div className="stat"><span>Time played</span><b>{formatPlaytime(game.playtime_secs)}</b></div>
        <div className="stat"><span>Last played</span><b>{formatAgo(game.last_played)}</b></div>
        {ach && ach.length > 0 && <div className="stat"><span>Achievements</span><b>{got} / {ach.length}</b></div>}
        {data?.metacritic && <div className="stat"><span>Metacritic</span><b className="meta">{data.metacritic.score}</b></div>}
        <div className="stat"><span>Status</span>
          <select className="status-select" value={meta.status ?? ""} onChange={(e) => setMeta({ status: (e.target.value || undefined) as Status | undefined })}>
            <option value="">—</option>
            {(Object.keys(STATUS_LABEL) as Status[]).map((st) => <option key={st} value={st}>{STATUS_LABEL[st]}</option>)}
          </select>
        </div>
        <div className="stat"><span>Your rating</span>
          <div className="stars" onMouseLeave={() => setHoverStar(0)}>
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} className={(hoverStar || meta.rating || 0) >= n ? "star on" : "star"} onMouseEnter={() => setHoverStar(n)}
                onClick={() => setMeta({ rating: meta.rating === n ? undefined : n })} title={`${n} star${n > 1 ? "s" : ""}`}>★</button>
            ))}
          </div>
        </div>
        <div className="icon-group">
        <button className={fav ? "icon-btn on" : "icon-btn"} onClick={onFav} title="Favorite">★</button>
        <button className="icon-btn" title="Change artwork" onClick={onArt}>🖼</button>
        {game.install_path && <button className="icon-btn" title="Browse local files" onClick={() => invoke("open_folder", { path: game.install_path }).catch((e) => toast(String(e)))}>📁</button>}
        {info && <button className="icon-btn" title="Steam store page" onClick={() => invoke("open_store_page", { appId: info.app_id })}>🛒</button>}
        <button className="icon-btn" title="More" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); onMenu(r.left, r.bottom + 4); }}>⋯</button>
        </div>
      </div>

      <div className="details-body">
        <div className="col-main">
          <div className="tag-row">
            {(meta.tags ?? []).map((t) => (
              <span key={t} className="tag">#{t}<button onClick={() => setMeta({ tags: (meta.tags ?? []).filter((x) => x !== t) })}>✕</button></span>
            ))}
            <input className="tag-input" list="all-tags" placeholder="＋ Add tag" value={tagInput} onChange={(e) => setTagInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); addTag(tagInput); } }} onBlur={() => tagInput && addTag(tagInput)} />
            <datalist id="all-tags">{allTags.filter((t) => !(meta.tags ?? []).includes(t)).map((t) => <option key={t} value={t} />)}</datalist>
          </div>
          {!info && !infoErr && <p className="msg">Loading store info…</p>}
          {infoErr && <p className="msg">No store info found for this game.</p>}
          {info?.matched && <p className="note">Info from this game's Steam store page.</p>}

          {data?.short_description && <p className="lead">{plainText(data.short_description)}</p>}

          {ach && ach.length > 0 && (
            <section>
              <h3>Achievements <span className="h-count">{got} of {ach.length} · {Math.round((got / ach.length) * 100)}%</span></h3>
              <div className="progress"><div style={{ width: `${(got / ach.length) * 100}%` }} /></div>
              <div className="ach-grid">
                {achShown.map((a) => (
                  <div key={a.name} className={a.achieved ? "ach got" : "ach"} title={`${a.name}${a.description ? ` — ${a.description}` : ""}${a.unlocked ? `\nUnlocked ${new Date(a.unlocked * 1000).toLocaleDateString()}` : ""}`}>
                    <img src={a.icon} alt="" />
                  </div>
                ))}
              </div>
              {ach.length > 24 && <button className="link-btn" onClick={() => setAllAch(!allAch)}>{allAch ? "Show less" : `Show all ${ach.length}`}</button>}
            </section>
          )}
          {achErr === "no_key" && <p className="note">Add a Steam Web API key in Settings to see your achievements.</p>}
          {achErr && achErr !== "no_key" && <p className="note">Achievements: {achErr}</p>}

          <section>
            <h3>Prices <span className="h-count">every shop, cheapest first</span></h3>
            {deals === undefined ? <p className="muted">Comparing prices…</p> : <DealsTable info={deals} toast={toast} />}
          </section>

          {!!data?.screenshots?.length && (
            <section>
              <h3>Screenshots</h3>
              <div className="shots">
                {data.screenshots.slice(0, 8).map((s) => <img key={s.id} src={s.path_thumbnail} alt="" onClick={() => setShot(s.path_full)} />)}
              </div>
            </section>
          )}

          {!!news?.length && (
            <section>
              <h3>News & updates</h3>
              <div className="news">
                {news.map((n) => (
                  <div key={n.url} className="news-item" onClick={() => invoke("open_url", { url: n.url }).catch((e) => toast(String(e)))}>
                    <div className="news-meta">{n.feed} · {new Date(n.date * 1000).toLocaleDateString()}</div>
                    <b>{n.title}</b>
                    <p>{plainText(n.contents).slice(0, 220)}</p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {data?.about_the_game && (
            <section>
              <h3>About this game</h3>
              <p className="about">{plainText(data.about_the_game)}</p>
            </section>
          )}

          {req?.minimum && (
            <section>
              <h3>System requirements</h3>
              <div className="reqs">
                <p>{plainText(req.minimum)}</p>
                {req.recommended && <p>{plainText(req.recommended)}</p>}
              </div>
            </section>
          )}
        </div>

        <aside className="col-side">
          {data?.header_image && <img className="header-img" src={data.header_image} alt="" />}
          <div className="panel">
            {rows.filter(([, v]) => v).map(([k, v]) => <div className="row" key={k}><span>{k}</span><b>{v}</b></div>)}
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
          <div className="panel">
            <h4>Notes</h4>
            <textarea className="notes" placeholder="Codes, builds, where you stopped…" value={note} onChange={(e) => saveNote(e.target.value)} />
          </div>
          <div className="panel">
            <h4>Folders</h4>
            {game.install_path && <button className="folder-link" title={game.install_path} onClick={() => invoke("open_folder", { path: game.install_path }).catch((e) => toast(String(e)))}><span>📁</span>Install folder</button>}
            {folders.map((f) => (
              <div key={f.path} className="folder-row">
                <button className="folder-link" title={f.path} onClick={() => invoke("open_folder", { path: f.path }).catch((e) => toast(String(e)))}><span>📁</span>{f.label}</button>
                {f.label.startsWith("★") && <button className="x" title="Remove shortcut" onClick={() => invoke("remove_game_folder", { key: game.key, path: f.path }).then(loadFolders)}>✕</button>}
              </div>
            ))}
            {tools.length > 0 && <>
              <div className="sub-head">Mod managers on this PC</div>
              {tools.map((t) => <button key={t.path} className="folder-link" onClick={() => invoke("open_tool", { path: t.path }).catch((e) => toast(String(e)))}><span>🧩</span>{t.name}</button>)}
            </>}
            <button className="folder-link" onClick={() => invoke("open_url", { url: `https://www.nexusmods.com/search?keyword=${encodeURIComponent(game.name)}` })}><span>🔎</span>Find mods on Nexus Mods</button>
            <button className="link-btn" onClick={() => invoke<boolean>("add_game_folder", { key: game.key }).then((ok) => { if (ok) loadFolders(); }).catch((e) => toast(String(e)))}>＋ Add a folder (saves, mods…)</button>
          </div>
        </aside>
      </div>

      {shot && <div className="lightbox" onClick={() => setShot(null)}><img src={shot} alt="" /></div>}
    </div>
  );
}
