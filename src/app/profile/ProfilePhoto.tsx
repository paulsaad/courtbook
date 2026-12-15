"use client";
import { useRef, useState } from "react";
import { photoUrl } from "@/lib/playerPhoto/shared";
import { UPLOAD_MAX, shrinkForUpload } from "@/lib/playerPhoto/shrink";
import { createClient } from "@/lib/supabase/client";

/** Texts shared with the app (#194): keep them identical there. Paul, 5 Dec: no explanatory paragraph under the photo
 *  buttons (the one-time rules below are the only explanation, shown once). */
export const PHOTO_TEXT = {
  pending: "Waiting for approval. Other players see your current photo, or your initials, until then.",
  declined: "Your new photo wasn't approved. You can choose another one.",
};

/** #222: the one-time photo rules, shown before the first upload (proposal §5.5; wording pending legal review). The app
 *  shows the same text (Aux). Accepting is recorded on the server (accept_photo_rules), which refuses uploads without it. */
export const PHOTO_RULES = {
  title: "Photo rules",
  allowed: "Your profile photo can be almost anything: you, your sport, your team's logo, a pet, a landscape, a car or a cartoon. Normal sportswear and swimwear are fine.",
  forbidden: "Not allowed: nudity or sexually explicit material, graphic violence, hateful content or symbols, and political propaganda or political party symbols.",
  checks: "Photos are checked automatically, but the check can't catch everything. Other players can report a photo, and we remove photos that break these rules.",
  agree: "I agree",
};

/**
 * The profile header picture, with Add / Change / Remove. Same circle as before; a photo, when there is one, fills it.
 *
 * 0111 (pre-approval): a new photo waits for a photo moderator. While it waits the owner sees it here, marked as
 * waiting (from /api/player-photo/pending: the owner's own only); everyone else keeps seeing the approved photo, or
 * initials. "Not approved" is shown only for the declined version: a new upload or a removal clears it.
 * Before 0111 the server answers without "state" and the photo is public at once, as before.
 */
/** Uploads are open only when this deployment says so (`NEXT_PUBLIC_PHOTO_UPLOADS=on`, set at photo activation together
 *  with the database's `photo_uploads_paused = off`). Unset: the page states that photos are not available yet. */
export const PHOTO_UPLOADS_OPEN = process.env.NEXT_PUBLIC_PHOTO_UPLOADS === "on";
export const PHOTO_UNAVAILABLE = "Profile photos are not available yet.";

export default function ProfilePhoto({ userId, initials, approved: approved0, pending: pending0 = null, declined: declined0 = null }:
  { userId: string; initials: string; approved: number | null; pending?: number | null; declined?: number | null }) {
  const [approved, setApproved] = useState(approved0);
  const [pending, setPending] = useState(pending0);
  const [declined, setDeclined] = useState(declined0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rules, setRules] = useState<"unknown" | "accepted" | "show">("unknown");
  const input = useRef<HTMLInputElement>(null);

  /** Add or Change: the rules first, once (asked from the server; the server checks again at upload). */
  async function choose() {
    setError(null);
    if (rules === "accepted") { input.current?.click(); return; }
    const { data, error: e } = await createClient().rpc("photo_rules_accepted");
    if (!e && data === true) { setRules("accepted"); input.current?.click(); return; }
    setRules("show");
  }

  async function agree() {
    setBusy(true);
    const { error: e } = await createClient().rpc("accept_photo_rules");
    setBusy(false);
    if (e) { setError("Couldn't save that. Check your connection and try again."); return; }
    setRules("accepted");
    input.current?.click();
  }

  async function upload(file: File) {
    setError(null);
    setBusy(true);
    try {
      const small = await shrinkForUpload(file);
      if (small.size > UPLOAD_MAX) { setError("That photo is too large. Please pick a smaller one."); return; }
      const body = new FormData();
      body.append("file", small, "photo.jpg");
      const res = await fetch("/api/player-photo", { method: "POST", body });
      const json = await res.json().catch(() => ({}));
      if (res.status === 413) { setError("That photo is too large. Please pick a smaller one."); return; }
      if (res.status === 403 && json.error === "Please accept the photo rules first.") { setRules("show"); return; }
      if (!res.ok) { setError(json.error ?? "Your photo could not be saved. Please try again."); return; }
      setDeclined(null);
      if (json.state === "pending") setPending(json.version);
      else setApproved(json.version);                          // a server before 0111: public at once
    } catch {
      setError("No connection. Your photo was not changed.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  async function remove() {
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/player-photo", { method: "DELETE" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { setError(json.error ?? "Your photo could not be removed. Please try again."); return; }
      setApproved(null); setPending(null); setDeclined(null);
    } catch {
      setError("No connection. Your photo was not changed.");
    } finally {
      setBusy(false);
    }
  }

  const ring = "h-28 w-28 rounded-full border-4 border-white shadow-[0_0_0_1px_#e1e7e4]";
  const has = approved != null || pending != null;
  return (
    <div className="flex flex-col items-center gap-2">
      {pending != null ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`/api/player-photo/pending?v=${pending}`} alt="Your new photo, waiting for approval" width={112} height={112} className={`${ring} bg-grid object-cover opacity-80`} />
      ) : approved != null ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photoUrl(userId, approved)} alt="Your photo" width={112} height={112} className={`${ring} bg-grid object-cover`} />
      ) : (
        <span className={`${ring} flex items-center justify-center bg-turf-soft text-[40px] font-semibold text-turf-ink`} aria-hidden="true">{initials}</span>
      )}
      {pending != null && <p role="status" className="text-center text-sm font-medium text-ink">{PHOTO_TEXT.pending}</p>}
      {pending == null && declined != null && <p role="status" className="text-center text-sm font-medium text-cedar">{PHOTO_TEXT.declined}</p>}
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); }} />
      {/* 0.9.0 (Paul, 13 Dec): while uploads are switched off the page says so instead of offering a button that can
          only fail. Switched on together with the database setting when photo activation is authorized. */}
      {!PHOTO_UPLOADS_OPEN && !has && <p role="status" className="text-center text-sm text-muted" data-testid="photo-unavailable">{PHOTO_UNAVAILABLE}</p>}
      <div className="flex gap-2">
        {PHOTO_UPLOADS_OPEN && (
          <button type="button" disabled={busy} onClick={() => void choose()} className="chip">
            {busy ? "Saving…" : has ? "Change photo" : "Add a photo"}
          </button>
        )}
        {has && <button type="button" disabled={busy} onClick={() => void remove()} className="chip text-cedar">Remove</button>}
      </div>
      {rules === "show" && (
        <section role="dialog" aria-label={PHOTO_RULES.title} className="card flex max-w-sm flex-col gap-2 p-4 text-sm">
          <h2 className="font-bold">{PHOTO_RULES.title}</h2>
          <p>{PHOTO_RULES.allowed}</p>
          <p>{PHOTO_RULES.forbidden}</p>
          <p className="text-muted">{PHOTO_RULES.checks}</p>
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => void agree()} className="rounded-xl bg-action px-4 py-2 font-medium text-white disabled:opacity-50">{PHOTO_RULES.agree}</button>
            <button type="button" disabled={busy} onClick={() => setRules("unknown")} className="rounded-xl border border-grid px-4 py-2">Not now</button>
          </div>
        </section>
      )}
      {error && <p role="alert" className="text-center text-sm text-cedar">{error}</p>}
    </div>
  );
}
