"use client";
import { useRef, useState } from "react";
import { photoUrl } from "@/lib/playerPhoto/shared";
import { UPLOAD_MAX, shrinkForUpload } from "@/lib/playerPhoto/shrink";

/** Texts shared with the app (#194): keep them identical there. */
export const PHOTO_TEXT = {
  pending: "Waiting for approval. Other players see your current photo, or your initials, until then.",
  declined: "Your new photo wasn't approved. You can choose another one.",
  about: "Optional. New photos are checked by our team first. Only you and the players in your games can see your photo.",
};

/**
 * The profile header picture, with Add / Change / Remove. Same circle as before; a photo, when there is one, fills it.
 *
 * 0111 (pre-approval): a new photo waits for a photo moderator. While it waits the owner sees it here, marked as
 * waiting (from /api/player-photo/pending: the owner's own only); everyone else keeps seeing the approved photo, or
 * initials. "Not approved" is shown only for the declined version: a new upload or a removal clears it.
 * Before 0111 the server answers without "state" and the photo is public at once, as before.
 */
export default function ProfilePhoto({ userId, initials, approved: approved0, pending: pending0 = null, declined: declined0 = null }:
  { userId: string; initials: string; approved: number | null; pending?: number | null; declined?: number | null }) {
  const [approved, setApproved] = useState(approved0);
  const [pending, setPending] = useState(pending0);
  const [declined, setDeclined] = useState(declined0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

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

  const ring = "h-28 w-28 rounded-full border-4 border-white shadow-[0_0_0_1px_#e6e8e5]";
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
        <span className={`${ring} flex items-center justify-center bg-turf text-[40px] font-extrabold text-white`} aria-hidden="true">{initials}</span>
      )}
      {pending != null && <p role="status" className="text-center text-sm font-medium text-ink">{PHOTO_TEXT.pending}</p>}
      {pending == null && declined != null && <p role="status" className="text-center text-sm font-medium text-cedar">{PHOTO_TEXT.declined}</p>}
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); }} />
      <div className="flex gap-2">
        <button type="button" disabled={busy} onClick={() => input.current?.click()} className="chip">
          {busy ? "Saving…" : has ? "Change photo" : "Add a photo"}
        </button>
        {has && <button type="button" disabled={busy} onClick={() => void remove()} className="chip text-cedar">Remove</button>}
      </div>
      <p className="text-center text-xs text-muted">{PHOTO_TEXT.about}</p>
      {error && <p role="alert" className="text-center text-sm text-cedar">{error}</p>}
    </div>
  );
}
