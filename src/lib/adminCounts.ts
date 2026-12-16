/**
 * D9 (Paul's staging test, 6 Dec; approved): the admin dashboard's count badges. Each count is read on its own; a count
 * that cannot be read is null and hides ONLY that badge (never "0", never the dashboard). Counts only: no names.
 */
import { photoBacklog, type Backlog } from "./photoBacklog";

export type AdminCounts = { reports: number | null; photos: Backlog | null; deletions: number | null; notices: number | null; applications?: number | null };
type Res = { data: unknown; error: unknown };
type Client = { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<Res> };

async function count(p: PromiseLike<Res>): Promise<number | null> {
  try { const r = await p; return r.error || !Array.isArray(r.data) ? null : r.data.length; } catch { return null; }
}

export async function readAdminCounts(supabase: Client, nowMs: number): Promise<AdminCounts> {
  const photos = (async (): Promise<Backlog | null> => {
    try {
      const mod = await supabase.rpc("is_photo_moderator");
      if (mod.error || mod.data !== true) return null;   // not a photo moderator (or before 0101): no badge
      const q = await supabase.rpc("photo_review_queue");
      return q.error || !Array.isArray(q.data) ? null : photoBacklog(q.data as { uploaded_at: string }[], nowMs);
    } catch { return null; }
  })();
  const [reports, deletions, notices, backlog, applications] = await Promise.all([
    count(supabase.rpc("admin_reports", { p_status: "open" })),
    count(supabase.rpc("admin_account_deletions")),
    count(supabase.rpc("escalated_notices")),
    photos,
    count(supabase.rpc("admin_club_applications", { p_status: "submitted" })),   // 0150: club applications to review
  ]);
  return { reports, photos: backlog, deletions, notices, applications };
}
