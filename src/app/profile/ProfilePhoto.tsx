"use client";
import { useEffect, useRef, useState } from "react";
import { photoUrl } from "@/lib/playerPhoto/shared";
import { type Decoded, type Square, decodePhoto, encodeSquare } from "@/lib/playerPhoto/crop";
import { UPLOAD_MAX } from "@/lib/playerPhoto/shrink";
import { createClient } from "@/lib/supabase/client";
import PhotoCropper from "./PhotoCropper";
import { PHOTO_RULES, PHOTO_TEXT } from "./photoText";

export { PHOTO_RULES, PHOTO_TEXT };

/** Uploads are open only when this deployment says so (`NEXT_PUBLIC_PHOTO_UPLOADS=on`, set at photo activation together
 *  with the database's `photo_uploads_paused = off`). Unset: the page states that photos are not available yet. */
export const PHOTO_UPLOADS_OPEN = process.env.NEXT_PUBLIC_PHOTO_UPLOADS === "on";
export const PHOTO_UNAVAILABLE = "Profile photos are not available yet.";

/**
 * The profile header picture, with Add / Change / Remove.
 *
 * Photo UX (18 Dec, Paul): choose → crop → save. Add/Change opens the file picker at once (still inside the tap, so
 * every browser allows it; no request first). The crop step shows the photo, one line of rules and Save/Cancel. Save
 * closes it and the current photo stays in place, with a spinner, until the server has answered: the new photo
 * replaces it only when it is published. A refusal (screening, pause, limits) shows the server's sentence and changes
 * nothing. The automatic screening runs on the server on Save and is not announced here.
 *
 * Unchanged controls, all on the server: rules agreement (recorded on Save by accept_photo_rules, idempotent; the
 * upload is refused without it), per-account and daily limits, the uploads pause, decode and re-encode, screening.
 *
 * Legacy states (0111 pre-approval: pending, declined) are still shown if the server reports them.
 */
