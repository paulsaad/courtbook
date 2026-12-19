"use client";
import { useEffect, useRef, useState } from "react";
import { photoUrl } from "@/lib/playerPhoto/shared";
import { announceMyPhoto } from "@/lib/playerPhoto/myPhotoEvent";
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

type Ok = { error: unknown };
const recordAgreement = (): Promise<boolean> =>
  Promise.resolve(createClient().rpc("accept_photo_rules") as PromiseLike<Ok>).then((r) => !r.error, () => false);

/**
 * The profile header picture (Paul's approved design, 18 Dec; the app's ProfilePhoto on aux/093-photo-ux 0aeffc7c).
 *
 * First photo (rules not agreed): two short lines above "Add photo", "Photo rules" opening the full rules in place.
 * The Add photo tap is the agreement: it records accept_photo_rules (once, idempotent on the server) and opens the file
 * picker in the same tap. The website cannot wait for the server before opening the picker (browsers open a picker only
 * inside the tap itself), so the two happen together, and the upload waits for the agreement: if it could not be
 * recorded, it is tried once more on Use photo, and if that fails nothing is sent ("Something went wrong. Try again.").
 * The server refuses an upload without it either way (rules_not_accepted), and its 403 brings the two lines back.
 *
 * Then crop → Use photo → "Saving…" with the current photo under a spinner → the new photo, from memory. Nothing is
 * said about the automatic check on success. A refusal shows the route's sentence as sent and changes nothing.
 * While saving or removing, every photo action waits. A late answer for a page that has gone, or for another account,
 * is dropped (the server binds every upload to the session that sent it).
 *
 * Legacy states (0111 pre-approval: pending, declined) are still shown if the server reports them.
 */
