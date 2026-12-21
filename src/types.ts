export type Game = {
  key: string;
  id: string;
  name: string;
  store: string;
  cover: string | null;
  hero: string | null;
  logo: string | null;
  install_path: string | null;
  size_bytes: number | null;
  version: string | null;
  playtime_secs: number;
  last_played: number | null;
  custom: boolean;
};

export type Collection = { id: string; name: string; keys: string[] };

export const STORE_NAMES: Record<string, string> = {
  steam: "Steam", epic: "Epic Games", gog: "GOG", ubisoft: "Ubisoft Connect",
  battlenet: "Battle.net", ea: "EA app", xbox: "Xbox", custom: "Custom",
};
export const STORE_SHORT: Record<string, string> = {
  steam: "Steam", epic: "Epic", gog: "GOG", ubisoft: "Ubisoft", battlenet: "Battle.net", ea: "EA", xbox: "Xbox", custom: "Custom",
};

export const formatSize = (b?: number | null) => {
  if (!b) return "—";
  const gb = b / 1024 ** 3;
  return gb >= 1 ? `${gb.toFixed(1)} GB` : `${(b / 1024 ** 2).toFixed(0)} MB`;
};

export const formatPlaytime = (s: number) => {
  if (!s) return "Never played";
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h ? `${h}h ${m}m` : `${Math.max(m, 1)}m`;
};

export const formatAgo = (ts: number | null) => {
  if (!ts) return "Never";
  const d = (Date.now() / 1000 - ts) / 86400;
  if (d < 1 / 24) return "Just now";
  if (d < 1) return "Today";
  if (d < 2) return "Yesterday";
  if (d < 30) return `${Math.floor(d)} days ago`;
  return new Date(ts * 1000).toLocaleDateString();
};

export const loadJSON = <T,>(k: string, fallback: T): T => {
  try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fallback; } catch { return fallback; }
};
export const saveJSON = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } };

/** Strips HTML and Steam BBCode for plain-text display. */
export const plainText = (s?: string) => {
  if (!s) return "";
  const html = s.replace(/\[\/?[a-z0-9*]+(=[^\]]*)?\]/gi, " ").replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|li|h\d)>/gi, "\n");
  const doc = new DOMParser().parseFromString(html, "text/html");
  return (doc.body.textContent ?? "").replace(/[ \t]+/g, " ").replace(/\n\s*\n\s*\n+/g, "\n\n").trim();
};

export type Status = "playing" | "backlog" | "finished" | "completed" | "dropped";
export type Meta = { status?: Status; rating?: number; tags?: string[] };
export const STATUS_LABEL: Record<Status, string> = { playing: "Playing", backlog: "Backlog", finished: "Finished", completed: "100% completed", dropped: "Dropped" };

/** Built-in smart collections that fill themselves. */
export const SMART: { id: string; label: string; test: (g: Game, m: Meta | undefined) => boolean }[] = [
  { id: "never", label: "Never played", test: (g) => !g.playtime_secs && !g.last_played },
  { id: "short", label: "Under 2 hours", test: (g) => g.playtime_secs > 0 && g.playtime_secs < 7200 },
  { id: "month", label: "Played this month", test: (g) => !!g.last_played && Date.now() / 1000 - g.last_played < 30 * 86400 },
  { id: "forgotten", label: "Not played in 6 months", test: (g) => !!g.last_played && Date.now() / 1000 - g.last_played > 182 * 86400 },
  { id: "rated", label: "Rated 4★ or more", test: (_, m) => (m?.rating ?? 0) >= 4 },
];

export type CustomTheme = { bg: string; side: string; accent: string; play: string; text: string; radius: number; font: string };
export const DEFAULT_CUSTOM: CustomTheme = { bg: "#14161b", side: "#1c1f26", accent: "#ff7a45", play: "#ff7a45", text: "#e6e8ee", radius: 10, font: "Segoe UI" };
export type Background = { path: string; video: boolean; dim: number; blur: number };
