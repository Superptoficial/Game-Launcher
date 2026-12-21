import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Confirm } from "./ui";
import { Game, STORE_NAMES, formatAgo, formatSize } from "./types";

const sizeCache = new Map<string, number>();
type Drive = { letter: string; name: string; total: number; free: number };
const driveOf = (g: Game) => (g.install_path && /^[a-z]:/i.test(g.install_path) ? g.install_path.slice(0, 2).toUpperCase() : "Other");

export default function Storage({ games, toast, onOpen }: { games: Game[]; toast: (m: string) => void; onOpen: (g: Game) => void }) {
  const [sizes, setSizes] = useState<Record<string, number>>(() => Object.fromEntries(sizeCache));
  const [confirm, setConfirm] = useState<Game | null>(null);
  const [drives, setDrives] = useState<Drive[]>([]);
  const [drive, setDrive] = useState<string | null>(null);
  useEffect(() => { invoke<Drive[]>("get_drives").then(setDrives).catch(() => {}); }, []);

  // Measure folders for games whose store doesn't report a size.
  useEffect(() => {
    let live = true;
    (async () => {
      for (const g of games) {
        if (!live) return;
        if (g.size_bytes || !g.install_path || sizeCache.has(g.key) || g.custom) continue;
        try {
          const s = await invoke<number>("folder_size", { path: g.install_path });
          sizeCache.set(g.key, s);
          if (live) setSizes((m) => ({ ...m, [g.key]: s }));
        } catch { /* ignore */ }
      }
    })();
    return () => { live = false; };
  }, [games]);

  const all = useMemo(() => games.map((g) => ({ g, size: g.size_bytes ?? sizes[g.key] ?? 0, drive: driveOf(g) })).sort((a, b) => b.size - a.size), [games, sizes]);
  const list = drive ? all.filter((x) => x.drive === drive) : all;
  const total = list.reduce((s, x) => s + x.size, 0);
  const byDrive = (d: string) => all.filter((x) => x.drive === d);
  const driveCards = [
    ...drives.filter((d) => byDrive(d.letter).length || d.letter === "C:"),
    ...[...new Set(all.map((x) => x.drive))].filter((l) => !drives.some((d) => d.letter === l)).map((l) => ({ letter: l, name: "", total: 0, free: 0 })),
  ];
  const max = list[0]?.size || 1;
  const norm = (n: string) => n.toLowerCase().replace(/[™®©]/g, "").replace(/[^a-z0-9]/g, "");
  const dupes = useMemo(() => {
    const m = new Map<string, typeof all>();
    for (const x of all) m.set(norm(x.g.name), [...(m.get(norm(x.g.name)) ?? []), x]);
    return [...m.values()].filter((v) => v.length > 1 && new Set(v.map((x) => x.g.store)).size > 1);
  }, [all]);
  const measuring = games.some((g) => !g.size_bytes && g.install_path && !g.custom && sizes[g.key] === undefined);

  const uninstall = async (g: Game) => {
    try { toast(await invoke<string>("uninstall_game", { key: g.key })); }
    catch (e) { toast(String(e)); }
  };

  return (
    <div className="page">
      <div className="page-head">
        <h2>Storage</h2>
        <span className="page-sub">{formatSize(total)} used by {list.length} games{drive ? ` on ${drive}` : ""}{measuring ? " · measuring…" : ""}</span>
      </div>
      <div className="drives">
        {driveCards.map((d) => {
          const games = byDrive(d.letter);
          const used = games.reduce((s, x) => s + x.size, 0);
          const other = d.total ? Math.max(0, d.total - d.free - used) : 0;
          return (
            <button key={d.letter} className={drive === d.letter ? "drive active" : "drive"} onClick={() => setDrive(drive === d.letter ? null : d.letter)}>
              <div className="drive-top">
                <span className="drive-icon">🖴</span>
                <b>{d.letter === "Other" ? "Other locations" : `${d.name || "Local Disk"} (${d.letter})`}</b>
                <span className="spacer" />
                <span className="muted">{games.length} {games.length === 1 ? "game" : "games"}</span>
              </div>
              {d.total > 0 && (
                <div className="drive-bar" title={`Games ${formatSize(used)} · Other ${formatSize(other)} · Free ${formatSize(d.free)}`}>
                  <div className="db-games" style={{ width: `${(used / d.total) * 100}%` }} />
                  <div className="db-other" style={{ width: `${(other / d.total) * 100}%` }} />
                </div>
              )}
              <div className="drive-legend">
                <span><i className="db-games" />Games {formatSize(used)}</span>
                {d.total > 0 && <span><i className="db-other" />Other {formatSize(other)}</span>}
                {d.total > 0 && <span className="spacer" />}
                {d.total > 0 && <span className={d.free / d.total < 0.1 ? "low" : ""}>{formatSize(d.free)} free of {formatSize(d.total)}</span>}
              </div>
            </button>
          );
        })}
      </div>
      {dupes.length > 0 && (
        <div className="dupes">
          <h3>Installed more than once</h3>
          <p className="muted">These games are installed from more than one store. You could uninstall one copy to free space.</p>
          {dupes.map((group) => (
            <div key={group[0].g.key} className="dupe">
              <b>{group[0].g.name}</b>
              {group.map(({ g, size, drive: d }) => (
                <span key={g.key} className="dupe-copy">
                  {STORE_NAMES[g.store]} · {d} · {size ? formatSize(size) : "…"}
                  {!g.custom && <button className="link-btn" onClick={() => setConfirm(g)}>Uninstall</button>}
                </span>
              ))}
            </div>
          ))}
        </div>
      )}
      {drive && <div className="drive-filter">Showing games on {drive} <button className="link-btn" onClick={() => setDrive(null)}>Show all drives</button></div>}
      <div className="storage-list">
        {list.map(({ g, size }) => (
          <div key={g.key} className="storage-row">
            <div className="s-thumb" onClick={() => onOpen(g)}>{g.cover ? <img src={g.cover} alt="" onError={(e) => ((e.target as HTMLImageElement).style.display = "none")} /> : null}</div>
            <div className="s-main">
              <div className="s-top">
                <b onClick={() => onOpen(g)}>{g.name}</b>
                <span className="s-meta">{STORE_NAMES[g.store]} · {driveOf(g)} · last played {formatAgo(g.last_played).toLowerCase()}</span>
                <span className="spacer" />
                <span className="s-size">{size ? formatSize(size) : g.custom ? "—" : "…"}</span>
              </div>
              <div className="s-bar"><div style={{ width: `${(size / max) * 100}%` }} /></div>
            </div>
            <div className="s-actions">
              {g.install_path && <button className="btn" onClick={() => invoke("open_folder", { path: g.install_path }).catch((e) => toast(String(e)))}>Open folder</button>}
              {!g.custom && <button className="btn danger" onClick={() => setConfirm(g)}>Uninstall</button>}
            </div>
          </div>
        ))}
      </div>
      {confirm && <Confirm title="Uninstall" ok="Continue" onClose={() => setConfirm(null)} onOk={() => uninstall(confirm)}
        text={`Uninstall “${confirm.name}”? This opens ${STORE_NAMES[confirm.store]}'s uninstaller, which will ask you to confirm.`} />}
    </div>
  );
}
