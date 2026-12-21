import { useEffect, useMemo, useRef, useState } from "react";
import { Game, STORE_NAMES } from "./types";

export type Command = { id: string; label: string; hint?: string; icon: string; run: () => void };

/** Ctrl+K palette: find games, pages and actions. Enter opens, Shift+Enter plays a game. */
export default function QuickSearch({ games, commands, onOpen, onPlay, onClose }: {
  games: Game[]; commands: Command[]; onOpen: (g: Game) => void; onPlay: (g: Game) => void; onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    const score = (name: string) => {
      const n = name.toLowerCase();
      if (!s) return 1;
      if (n.startsWith(s)) return 3;
      if (n.split(/\s+/).some((w) => w.startsWith(s))) return 2;
      if (n.includes(s)) return 1;
      // Initials, e.g. "cs2" or "bg3".
      const initials = n.split(/[\s:-]+/).map((w) => w[0] ?? "").join("");
      return initials.includes(s) ? 0.5 : 0;
    };
    const g = games.map((x) => ({ x, sc: score(x.name) })).filter((r) => r.sc > 0)
      .sort((a, b) => b.sc - a.sc || (b.x.last_played ?? 0) - (a.x.last_played ?? 0) || a.x.name.localeCompare(b.x.name))
      .slice(0, s ? 8 : 5).map((r) => ({ kind: "game" as const, game: r.x }));
    const c = commands.filter((x) => score(x.label) > 0).slice(0, s ? 6 : 8).map((x) => ({ kind: "cmd" as const, cmd: x }));
    return [...g, ...c];
  }, [q, games, commands]);

  useEffect(() => setI(0), [q]);
  useEffect(() => { listRef.current?.querySelector(".qs-item.sel")?.scrollIntoView({ block: "nearest" }); }, [i]);

  const run = (idx: number, play = false) => {
    const r = results[idx];
    if (!r) return;
    onClose();
    if (r.kind === "game") (play ? onPlay : onOpen)(r.game);
    else r.cmd.run();
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setI((v) => Math.min(results.length - 1, v + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setI((v) => Math.max(0, v - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); run(i, e.shiftKey); }
    else if (e.key === "Escape") onClose();
  };

  const firstCmd = results.findIndex((r) => r.kind === "cmd");

  return (
    <div className="qs-bg" onMouseDown={onClose}>
      <div className="qs" onMouseDown={(e) => e.stopPropagation()}>
        <input autoFocus className="qs-input" placeholder="Search games, pages and actions…" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} />
        <div className="qs-list" ref={listRef}>
          {results.length === 0 && <div className="qs-empty">Nothing found</div>}
          {results.map((r, idx) => (
            <div key={r.kind === "game" ? r.game.key : r.cmd.id}>
              {idx === 0 && r.kind === "game" && <div className="qs-group">{q ? "Games" : "Recent games"}</div>}
              {idx === firstCmd && <div className="qs-group">Go to</div>}
              <div className={idx === i ? "qs-item sel" : "qs-item"} onMouseEnter={() => setI(idx)} onClick={(e) => run(idx, e.shiftKey)}>
                {r.kind === "game" ? (
                  <>
                    <span className="qs-thumb">{r.game.cover && <img src={r.game.cover} alt="" onError={(e) => ((e.target as HTMLImageElement).style.display = "none")} />}</span>
                    <span className="qs-label">{r.game.name}</span>
                    <span className="qs-hint">{STORE_NAMES[r.game.store]}</span>
                    {idx === i && <span className="qs-keys"><kbd>Enter</kbd> open · <kbd>Shift+Enter</kbd> play</span>}
                  </>
                ) : (
                  <>
                    <span className="qs-icon">{r.cmd.icon}</span>
                    <span className="qs-label">{r.cmd.label}</span>
                    {r.cmd.hint && <span className="qs-hint">{r.cmd.hint}</span>}
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