export default function ProfilePhoto({ userId, initials, approved: approved0, pending: pending0 = null, declined: declined0 = null, rulesAccepted = null }:
  { userId: string; initials: string; approved: number | null; pending?: number | null; declined?: number | null; rulesAccepted?: boolean | null }) {
  const [approved, setApproved] = useState(approved0);
  const [pending, setPending] = useState(pending0);
  const [declined, setDeclined] = useState(declined0);
  const [local, setLocal] = useState<string | null>(null);      // the photo just saved, shown from memory (no reload)
  const [busy, setBusy] = useState<null | "preparing" | "saving" | "removing">(null);
  const [error, setError] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);         // screen-reader only: "Photo saved." / "Photo removed."
  const [chosen, setChosen] = useState<Decoded | null>(null);
  const [agreed, setAgreed] = useState(rulesAccepted === true);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const agreement = useRef<Promise<boolean> | null>(rulesAccepted === true ? Promise.resolve(true) : null);
  const working = useRef(false);                                  // one save or removal at a time
  const alive = useRef(true);
  const owner = useRef(userId);
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => { owner.current = userId; }, [userId]);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => () => { if (local) URL.revokeObjectURL(local); }, [local]);
  /** Still the same page and the same account as when the work started. */
  const current = (who: string) => alive.current && owner.current === who;

  function choose() {
    if (working.current || busy) return;
    setError(null); setSaid(null); setConfirmRemove(false);
    if (!agreed) {
      // the tap is the agreement: recorded now, while the picker opens (the picker must open inside the tap)
      const who = userId;
      agreement.current = recordAgreement().then((ok) => { if (ok && current(who)) setAgreed(true); return ok; });
    }
    input.current?.click();
  }

  async function picked(file: File) {
    setBusy("preparing");
    const d = await decodePhoto(file);
    if (input.current) input.current.value = "";
    if (!alive.current) { d?.close(); return; }
    setBusy(null);
    if (!d) { setError(PHOTO_TEXT.notImage); return; }
    setChosen(d);
  }

  function closeCrop() {
    chosen?.close();
    setChosen(null);
    trigger.current?.focus();
  }

  async function save(s: Square) {
    const d = chosen;
    if (!d || working.current) return;
    working.current = true;
    const who = userId;
    setChosen(null);
    setBusy("saving");
    try {
      // the agreement first (recorded at the Add photo tap; once more if that did not reach the server), with the encode
      const agree = (agreement.current ?? Promise.resolve(false)).then((ok) => ok || recordAgreement());
      const [blob, ok] = await Promise.all([encodeSquare(d, s), agree]);
      d.close();
      if (!current(who)) return;
      if (!ok) { setError(PHOTO_TEXT.rulesFailed); return; }
      agreement.current = Promise.resolve(true);
      setAgreed(true);
      if (!blob) { setError(PHOTO_TEXT.notImage); return; }
      if (blob.size > UPLOAD_MAX) { setError(PHOTO_TEXT.tooLarge); return; }
      const body = new FormData();
      body.append("file", blob, "photo.jpg");
      const res = await fetch("/api/player-photo", { method: "POST", body });
      const json = await res.json().catch(() => ({}));
      if (!current(who)) return;
      if (res.status === 413) { setError(PHOTO_TEXT.tooLarge); return; }
      if (!res.ok) {
        if (json.code === "rules_not_accepted") { agreement.current = null; setAgreed(false); return; }   // the two lines again
        setError(typeof json.error === "string" ? json.error : PHOTO_TEXT.failed);
        return;
      }
      setDeclined(null);
      if (json.state === "pending") setPending(json.version);
      else { setApproved(json.version); setPending(null); setLocal(URL.createObjectURL(blob)); setSaid(PHOTO_TEXT.saved); announceMyPhoto({ userId: who, version: json.version }); }
    } catch {
      if (current(who)) setError(PHOTO_TEXT.offline);
    } finally {
      working.current = false;
      if (alive.current) { setBusy(null); trigger.current?.focus(); }
    }
  }

  async function remove() {
    if (working.current) return;
    working.current = true;
    const who = userId;
    setConfirmRemove(false); setError(null); setSaid(null);
    setBusy("removing");
    try {
      const res = await fetch("/api/player-photo", { method: "DELETE" });
      const json = await res.json().catch(() => ({}));
      if (!current(who)) return;
      if (!res.ok) { setError(typeof json.error === "string" ? json.error : PHOTO_TEXT.removeFailed); return; }
      setApproved(null); setPending(null); setDeclined(null); setLocal(null); setSaid(PHOTO_TEXT.removed); announceMyPhoto({ userId: who, version: null });
    } catch {
      if (current(who)) setError(PHOTO_TEXT.offline);
    } finally {
      working.current = false;
      if (alive.current) setBusy(null);
    }
  }

  const ring = "h-28 w-28 rounded-full border-4 border-white shadow-[0_0_0_1px_#e1e7e4]";
  const has = approved != null || pending != null;
  const shown = pending == null && local ? local : null;
  const first = PHOTO_UPLOADS_OPEN && !agreed;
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
        {(busy === "saving" || busy === "preparing") && (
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
      {first && (
        <div className="flex max-w-xs flex-col items-center gap-1 text-center text-sm text-muted" data-testid="photo-first">
          <span>{PHOTO_TEXT.firstLine}</span>
          <span>
            {PHOTO_TEXT.consentLead}
            <button type="button" className="font-medium text-action underline" aria-expanded={rulesOpen} onClick={() => setRulesOpen((o) => !o)}>{PHOTO_TEXT.fullRules}</button>.
          </span>
          {rulesOpen && (
            <span className="mt-1 flex flex-col gap-1 rounded-lg bg-turf-soft/40 p-2 text-left text-xs text-ink" data-testid="photo-rules">
              <span>{PHOTO_RULES.allowed}</span>
              <span>{PHOTO_RULES.forbidden}</span>
              <span className="text-muted">{PHOTO_RULES.checks}</span>
            </span>
          )}
        </div>
      )}
      <div className="flex gap-2">
        {PHOTO_UPLOADS_OPEN && (
          <button ref={trigger} type="button" disabled={busy != null} onClick={choose} className="chip">
            {busy === "saving" ? PHOTO_TEXT.saving : has ? PHOTO_TEXT.change : PHOTO_TEXT.add}
          </button>
        )}
        {has && (
          <button type="button" disabled={busy != null} onClick={() => setConfirmRemove(true)} className="chip text-cedar">
            {busy === "removing" ? PHOTO_TEXT.removing : PHOTO_TEXT.remove}
          </button>
        )}
      </div>
      {confirmRemove && (
        <div role="group" aria-label={PHOTO_TEXT.removeTitle} className="card flex max-w-xs flex-col gap-2 p-3 text-center text-sm" data-testid="photo-remove-confirm">
          <p className="font-semibold">{PHOTO_TEXT.removeTitle}</p>
          <p className="text-muted">{PHOTO_TEXT.removeBody}</p>
          <div className="flex justify-center gap-2">
            <button type="button" onClick={() => void remove()} className="rounded-xl bg-cedar px-4 py-2 font-medium text-white">{PHOTO_TEXT.removeConfirm}</button>
            <button type="button" onClick={() => setConfirmRemove(false)} className="rounded-xl border border-grid px-4 py-2">{PHOTO_TEXT.cancel}</button>
          </div>
        </div>
      )}
      {said && <span role="status" className="sr-only">{said}</span>}
      {error && <p role="alert" className="max-w-xs text-center text-sm text-cedar">{error}</p>}
      {chosen && <PhotoCropper photo={chosen} onSave={(s) => void save(s)} onCancel={closeCrop} />}
    </div>
  );
}
