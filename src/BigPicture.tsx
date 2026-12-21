import { useEffect, useMemo, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Game, formatPlaytime } from "./types";

type Row = { title: string; games: Game[] };

/** Full-screen, controller-friendly library. D-pad/stick or arrows to move, A/Enter to play, B/Esc to exit. */
export default function BigPicture({ games, recent, favorites, running, onPlay, onExit }: {
  games: Game[]; recent: Game[]; favorites: Game[]; running: string[]; onPlay: (g: Game) => void; onExit: () => void;
}) {
  const rows: Row[] = useMemo(() => [
    { title: "Continue playing", games: recent },
    { title: "Favorites", games: favorites },
    { title: "All games", games: [...games].sort((a, b) => a.name.localeCompare(b.name)) },
  ].filter((r) => r.games.length), [games, recent, favorites]);
  const [pos, setPos] = useState({ r: 0, c: 0 });
  const [clock, setClock] = useState(() => new Date());
  const [pad, setPad] = useState(false);
  const refs = useRef<Record<string, HTMLDivElement | null>>({});
  const posRef = useRef(pos);
  posRef.current = pos;

  const current = rows[pos.r]?.games[pos.c];

  useEffect(() => {
    getCurrentWindow().setFullscreen(true).catch(() => {});
    const t = window.setInterval(() => setClock(new Date()), 15000);
    return () => { window.clearInterval(t); getCurrentWindow().setFullscreen(false).catch(() => {}); };
  }, []);

  useEffect(() => { refs.current[`${pos.r}-${pos.c}`]?.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" }); }, [pos]);

  const move = (dr: number, dc: number) => setPos(({ r, c }) => {
    const nr = Math.max(0, Math.min(rows.length - 1, r + dr));
    const len = rows[nr]?.games.length ?? 1;
    return { r: nr, c: Math.max(0, Math.min(len - 1, dr ? Math.min(c, len - 1) : c + dc)) };
  });
  const act = (what: "play" | "back") => {
    if (what === "back") return onExit();
    const g = rows[posRef.current.r]?.games[posRef.current.c];
    if (g) onPlay(g);
  };

  // Keyboard
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const map: Record<string, () => void> = {
        ArrowUp: () => move(-1, 0), ArrowDown: () => move(1, 0), ArrowLeft: () => move(0, -1), ArrowRight: () => move(0, 1),
        Enter: () => act("play"), Escape: () => act("back"), Backspace: () => act("back"),
      };
      if (map[e.key]) { e.preventDefault(); map[e.key](); }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }); // re-bind each render so rows are current

  // Gamepad: poll buttons and left stick, with key-repeat style timing.
  useEffect(() => {
    let raf = 0;
    const held: Record<string, number> = {};
    const fire = (id: string, down: boolean, fn: () => void, repeat = true) => {
      const now = performance.now();
      if (!down) { delete held[id]; return; }
      if (held[id] === undefined) { held[id] = now + 380; fn(); }
      else if (repeat && now >= held[id]) { held[id] = now + 120; fn(); }
    };
    const loop = () => {
      const gp = [...(navigator.getGamepads?.() ?? [])].find((p) => p && p.connected);
      if (gp) {
        setPad(true);
        const b = (i: number) => !!gp.buttons[i]?.pressed;
        const ax = gp.axes[0] ?? 0, ay = gp.axes[1] ?? 0;
        fire("up", b(12) || ay < -0.55, () => move(-1, 0));
        fire("down", b(13) || ay > 0.55, () => move(1, 0));
        fire("left", b(14) || ax < -0.55, () => move(0, -1));
        fire("right", b(15) || ax > 0.55, () => move(0, 1));
        fire("a", b(0), () => act("play"), false);
        fire("b", b(1), () => act("back"), false);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="bp">
      {current?.hero && <img key={current.key} className="bp-bg" src={current.hero} alt="" onError={(e) => ((e.target as HTMLImageElement).style.display = "none")} />}
      <div className="bp-shade" />
      <div className="bp-top">
        <span className="bp-brand">▶ Game Launcher</span>
        <span className="bp-clock">{clock.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
      </div>
      <div className="bp-focus">
        {current && <>
          <h1>{current.name}</h1>
          <p>{running.includes(current.key) ? "● Running" : `${formatPlaytime(current.playtime_secs)}${current.playtime_secs ? " played" : ""}`}</p>
        </>}
      </div>
      <div className="bp-rows">
        {rows.length === 0 && <p className="bp-empty">No games yet.</p>}
        {rows.map((row, r) => (
          <div key={row.title} className="bp-row">
            <h2>{row.title}</h2>
            <div className="bp-track">
              {row.games.map((g, c) => (
                <div key={g.key} ref={(el) => (refs.current[`${r}-${c}`] = el)} className={pos.r === r && pos.c === c ? "bp-card focus" : "bp-card"}
                  onMouseEnter={() => setPos({ r, c })} onClick={() => onPlay(g)}>
                  {g.cover && <img src={g.cover} alt="" onError={(e) => ((e.target as HTMLImageElement).style.display = "none")} />}
                  <span>{g.name}</span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="bp-hints">
        <span><kbd>{pad ? "A" : "Enter"}</kbd> Play</span>
        <span><kbd>{pad ? "B" : "Esc"}</kbd> Exit</span>
        <span><kbd>{pad ? "✚" : "←↑→↓"}</kbd> Move</span>
      </div>
    </div>
  );
}
