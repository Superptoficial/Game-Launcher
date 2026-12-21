import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Game, STORE_NAMES, formatPlaytime } from "./types";

type Daily = { today: number; days: Record<string, Record<string, number>> };
const hours = (s: number) => (s >= 36000 ? `${Math.round(s / 3600)}h` : s >= 3600 ? `${(s / 3600).toFixed(1)}h` : `${Math.round(s / 60)}m`);
const dayLabel = (day: number) => new Date(day * 86400000).toLocaleDateString(undefined, { day: "numeric", month: "short" });

export default function Stats({ games, onOpen }: { games: Game[]; onOpen: (g: Game) => void }) {
  const [daily, setDaily] = useState<Daily | null>(null);
  const [range, setRange] = useState<7 | 30 | 90>(30);
  useEffect(() => { invoke<Daily>("get_daily").then(setDaily).catch(() => setDaily({ today: Math.floor(Date.now() / 86400000), days: {} })); }, []);

  const byKey = useMemo(() => Object.fromEntries(games.map((g) => [g.key, g])), [games]);
  const total = games.reduce((s, g) => s + g.playtime_secs, 0);
  const played = games.filter((g) => g.playtime_secs > 0);
  const top = [...played].sort((a, b) => b.playtime_secs - a.playtime_secs).slice(0, 10);
  const stores = Object.entries(played.reduce<Record<string, number>>((m, g) => ({ ...m, [g.store]: (m[g.store] ?? 0) + g.playtime_secs }), {})).sort((a, b) => b[1] - a[1]);

  const series = useMemo(() => {
    if (!daily) return [];
    return Array.from({ length: range }, (_, i) => {
      const day = daily.today - (range - 1 - i);
      const games = daily.days[day] ?? {};
      return { day, secs: Object.values(games).reduce((a, b) => a + b, 0) };
    });
  }, [daily, range]);
  const periodTotal = series.reduce((s, d) => s + d.secs, 0);
  const maxDay = Math.max(...series.map((d) => d.secs), 1);
  const activeDays = series.filter((d) => d.secs > 0).length;

  const periodTop = useMemo(() => {
    if (!daily) return [];
    const sums: Record<string, number> = {};
    for (let i = 0; i < range; i++) {
      for (const [k, v] of Object.entries(daily.days[daily.today - i] ?? {})) sums[k] = (sums[k] ?? 0) + v;
    }
    return Object.entries(sums).filter(([k]) => byKey[k]).sort((a, b) => b[1] - a[1]).slice(0, 5);
  }, [daily, range, byKey]);

  const step = range === 7 ? 1 : range === 30 ? 5 : 15;

  return (
    <div className="page stats">
      <div className="page-head"><h2>Stats</h2></div>

      <div className="stat-cards">
        <div className="stat-card"><span>Total time played</span><b>{hours(total)}</b></div>
        <div className="stat-card"><span>Games played</span><b>{played.length}<small> of {games.length}</small></b></div>
        <div className="stat-card"><span>Most played</span><b className="ellip">{top[0]?.name ?? "—"}</b></div>
        <div className="stat-card"><span>Last {range} days</span><b>{hours(periodTotal)}<small> · {activeDays} days active</small></b></div>
      </div>

      <section>
        <h3>Playtime per day
          <span className="range">{([7, 30, 90] as const).map((r) => <button key={r} className={range === r ? "chip active" : "chip"} onClick={() => setRange(r)}>{r} days</button>)}</span>
        </h3>
        {periodTotal === 0
          ? <p className="msg">No playtime recorded in this period yet. Time is counted while the launcher is running (it can sit in the tray).</p>
          : (
            <div className="chart">
              {series.map((d, i) => (
                <div key={d.day} className="bar-col" title={`${dayLabel(d.day)}: ${d.secs ? hours(d.secs) : "nothing"}`}>
                  <div className="bar" style={{ height: `${(d.secs / maxDay) * 100}%` }} />
                  <span className="bar-label">{i % step === 0 || i === series.length - 1 ? dayLabel(d.day) : ""}</span>
                </div>
              ))}
            </div>
          )}
        {periodTop.length > 0 && (
          <div className="period-top">
            <span className="muted">Top games, last {range} days:</span>
            {periodTop.map(([k, s]) => <button key={k} className="chip" onClick={() => onOpen(byKey[k])}>{byKey[k].name} <span>{hours(s)}</span></button>)}
          </div>
        )}
      </section>

      <div className="stats-cols">
        <section>
          <h3>Most played, all time</h3>
          {top.length === 0 && <p className="msg">Play something and it'll show up here.</p>}
          {top.map((g, i) => (
            <div key={g.key} className="rank" onClick={() => onOpen(g)}>
              <span className="rank-n">{i + 1}</span>
              <div className="rank-main">
                <div className="rank-top"><b>{g.name}</b><span>{formatPlaytime(g.playtime_secs)}</span></div>
                <div className="s-bar"><div style={{ width: `${(g.playtime_secs / top[0].playtime_secs) * 100}%` }} /></div>
              </div>
            </div>
          ))}
        </section>
        <section>
          <h3>By store</h3>
          {stores.length === 0 && <p className="msg">—</p>}
          {stores.map(([s, secs]) => (
            <div key={s} className="rank">
              <span className={`dot ${s}`} />
              <div className="rank-main">
                <div className="rank-top"><b>{STORE_NAMES[s] ?? s}</b><span>{hours(secs)} · {Math.round((secs / total) * 100)}%</span></div>
                <div className="s-bar"><div style={{ width: `${(secs / total) * 100}%` }} /></div>
              </div>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}
