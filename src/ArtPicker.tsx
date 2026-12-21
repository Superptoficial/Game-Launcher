import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Modal } from "./ui";
import { Game } from "./types";

type Kind = "cover" | "hero" | "logo";
const API: Record<Kind, string> = { cover: "grids", hero: "heroes", logo: "logos" };
const LABEL: Record<Kind, string> = { cover: "Cover", hero: "Banner", logo: "Logo" };
type Art = { cover: string | null; hero: string | null; logo: string | null };

export default function ArtPicker({ game, onClose, onChange, toast }: {
  game: Game; onClose: () => void; onChange: (art: Partial<Art>) => void; toast: (m: string) => void;
}) {
  const [kind, setKind] = useState<Kind>("cover");
  const [matches, setMatches] = useState<{ id: number; name: string }[]>([]);
  const [target, setTarget] = useState<{ id: string; steam: boolean } | null>(game.store === "steam" ? { id: game.id, steam: true } : null);
  const [images, setImages] = useState<string[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [query, setQuery] = useState(game.name);

  const search = (q: string) => {
    setErr(null);
    invoke<{ id: number; name: string }[]>("sgdb_search", { name: q })
      .then((m) => { setMatches(m); if (!target || !target.steam) setTarget(m[0] ? { id: String(m[0].id), steam: false } : null); if (!m.length) setErr("No matches on SteamGridDB."); })
      .catch((e) => setErr(String(e)));
  };
  useEffect(() => { search(game.name); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!target) return;
    setImages(null);
    invoke<string[]>("sgdb_images", { kind: API[kind], id: target.id, steamApp: target.steam })
      .then(setImages)
      .catch((e) => { setImages([]); if (String(e) !== "no_key") toast(String(e)); });
  }, [target, kind, toast]);

  const pick = async (url: string | null) => {
    try {
      const art = await invoke<Art>("set_art", { key: game.key, kind, url });
      onChange(url ? { [kind]: url } : { [kind]: art[kind] ?? null });
      toast(url ? `${LABEL[kind]} updated` : `${LABEL[kind]} reset — refresh to restore the store's default`);
    } catch (e) { toast(String(e)); }
  };

  return (
    <Modal title={`Artwork — ${game.name}`} onClose={onClose} wide>
      {err === "no_key" ? (
        <p className="modal-text">Custom artwork comes from SteamGridDB. Add your free SteamGridDB API key in <b>Settings</b> to use it.</p>
      ) : (
        <>
          <div className="art-bar">
            <div className="tabs">
              {(Object.keys(API) as Kind[]).map((k) => <button key={k} className={k === kind ? "tab active" : "tab"} onClick={() => setKind(k)}>{LABEL[k]}</button>)}
            </div>
            <div className="spacer" />
            <input className="field small" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === "Enter" && search(query)} placeholder="Search SteamGridDB" />
            {matches.length > 0 && (
              <select className="field small" value={target?.steam ? "steam" : target?.id ?? ""} onChange={(e) => setTarget(e.target.value === "steam" ? { id: game.id, steam: true } : { id: e.target.value, steam: false })}>
                {game.store === "steam" && <option value="steam">This Steam game</option>}
                {matches.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            )}
            <button className="btn" onClick={() => pick(null)}>Reset {LABEL[kind].toLowerCase()}</button>
          </div>
          {err && <p className="msg">{err}</p>}
          {!images && target && <p className="msg">Loading…</p>}
          {images && images.length === 0 && <p className="msg">No {LABEL[kind].toLowerCase()} images found.</p>}
          <div className={`art-grid ${kind}`}>
            {images?.map((u) => <img key={u} src={u} alt="" loading="lazy" onClick={() => pick(u)} />)}
          </div>
        </>
      )}
    </Modal>
  );
}
