import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Game, plainText } from "./types";

type Status = { name: string; level: "good" | "minor" | "major" | "unknown"; text: string; page: string };
type Item = { title: string; url: string; date: number; contents: string; feed: string; app_id: string };
let feedCache: Item[] | null = null;

export default function News({ games, toast, onOpen }: { games: Game[]; toast: (m: string) => void; onOpen: (g: Game) => void }) {
  const [status, setStatus] = useState<Status[] | null>(null);
  const [feed, setFeed] = useState<Item[] | null>(feedCache);
  const [game, setGame] = useState("all");

  const steamGames = useMemo(() => games.filter((g) => g.store === "steam").sort((a, b) => (b.last_played ?? 0) - (a.last_played ?? 0) || b.playtime_secs - a.playtime_secs), [games]);
  const byId = useMemo(() => Object.fromEntries(steamGames.map((g) => [g.id, g])), [steamGames]);

  useEffect(() => {
    const load = () => invoke<Status[]>("server_status").then(setStatus).catch(() => {});
    load();
    const t = window.setInterval(load, 120000);
    return () => window.clearInterval(t);
  }, []);
  useEffect(() => {
    if (!steamGames.length) { setFeed([]); return; }
    invoke<Item[]>("updates_feed", { appIds: steamGames.slice(0, 40).map((g) => g.id) }).then((l) => { feedCache = l; setFeed(l); }).catch((e) => { setFeed([]); toast(String(e)); });
  }, [steamGames, toast]);

  const shown = (feed ?? []).filter((n) => game === "all" || n.app_id === game);
  const open = (url: string) => invoke("open_url", { url }).catch((e) => toast(String(e)));

  return (
    <div className="page">
      <div className="page-head"><h2>News & status</h2></div>

      <section>
        <h3>Service status</h3>
        <div className="status-row">
          {!status && <p className="muted">Checking…</p>}
          {status?.map((s) => (
            <div key={s.name} className={`status ${s.level}`} onClick={() => open(s.page)} title="Open status page">
              <span className="status-dot" />
              <div><b>{s.name}</b><span>{s.text}</span></div>
            </div>
          ))}
        </div>
        <p className="muted small-note">Battle.net, EA, Ubisoft and Xbox don't publish a public status feed.</p>
      </section>

      <section>
        <h3>Game updates <span className="h-count">from your installed Steam games</span></h3>
        <div className="chips">
          <button className={game === "all" ? "chip active" : "chip"} onClick={() => setGame("all")}>All</button>
          {steamGames.slice(0, 12).filter((g) => feed?.some((n) => n.app_id === g.id)).map((g) => (
            <button key={g.id} className={game === g.id ? "chip active" : "chip"} onClick={() => setGame(g.id)}>{g.name}</button>
          ))}
        </div>
        {!feed && <p className="msg">Loading news…</p>}
        {feed && shown.length === 0 && <p className="msg">No news found.</p>}
        <div className="news">
          {shown.slice(0, 60).map((n) => (
            <div key={n.url} className="news-item feed-item" onClick={() => open(n.url)}>
              {byId[n.app_id] && (
                <div className="feed-game" onClick={(e) => { e.stopPropagation(); onOpen(byId[n.app_id]); }}>
                  {byId[n.app_id].cover && <img src={byId[n.app_id].cover!} alt="" onError={(e) => ((e.target as HTMLImageElement).style.display = "none")} />}
                </div>
              )}
              <div className="feed-body">
                <div className="news-meta">{byId[n.app_id]?.name ?? "Steam"} · {n.feed} · {new Date(n.date * 1000).toLocaleDateString()}</div>
                <b>{n.title}</b>
                <p>{plainText(n.contents).slice(0, 240)}</p>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
