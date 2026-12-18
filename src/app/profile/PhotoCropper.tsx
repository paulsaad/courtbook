"use client";
import { useEffect, useRef, useState } from "react";
import { type Decoded, type Square, type View, clampView, drag, initialView, maxZoom, square, zoomTo } from "@/lib/playerPhoto/crop";
import { PHOTO_RULES, PHOTO_TEXT } from "./photoText";

/**
 * The crop step (photo UX, 18 Dec): the chosen photo in a square window with the profile circle marked, moved by drag
 * (mouse, finger or arrow keys) and zoomed by the slider, a pinch, the wheel or +/-. One line of rules and Save/Cancel.
 * Nothing is sent from here: Save hands the chosen square back to ProfilePhoto, Cancel or Escape ends with nothing sent.
 */
export default function PhotoCropper({ photo, onSave, onCancel }: { photo: Decoded; onSave: (s: Square) => void; onCancel: () => void }) {
  const { width: w, height: h } = photo;
  const [view, setView] = useState<View>(() => initialView(w, h));
  const [rulesOpen, setRulesOpen] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const saveBtn = useRef<HTMLButtonElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const zMax = maxZoom(w, h);

  // draw the visible square (backing store at the screen's pixel density)
  useEffect(() => {
    const c = canvas.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    const css = c.clientWidth || 288;
    const px = Math.round(css * (typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1));
    if (c.width !== px) { c.width = px; c.height = px; }
    const s = square(w, h, view);
    ctx.imageSmoothingQuality = "high";
    ctx.clearRect(0, 0, px, px);
    ctx.drawImage(photo.source, s.sx, s.sy, s.side, s.side, 0, 0, px, px);
  }, [photo, view, w, h]);

  useEffect(() => { saveBtn.current?.focus(); }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onCancel(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onCancel]);

  const size = () => canvas.current?.clientWidth || 288;
  const dist = () => { const [a, b] = [...pointers.current.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };

  function down(e: React.PointerEvent) {
    canvas.current?.setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  }
  function move(e: React.PointerEvent) {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    if (pointers.current.size === 2) {
      const before = dist();
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const after = dist();
      if (before > 0) setView((v) => zoomTo(w, h, v, v.zoom * (after / before)));
      return;
    }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    setView((v) => drag(w, h, v, e.clientX - prev.x, e.clientY - prev.y, size()));
  }
  function up(e: React.PointerEvent) { pointers.current.delete(e.pointerId); }
  function key(e: React.KeyboardEvent) {
    const step = 12;
    const moves: Record<string, [number, number]> = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (moves[e.key]) { e.preventDefault(); setView((v) => drag(w, h, v, moves[e.key][0], moves[e.key][1], size())); }
    else if (e.key === "+" || e.key === "=") { e.preventDefault(); setView((v) => zoomTo(w, h, v, v.zoom * 1.1)); }
    else if (e.key === "-") { e.preventDefault(); setView((v) => zoomTo(w, h, v, v.zoom / 1.1)); }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center" onClick={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <section role="dialog" aria-modal="true" aria-label={PHOTO_TEXT.cropTitle} data-testid="photo-crop"
        className="flex w-full max-w-sm flex-col gap-3 rounded-t-2xl bg-white p-4 shadow-xl sm:rounded-2xl">
        <h2 className="text-base font-bold">{PHOTO_TEXT.cropTitle}</h2>
        <div className="relative mx-auto w-full max-w-[18rem] overflow-hidden rounded-xl bg-grid" style={{ aspectRatio: "1 / 1" }}>
          <canvas ref={canvas} tabIndex={0} role="img" aria-label={PHOTO_TEXT.cropArea}
            className="block h-full w-full cursor-grab touch-none select-none active:cursor-grabbing focus:outline-none focus-visible:ring-2 focus-visible:ring-action"
            onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key}
            onWheel={(e) => setView((v) => zoomTo(w, h, v, v.zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08)))} />
          {/* the profile circle: what other players will see */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0"
            style={{ background: "radial-gradient(circle at center, transparent 69.5%, rgba(0,0,0,0.45) 70.5%)" }} />
        </div>
        {zMax > 1 && (
          <input type="range" min={1} max={zMax} step={0.01} value={view.zoom} aria-label={PHOTO_TEXT.zoom}
            onChange={(e) => setView((v) => clampView(w, h, { ...v, zoom: Number(e.target.value) }))} className="w-full accent-action" />
        )}
        <p className="text-xs text-muted">
          {PHOTO_TEXT.rulesShort}{" "}
          <button type="button" className="underline" aria-expanded={rulesOpen} onClick={() => setRulesOpen((o) => !o)}>{PHOTO_TEXT.rulesLink}</button>.
        </p>
        {rulesOpen && (
          <div className="flex flex-col gap-1 rounded-lg bg-turf-soft/40 p-2 text-xs" data-testid="photo-rules">
            <p>{PHOTO_RULES.allowed}</p>
            <p>{PHOTO_RULES.forbidden}</p>
            <p className="text-muted">{PHOTO_RULES.checks}</p>
          </div>
        )}
        <div className="flex gap-2">
          <button ref={saveBtn} type="button" onClick={() => onSave(square(w, h, view))}
            className="flex-1 rounded-xl bg-action px-4 py-2 font-medium text-white">{PHOTO_TEXT.save}</button>
          <button type="button" onClick={onCancel} className="rounded-xl border border-grid px-4 py-2">{PHOTO_TEXT.cancel}</button>
        </div>
      </section>
    </div>
  );
}
