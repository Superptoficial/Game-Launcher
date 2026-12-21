import { ReactNode, useEffect, useRef, useState } from "react";

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="modal-bg" onMouseDown={onClose}>
      <div className={wide ? "modal wide" : "modal"} onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-head"><h3>{title}</h3><button className="x" onClick={onClose}>✕</button></div>
        {children}
      </div>
    </div>
  );
}

/** Small modal asking for one line of text. */
export function Ask({ title, initial = "", placeholder, onOk, onClose }: { title: string; initial?: string; placeholder?: string; onOk: (v: string) => void; onClose: () => void }) {
  const [v, setV] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { ref.current?.select(); }, []);
  const ok = () => { if (v.trim()) { onOk(v.trim()); onClose(); } };
  return (
    <Modal title={title} onClose={onClose}>
      <input ref={ref} autoFocus className="field" value={v} placeholder={placeholder} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === "Enter" && ok()} />
      <div className="modal-actions">
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" onClick={ok}>OK</button>
      </div>
    </Modal>
  );
}

export function Confirm({ title, text, ok, onOk, onClose }: { title: string; text: string; ok: string; onOk: () => void; onClose: () => void }) {
  return (
    <Modal title={title} onClose={onClose}>
      <p className="modal-text">{text}</p>
      <div className="modal-actions">
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn danger" onClick={() => { onOk(); onClose(); }}>{ok}</button>
      </div>
    </Modal>
  );
}

export type MenuItem = { label: string; onClick?: () => void; checked?: boolean; danger?: boolean; sub?: MenuItem[] } | "sep";

export function ContextMenu({ x, y, items, onClose }: { x: number; y: number; items: MenuItem[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x, y });
  useEffect(() => {
    const r = ref.current?.getBoundingClientRect();
    if (r) setPos({ x: Math.min(x, window.innerWidth - r.width - 8), y: Math.min(y, window.innerHeight - r.height - 8) });
    const close = () => onClose();
    window.addEventListener("mousedown", close);
    window.addEventListener("blur", close);
    window.addEventListener("keydown", close);
    return () => { window.removeEventListener("mousedown", close); window.removeEventListener("blur", close); window.removeEventListener("keydown", close); };
  }, [x, y, onClose]);
  const render = (list: MenuItem[]) => list.map((it, i) =>
    it === "sep" ? <div key={i} className="cm-sep" /> : (
      <div key={i} className={`cm-item${it.danger ? " danger" : ""}${it.sub ? " has-sub" : ""}`}
        onMouseDown={(e) => { e.stopPropagation(); if (it.onClick) { it.onClick(); onClose(); } }}>
        <span className="cm-check">{it.checked ? "✓" : ""}</span>
        <span className="cm-label">{it.label}</span>
        {it.sub && <span className="cm-arrow">›</span>}
        {it.sub && <div className="cm cm-sub">{it.sub.length ? render(it.sub) : <div className="cm-empty">No collections yet</div>}</div>}
      </div>
    ));
  return <div ref={ref} className="cm" style={{ left: pos.x, top: pos.y }} onMouseDown={(e) => e.stopPropagation()}>{render(items)}</div>;
}