export default function ProfilePhoto({ userId, initials, approved: approved0, pending: pending0 = null, declined: declined0 = null }:
  { userId: string; initials: string; approved: number | null; pending?: number | null; declined?: number | null }) {
  const [approved, setApproved] = useState(approved0);
  const [pending, setPending] = useState(pending0);
  const [declined, setDeclined] = useState(declined0);
  const [local, setLocal] = useState<string | null>(null);      // the photo just saved, shown from memory (no reload)
  const [busy, setBusy] = useState<null | "preparing" | "saving" | "removing">(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [chosen, setChosen] = useState<Decoded | null>(null);
  const rulesAgreed = useRef(false);                              // agreed on the server during this visit
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => () => { if (local) URL.revokeObjectURL(local); }, [local]);

  function choose() {
    setError(null);
    setSaved(false);
    input.current?.click();
  }

  async function picked(file: File) {
    setBusy("preparing");
    const d = await decodePhoto(file);
    setBusy(null);
    if (input.current) input.current.value = "";
    if (!d) { setError(PHOTO_TEXT.unreadable); return; }
    setChosen(d);
  }

  function closeCrop() {
    chosen?.close();
    setChosen(null);
    trigger.current?.focus();
  }

  async function save(s: Square) {
    const d = chosen;
    if (!d) return;
    setChosen(null);
    setBusy("saving");
    try {
      // the agreement goes with the first Save of a visit, at the same time as the encode (no added wait)
      const agree = rulesAgreed.current ? Promise.resolve(true)
        : Promise.resolve(createClient().rpc("accept_photo_rules")).then((r) => !r.error, () => false);
      const [blob, agreed] = await Promise.all([encodeSquare(d, s), agree]);
      d.close();
      if (agreed) rulesAgreed.current = true;
      if (!blob) { setError(PHOTO_TEXT.prepareFailed); return; }
      if (blob.size > UPLOAD_MAX) { setError(PHOTO_TEXT.tooLarge); return; }
      const body = new FormData();
      body.append("file", blob, "photo.jpg");
      const res = await fetch("/api/player-photo", { method: "POST", body });
      const json = await res.json().catch(() => ({}));
      if (res.status === 413) { setError(PHOTO_TEXT.tooLarge); return; }
      if (!res.ok) {
        if (json.code === "rules_not_accepted") rulesAgreed.current = false;
        setError(json.code === "rules_not_accepted" ? PHOTO_TEXT.failed : json.error ?? PHOTO_TEXT.failed);
        return;
      }
      setDeclined(null);
      if (json.state === "pending") setPending(json.version);
      else { setApproved(json.version); setPending(null); setLocal(URL.createObjectURL(blob)); setSaved(true); }
    } catch {
      setError(PHOTO_TEXT.offline);
    } finally {
      setBusy(null);
      trigger.current?.focus();
    }
  }

  async function remove() {
    setError(null);
    setSaved(false);
    setBusy("removing");
    try {
      const res = await fetch("/api/player-photo", { method: "DELETE" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { setError(json.error ?? PHOTO_TEXT.removeFailed); return; }
      setApproved(null); setPending(null); setDeclined(null); setLocal(null);
    } catch {
      setError(PHOTO_TEXT.offline);
    } finally {
      setBusy(null);
    }
  }

  const ring = "h-28 w-28 rounded-full border-4 border-white shadow-[0_0_0_1px_#e1e7e4]";
  const has = approved != null || pending != null;
  const shown = pending == null && local ? local : null;
  return (
    <div className="flex flex-col items-center gap-2">
      <div className="relative" aria-busy={busy != null}>
        {pending != null ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`/api/player-photo/pending?v=${pending}`} alt="Your new photo, waiting for approval" width={112} height={112} className={`${ring} bg-grid object-cover opacity-80`} />
        ) : shown ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={shown} alt="Your photo" width={112} height={112} className={`${ring} bg-grid object-cover`} data-version={approved ?? undefined} />
        ) : approved != null ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photoUrl(userId, approved)} alt="Your photo" width={112} height={112} className={`${ring} bg-grid object-cover`} />
        ) : (
          <span className={`${ring} flex items-center justify-center bg-turf-soft text-[40px] font-semibold text-turf-ink`} aria-hidden="true">{initials}</span>
        )}
        {busy && busy !== "removing" && (
          <span className="absolute inset-0 flex items-center justify-center rounded-full bg-white/60" data-testid="photo-spinner">
            <span className="h-8 w-8 animate-spin rounded-full border-4 border-turf-soft border-t-action motion-reduce:animate-none" />
          </span>
        )}
      </div>
      {pending != null && <p role="status" className="text-center text-sm font-medium text-ink">{PHOTO_TEXT.pending}</p>}
      {pending == null && declined != null && <p role="status" className="text-center text-sm font-medium text-cedar">{PHOTO_TEXT.declined}</p>}
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) void picked(f); }} />
      {/* 0.9.0 (Paul, 13 Dec): while uploads are switched off the page says so instead of offering a button that can
          only fail. Switched on together with the database setting when photo activation is authorized. */}
      {!PHOTO_UPLOADS_OPEN && !has && <p role="status" className="text-center text-sm text-muted" data-testid="photo-unavailable">{PHOTO_UNAVAILABLE}</p>}
      <div className="flex gap-2">
        {PHOTO_UPLOADS_OPEN && (
          <button ref={trigger} type="button" disabled={busy != null} onClick={choose} className="chip">
            {busy === "saving" ? PHOTO_TEXT.saving : has ? "Change photo" : "Add a photo"}
          </button>
        )}
        {has && <button type="button" disabled={busy != null} onClick={() => void remove()} className="chip text-cedar">Remove</button>}
      </div>
      {saved && <span role="status" className="sr-only">{PHOTO_TEXT.saved}</span>}
      {error && <p role="alert" className="max-w-xs text-center text-sm text-cedar">{error}</p>}
      {chosen && <PhotoCropper photo={chosen} onSave={(s) => void save(s)} onCancel={closeCrop} />}
    </div>
  );
}
