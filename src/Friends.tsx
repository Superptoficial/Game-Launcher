import { useCallback, useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

type Friend = { id: string; name: string; avatar: string; state: number; game: string | null; game_id: string | null; last_online: number | null; url: string };
const STATE = ["Offline", "Online", "Busy", "Away", "Snooze", "Looking to trade", "Looking to play"];
let cache: Friend[] | null = null;

const ago = (ts: number | null) => {
  if (!ts) return "Offline";
  const m = (Date.now() / 1000 - ts) / 60;
  if (m < 60) return `Last online ${Math.max(1, Math.round(m))} min ago`;
  if (m < 1440) return `Last online ${Math.round(m / 60)} h ago`;
  return `Last online ${Math.round(m / 1440)} days ago`;
};

export default function Friends({ toast, goSettings }: { toast: (m: string) => void; goSettings: () => void }) {
  const [list, setList] = useState<Friend[] | null>(cache);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [showOffline, setShowOffline] = useState(false);

  const load = useCallback(() => {
    invoke<Friend[]>("steam_friends").then((l) => { cache = l; setList(l); setErr(null); }).catch((e) => setErr(String(e)));
  }, []);
  useEffect(() => {
    load();
    const t = window.setInterval(load, 60000);
    return () => window.clearInterval(t);
  }, [load]);

  const groups = useMemo(() => {
    const f = (list ?? []).filter((x) => !q || x.name.toLowerCase().includes(q.toLowerCase()));
    const byName = (a: Friend, b: Friend) => a.name.localeCompare(b.name);
    return [
      { title: "In game", cls: "ingame", list: f.filter((x) => x.game).sort(byName) },
      { title: "Online", cls: "online", list: f.filter((x) => !x.game && x.state > 0).sort(byName) },
      { title: "Offline", cls: "offline", list: f.filter((x) => !x.game && x.state === 0).sort((a, b) => (b.last_online ?? 0) - (a.last_online ?? 0)) },
    ];
  }, [list, q]);

  const open = (f: Friend) => invoke("open_url", { url: f.url }).catch((e) => toast(String(e)));

  if (err === "no_key") return (
    <div className="page">
      <div className="page-head"><h2>Friends</h2></div>
      <p className="msg">See which Steam friends are online and what they're playing. Add your free Steam Web API key in Settings to turn this on.</p>
      <button className="btn primary" onClick={goSettings}>Open Settings</button>
    </div>
  );

  return (
    <div className="page">
      <div className="page-head">
        <h2>Friends</h2>
        <span className="page-sub">{list ? `${groups[0].list.length} in game · ${groups[1].list.length} online · ${list.length} friends` : "Loading…"}</span>
      </div>
      <div className="wish-search">
        <input className="field" placeholder="Search friends" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn" onClick={load}>Refresh</button>
      </div>
      {err && <p className="msg error">{err}</p>}
      {groups.map((g) => (g.cls === "offline" && !showOffline && !q) ? (
        g.list.length > 0 && <button key={g.cls} className="link-btn" onClick={() => setShowOffline(true)}>Show {g.list.length} offline {g.list.length === 1 ? "friend" : "friends"}</button>
      ) : g.list.length > 0 && (
        <section key={g.cls}>
          <h3>{g.title} <span className="h-count">{g.list.length}</span></h3>
          <div className="friends">
            {g.list.map((f) => (
              <div key={f.id} className={`friend ${g.cls}`} onClick={() => open(f)} title="Open Steam profile">
                <img src={f.avatar} alt="" onError={(e) => ((e.target as HTMLImageElement).style.visibility = "hidden")} />
                <div className="friend-main">
                  <b>{f.name}</b>
                  <span>{f.game ? f.game : f.state > 0 ? STATE[f.state] ?? "Online" : ago(f.last_online)}</span>
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
