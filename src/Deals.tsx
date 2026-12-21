import { invoke } from "@tauri-apps/api/core";

export type Deal = { store: string; price: number; retail: number; savings: number; url: string };
export type DealInfo = { id: string; title: string; thumb: string; lowest_ever: number; lowest_ever_date: number | null; deals: Deal[] } | null;

export const money = (n: number | null | undefined) => (n == null || n > 1e9 ? "—" : n === 0 ? "Free" : `$${n.toFixed(2)}`);

/** Price comparison table: every shop's price for one game, cheapest first. */
export function DealsTable({ info, toast }: { info: DealInfo; toast: (m: string) => void }) {
  if (!info) return <p className="muted">No shop prices found for this game.</p>;
  if (!info.deals.length) return <p className="muted">No shop is selling this game right now.</p>;
  const best = info.deals[0].price;
  return (
    <div className="deals">
      {info.deals.map((d, i) => (
        <div key={d.store + i} className={d.price === best ? "deal best" : "deal"} onClick={() => invoke("open_url", { url: d.url }).catch((e) => toast(String(e)))}>
          <span className="deal-store">{d.store}</span>
          {d.price === best && <span className="deal-tag">Cheapest</span>}
          <span className="spacer" />
          {Math.round(d.savings) > 0 && <span className="off">-{Math.round(d.savings)}%</span>}
          {Math.round(d.savings) > 0 && <s>{money(d.retail)}</s>}
          <b>{money(d.price)}</b>
          <span className="deal-go">›</span>
        </div>
      ))}
      <p className="deal-foot">
        Lowest price ever: <b>{money(info.lowest_ever)}</b>
        {info.lowest_ever_date ? ` (${new Date(info.lowest_ever_date * 1000).toLocaleDateString()})` : ""}
        {info.lowest_ever < 1e9 && info.deals[0].price <= info.lowest_ever && <span className="deal-tag">Lowest ever right now</span>}
        <span className="muted"> · Prices in USD from CheapShark</span>
      </p>
    </div>
  );
}

/** Small line chart of a price over time. */
export function PriceChart({ points }: { points: [number, number][] }) {
  if (points.length < 2) return <p className="muted">The price history starts building from today. Each price check adds a point.</p>;
  const w = 520, h = 110, pad = 6;
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)], [y0, y1] = [Math.min(...ys) * 0.9, Math.max(...ys) * 1.05];
  const X = (x: number) => pad + ((x - x0) / Math.max(1, x1 - x0)) * (w - pad * 2);
  const Y = (y: number) => h - pad - ((y - y0) / Math.max(0.01, y1 - y0)) * (h - pad * 2);
  // Step line: a price holds until the next change.
  const d = points.map((p, i) => (i === 0 ? `M${X(p[0])},${Y(p[1])}` : `H${X(p[0])}V${Y(p[1])}`)).join("");
  const low = Math.min(...ys);
  return (
    <div className="price-chart">
      <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
        <path d={d} fill="none" stroke="var(--blue)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        <line x1={pad} x2={w - pad} y1={Y(low)} y2={Y(low)} stroke="#75b022" strokeDasharray="4 4" strokeWidth="1" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="price-chart-legend">
        <span>{new Date(x0 * 86400000).toLocaleDateString()}</span>
        <span className="low-label">Lowest seen {money(low)}</span>
        <span>{new Date(x1 * 86400000).toLocaleDateString()}</span>
      </div>
    </div>
  );
}
