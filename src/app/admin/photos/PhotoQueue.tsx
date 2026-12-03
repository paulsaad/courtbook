"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatInTimeZone } from "date-fns-tz";
import { createClient } from "@/lib/supabase/client";

export type QueueItem = { profile_id: string; version: number; uploaded_at: string; has_approved: boolean };

/**
 * The reasons the database accepts (0111). They describe the PICTURE only: MatchSlot does not verify identity, so no
 * reason says a photo shows someone other than the player (review of 8284ac8). The player is never told which one.
 */
export const DECLINE_REASONS: { code: string; label: string }[] = [
  { code: "not_a_portrait", label: "Not a photo of one person (object, animal, group, drawing, logo, screenshot or advert)" },
  { code: "inappropriate", label: "Inappropriate (nudity, violence, hate, offensive)" },
  { code: "poor_quality", label: "Too dark, blurred or small to see a face" },
  { code: "other", label: "Other" },
];

/** What each refusal means to a moderator. Anything else stays generic: database text is never shown. */
export function reviewErrorText(message: string | undefined): string {
  const m = message ?? "";
  if (m.includes("stale_version")) return "This photo has changed since the page loaded: the player replaced or removed it, or another moderator decided first. Nothing was changed.";
  if (m.includes("account_closed")) return "This account is suspended or being deleted, so its photo cannot be reviewed. Nothing was changed.";
  if (m.includes("forbidden")) return "Only photo moderators can do this, and never for their own photo.";
  return "Something went wrong. Refresh and try again.";
}

export default function PhotoQueue({ items }: { items: QueueItem[] }) {
  if (items.length === 0) return <p className="rounded-2xl border border-grid bg-white p-4 text-muted">No photos are waiting.</p>;
  return (
    <>
      <p className="text-sm text-muted">
        Approve a clear, appropriate photo of one person. You are judging the picture, not who it shows: MatchSlot cannot
        verify identity, so do not decline because you think it is someone else (impersonation comes through reports).
        Until you approve, other players keep seeing the previous photo or initials. The player is told the result, never
        the reason or who decided.
      </p>
      <ul className="flex flex-col gap-3">
        {items.map((i) => <Item key={`${i.profile_id}:${i.version}`} item={i} />)}
      </ul>
    </>
  );
}

function Item({ item }: { item: QueueItem }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  // Approve only once THIS version's image has loaded (review of 8284ac8, point 2): a moderator must never publish a
  // picture they could not see. Both facts are recorded WITH the version they belong to, so a new version starts
  // unseen without any reset.
  const [shown, setShown] = useState<number | null>(null);
  const [failed, setFailed] = useState<number | null>(null);
  const seen = shown === item.version && failed !== item.version;
  const broken = failed === item.version;
  // an image already loaded before React attached onLoad (server-rendered page, cached image)
  const imgRef = (el: HTMLImageElement | null) => { if (el && el.complete && el.naturalWidth > 0 && shown !== item.version) setShown(item.version); };

  // two literal calls, so the stage-compatibility check reads their names and arguments
  async function decide(approve: boolean) {
    setBusy(true); setError(null);
    const db = createClient();
    const { error: e } = approve
      ? await db.rpc("approve_player_photo", { p_profile: item.profile_id, p_version: item.version })
      : await db.rpc("decline_player_photo", { p_profile: item.profile_id, p_version: item.version, p_reason: reason });
    setBusy(false);
    if (e) { setError(reviewErrorText(e.message)); return; }
    setDone(approve ? "Approved. Other players in their games can now see it." : "Declined. The player can choose another photo.");
    router.refresh();
  }

  return (
    <li className="flex gap-4 rounded-2xl border border-grid bg-white p-4">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img ref={imgRef} src={`/api/admin/photo-review/${item.profile_id}/${item.version}`} alt="Photo waiting for review" width={128} height={128}
        className="h-32 w-32 shrink-0 rounded-xl bg-grid object-cover" referrerPolicy="no-referrer"
        onLoad={() => setShown(item.version)} onError={() => setFailed(item.version)} />
      <div className="flex min-w-0 flex-1 flex-col gap-2 text-sm">
        <div className="text-muted">
          Uploaded {formatInTimeZone(new Date(item.uploaded_at), "Asia/Beirut", "d MMM, HH:mm")} ·{" "}
          {item.has_approved ? "replaces an approved photo" : "first photo"}
        </div>
        {done ? <p role="status" className="font-medium">{done}</p> : (
          <>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy || !seen} onClick={() => void decide(true)} className="rounded-xl bg-turf px-3 py-2 font-semibold text-white">Approve</button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="sr-only" htmlFor={`reason-${item.profile_id}`}>Reason for declining</label>
              <select id={`reason-${item.profile_id}`} value={reason} onChange={(e) => setReason(e.target.value)} disabled={busy}
                className="rounded-xl border border-grid bg-white px-2 py-2">
                <option value="">Reason for declining…</option>
                {DECLINE_REASONS.map((r) => <option key={r.code} value={r.code}>{r.label}</option>)}
              </select>
              <button type="button" disabled={busy || !reason} onClick={() => void decide(false)} className="rounded-xl border border-grid bg-white px-3 py-2 text-cedar">Decline</button>
            </div>
          </>
        )}
        {broken && !done && <p role="alert" className="text-cedar">The photo could not be shown, so it cannot be approved. Reload the page; if it still fails, the player may have replaced or removed it.</p>}
        {error && <p role="alert" className="text-cedar">{error}</p>}
      </div>
    </li>
  );
}
