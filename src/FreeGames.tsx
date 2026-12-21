import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

type Giveaway = { id: number; title: string; image: string; worth: string; platforms: string; end: string; url: string; description: string };
const PLATFORMS = [["all", "All"], ["Epic", "Epic Games"], ["Steam", "Steam"], ["GOG", "GOG"]] as const;
let cache: Giveaway[] | null = null;

const ends = (s: string) => {
  if (!s || s === "N/A") return "No end date";
  const d = new Date(s.replace(" ", "T"));
  if (isNaN(+d)) return s;
  const days = Math.ceil((+d - Date.now()) / 86400000);
  return days <= 0 ? "Ends today" : days === 1 ? "Ends tomorrow" : `Ends in ${days} days`;
};

export default function FreeGames({ toast }: { toast: (m: string) => void }) {
  const [list, setList] = useState<Giveaway[] | null>(cache);
  const [err, setErr] = useState<string | null>(null);
  const [platform, setPlatform] = useState("all");

  useEffect(() => {
    invoke<Giveaway[]>("free_games").then((l) => { cache = l; setList(l); }).catch((e) => setErr(String(e)));
  }, []);

  const shown = useMemo(() => (list ?? []).filter((g) => platform === "all" || g.platforms.includes(platform)), [list, platform]);

  return (
    <div className="page">
      <div className="page-head">
        <h2>Free games</h2>
        <span className="page-sub">Games you can claim for free right now and keep forever. From GamerPower.</span>
      </div>
      <div className="chips">
        {PLATFORMS.map(([id, label]) => (
          <button key={id} className={platform === id ? "chip active" : "chip"} onClick={() => setPlatform(id)}>
            {label}{list && <span>{id === "all" ? list.length : list.filter((g) => g.platforms.includes(id)).length}</span>}
          </button>
        ))}
      </div>
      {!list && !err && <p className="msg">Loading giveaways…</p>}
      {err && <p className="msg error">Couldn't load free games: {err}</p>}
      {list && shown.length === 0 && <p className="msg">No free games on this store right now. Check back later.</p>}
      <div className="free-grid">
        {shown.map((g) => (
          <div key={g.id} className="free-card">
            <div className="free-img">
              <img src={g.image} alt="" loading="lazy" onError={(e) => ((e.target as HTMLImageElement).style.visibility = "hidden")} />
              <span className="free-tag">FREE</span>
            </div>
            <div className="free-body">
              <b title={g.title}>{g.title.replace(/\s*\((Epic Games|Steam|GOG)\)\s*Giveaway$/i, "").replace(/\s*Giveaway$/i, "")}</b>
              <span className="muted">{g.platforms.replace(/, ?PC/g, "").replace(/^PC, ?/, "")}</span>
              <div className="free-foot">
                {g.worth && g.worth !== "N/A" && <s>{g.worth}</s>}
                <span className="free-end">{ends(g.end)}</span>
                <span className="spacer" />
                <button className="btn primary" onClick={() => invoke("open_url", { url: g.url }).catch((e) => toast(String(e)))}>Get it</button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
