import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { DealInfo, DealsTable, PriceChart, money } from "./Deals";

type Result = { id: string; title: string; thumb: string; cheapest: string };
type Item = {
  id: string; title: string; thumb: string; target: number;
  price: number | null; retail: number | null; store: string | null; deal_id: string | null; notified: boolean;
};


export default function Wishlist({ toast }: { toast: (m: string) => void }) {
  const [items, setItems] = useState<Item[]>([]);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Result[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [checking, setChecking] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [deals, setDeals] = useState<Record<string, DealInfo>>({});
  const [hist, setHist] = useState<Record<string, [number, number][]>>({});
  const expand = (id: string) => {
    if (open === id) return setOpen(null);
    setOpen(id);
    invoke<DealInfo>("wishlist_deals", { id }).then((d) => setDeals((m) => ({ ...m, [id]: d }))).catch((e) => toast(String(e)));
    invoke<[number, number][]>("price_history", { id }).then((h) => setHist((m) => ({ ...m, [id]: h })));
  };

  const check = async () => {
    setChecking(true);
    try { setItems(await invoke<Item[]>("wishlist_refresh")); }
    catch (e) { toast(`Couldn't check prices: ${e}`); }
    finally { setChecking(false); }
  };

  useEffect(() => {
    invoke<Item[]>("wishlist_get").then((l) => { setItems(l); if (l.length) check(); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const search = async () => {
    if (!q.trim()) return;
    setSearching(true);
    try { setResults(await invoke<Result[]>("deal_search", { title: q.trim() })); }
    catch (e) { toast(String(e)); }
    finally { setSearching(false); }
  };

  const add = async (r: Result) => {
    const cheapest = parseFloat(r.cheapest) || 0;
    const item: Item = { id: r.id, title: r.title, thumb: r.thumb, target: Math.floor(cheapest * 0.75 * 100) / 100, price: null, retail: null, store: null, deal_id: null, notified: false };
    setItems(await invoke<Item[]>("wishlist_add", { item }));
    setResults(null); setQ("");
    toast(`Added ${r.title}`);
    check();
  };

  return (
    <div className="page">
      <div className="page-head">
        <h2>Wishlist & prices</h2>
        <span className="page-sub">Lowest prices across Steam, Epic, GOG, Humble, Fanatical and more (USD). You get a notification when a game drops to your target price.</span>
      </div>

      <div className="wish-search">
        <input className="field" value={q} placeholder="Search for a game to watch…" onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && search()} />
        <button className="btn primary" onClick={search} disabled={searching}>{searching ? "Searching…" : "Search"}</button>
        {items.length > 0 && <button className="btn" onClick={check} disabled={checking}>{checking ? "Checking…" : "Check prices now"}</button>}
      </div>

      {results && (
        <div className="results">
          {results.length === 0 && <p className="msg">No games found.</p>}
          {results.map((r) => (
            <div key={r.id} className="result">
              <img src={r.thumb} alt="" onError={(e) => ((e.target as HTMLImageElement).style.visibility = "hidden")} />
              <b>{r.title}</b>
              <span className="spacer" />
              <span className="price">from {money(parseFloat(r.cheapest))}</span>
              {items.some((i) => i.id === r.id)
                ? <span className="muted">On your wishlist</span>
                : <button className="btn primary" onClick={() => add(r)}>Watch</button>}
            </div>
          ))}
        </div>
      )}

      {items.length === 0 && !results && <p className="msg">Your wishlist is empty. Search for a game above to start watching its price.</p>}

      <div className="wish-list">
        {items.map((i) => {
          const hit = i.price != null && i.price <= i.target;
          const off = i.price != null && i.retail ? Math.round((1 - i.price / i.retail) * 100) : 0;
          return (
            <div key={i.id} className="wish-wrap">
            <div className={hit ? "wish hit" : "wish"}>
              <img src={i.thumb} alt="" onError={(e) => ((e.target as HTMLImageElement).style.visibility = "hidden")} />
              <div className="wish-main">
                <b>{i.title}</b>
                <span className="muted">{i.store ? `Best price on ${i.store}` : checking ? "Checking…" : "No price yet"}</span>
              </div>
              <div className="wish-price">
                {off > 0 && <span className="off">-{off}%</span>}
                {off > 0 && <s>{money(i.retail)}</s>}
                <b>{money(i.price)}</b>
              </div>
              <label className="target">Alert at $
                <input type="number" min={0} step={0.5} defaultValue={i.target}
                  onBlur={async (e) => { const v = parseFloat(e.target.value); if (!isNaN(v) && v !== i.target) setItems(await invoke<Item[]>("wishlist_set_target", { id: i.id, target: v })); }} />
              </label>
              {i.deal_id && <button className="btn primary" onClick={() => invoke("open_url", { url: `https://www.cheapshark.com/redirect?dealID=${i.deal_id}` })}>View deal</button>}
              <button className="btn" onClick={() => expand(i.id)}>{open === i.id ? "Hide prices" : "Compare prices"}</button>
              <button className="icon-btn" title="Remove" onClick={async () => setItems(await invoke<Item[]>("wishlist_remove", { id: i.id }))}>✕</button>
            </div>
            {open === i.id && (
              <div className="wish-expand">
                <div>
                  <h4>All shops</h4>
                  {deals[i.id] === undefined ? <p className="muted">Loading…</p> : <DealsTable info={deals[i.id]} toast={toast} />}
                </div>
                <div>
                  <h4>Price history</h4>
                  <PriceChart points={hist[i.id] ?? []} />
                </div>
              </div>
            )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
