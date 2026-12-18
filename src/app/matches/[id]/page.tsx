import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { playerGatePath } from "@/lib/playerGate";
import { createClient } from "@/lib/supabase/server";
import { allLoaded, loaded } from "@/lib/load";
import { isMalformedId } from "@/lib/ids";
import { nowMs } from "@/lib/time";
import MatchActions from "./MatchActions";
import MatchChat from "./MatchChat";
import { SeenProvider, SeenZone } from "@/components/seen/Seen";
import { gameNoticeZones } from "@/lib/seen/readRules";
import { loadThread } from "@/lib/chatRead";
import { CHAT_VIEW } from "@/lib/conversations";
import { type MatchRow } from "@/components/MatchBoard";
import { GameHero } from "@/components/GameHero";
import ReportAction from "@/components/ReportAction";
import Avatar from "@/components/Avatar";
import PhotoReport from "./PhotoReport";
import { photoUrl } from "@/lib/playerPhoto/shared";

export default async function MatchPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams?: Promise<{ view?: string | string[] }> }) {
  const { id } = await params;
  const chatView = (await searchParams)?.view === CHAT_VIEW;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=/matches/${id}`);
  // approved onboarding (4 Dec): viewing a game needs no name; joining does (MatchActions asks for it then)
  const gate = await playerGatePath(supabase, user.id, `/matches/${id}`, "this game", { requireName: false });
  if (gate) redirect(gate);
  const found = await loadMatch(supabase, id);
  if (!found) notFound();
  const m = found.m;
  const tz: string = found.tz
    ?? loaded(await supabase.from("clubs").select("timezone").eq("id", m.club_id).single(), "this game").data?.timezone
    ?? "Asia/Beirut";
  const member = m.i_organize || m.my_status === "accepted";
  // finished means the match has ended, not merely started (same rule as hide_match)
  const endsAt = m.end_at ? new Date(m.end_at).getTime() : new Date(m.start_at).getTime() + 3 * 60 * 60 * 1000;
  const finished = endsAt < nowMs();
  // the thread with its sequence numbers (0121), or the old list before 0121; a failed read stops the page (W1)
  const thread = member ? await loadThread(supabase as never, id) : { rows: [], numbered: false };
  const [{ data: people }, { data: msgs }, { data: hidden }, { data: sportRow }, { data: me }] = allLoaded(await Promise.all([
    supabase.rpc("match_participants", { p_match: id }),
    Promise.resolve(thread.rows ? { data: thread.rows, error: null } : { data: null, error: { message: "the conversation" } }),
      supabase.rpc("match_is_hidden", { p_match: id }),
    supabase.from("sports").select("name_en").eq("code", m.sport).maybeSingle(),   // the catalogue's name, even if since deactivated
    supabase.from("profiles").select("name").eq("id", user.id).maybeSingle(),
  ]), "this game");
  // 0.8.0 read rules (plan §2.2, §2.4): rendering this page marks NOTHING. It only reads this game's unread non-chat
  // notices (exact versions), and each is marked by the browser once the content it is about has been on screen
  // (SeenZone): a join request by its requester's row, a status change by the header, and so on. A failed read only
  // means nothing can be marked on this visit; it never stops the page.
  const unreadRes = await supabase.from("notifications").select("id, rev, kind, actor_id").eq("profile_id", user.id).eq("match_id", id)
    .neq("kind", "match_message").is("read_at", null).then((r) => r, () => ({ data: null, error: true }));
  // Opened as a CHAT (from Messages: ?view=chat), the page marks none of the game's notices, even when seen (review of
  // #285, finding 7: the Bell and Messages stay independent).
  const seenZones = chatView ? {} : gameNoticeZones(unreadRes.error ? [] : unreadRes.data);
  // Photos are optional and must never stop the page: before the photo schema exists this call fails, and the list
  // stays exactly as it was (no avatars at all). Once it exists, a player without a visible photo shows initials.
  const { data: photoRows, error: photoError } = await supabase.rpc("match_photo_versions", { p_match: id }).then((r) => r, () => ({ data: null, error: true }));
  const avatars = !photoError;
  const photoOf = new Map(((photoRows ?? []) as { profile_id: string; version: number }[]).map((r) => [r.profile_id, photoUrl(r.profile_id, r.version)]));
  const participants = (people ?? []) as { profile_id: string; name: string | null; level: number | null; level_legacy: string | null; is_organizer: boolean; status: string }[];
  const accepted = participants.filter((p) => p.status === "accepted");

  return (
    <SeenProvider userId={user.id} readVia="web-game" byZone={seenZones}>
    <main className="mx-auto flex min-h-screen max-w-md md:max-w-2xl lg:max-w-[720px] flex-col gap-5 p-5 pb-24">
      <div className="flex justify-between text-sm"><Link href="/play" className="text-muted">‹ Find a game</Link><Link href={`/club/${m.club_slug}/matches`} className="font-semibold text-turf">Club games ›</Link></div>
      <h1 className="sr-only">Game</h1>
      <GameHero m={m} tz={tz} sportName={(sportRow as { name_en?: string } | null)?.name_en} seen />
      <SeenZone as="section" zones={["players"]} className="rounded-2xl border border-grid bg-white p-4">
        <h2 className="mb-2 font-medium">Players {m.joined + 1}/{m.players_needed + 1}</h2>
        {accepted.length > 0 ? (
          <ul className="divide-y divide-grid text-sm">
            {accepted.map((p) => <li key={p.profile_id} className="flex items-center justify-between gap-2 py-2"><span className="flex items-center gap-2">{avatars && <Avatar name={p.name} src={photoOf.get(p.profile_id) ?? null} size={28} />}{p.name ?? "Player"}{p.is_organizer ? " · organiser" : ""}{avatars && p.profile_id !== user.id && photoOf.has(p.profile_id) && <PhotoReport profileId={p.profile_id} name={p.name} />}</span><span className="text-muted">
              {p.level != null ? `Level ${p.level}`
                : p.profile_id === user.id
                  ? <Link href="/profile" className="text-action underline">Level not set: set yours</Link>
                  : "Level not set"}
            </span></li>)}
          </ul>
        ) : (
          <p className="text-sm text-muted">{m.join_mode === "approval" ? "Ask to join; the organiser approves." : "Join to see who's playing."}</p>
        )}
      </SeenZone>
      <MatchActions m={m} participants={participants} hasName={!!(me as { name?: string | null } | null)?.name} />
      {/* as the app (M3-S): anyone who can see the game may report it, except its organiser (A+: a visible row) */}
      {!m.i_organize && <ReportAction target={{ kind: "game", id }} />}
      {member && m.status !== "cancelled" && <div id="chat" className="scroll-mt-24"><MatchChat photos={avatars ? Object.fromEntries(photoOf) : undefined} matchId={id} meId={user.id} tz={tz} finished={finished} hidden={!!hidden} hasName={!!(me as { name?: string | null } | null)?.name} initial={(msgs ?? []) as { id: string; profile_id: string; name: string | null; body: string; created_at: string; deleted?: boolean }[]} /></div>}
    </main>
    </SeenProvider>
  );
}

type Supa = Awaited<ReturnType<typeof createClient>>;
type DetailRow = Omit<MatchRow, "pending" | "organizer_id"> & { pending: number | null; organizer_id: string | null; club_timezone: string | null };

// One game, whatever its state: match_detail (migration 0067) shows a game to its organiser and
// players after it starts too, where match_board (future games only) made this page 404. Until 0067
// is on the database the function does not exist (PostgREST PGRST202) and the page falls back to
// the board, exactly as before.
async function loadMatch(supabase: Supa, id: string): Promise<{ m: MatchRow; tz: string | null } | null> {
  const detail = await supabase.rpc("match_detail", { p_match: id });
  if (isMalformedId(detail.error)) return null;   // a malformed id names no game: Not found (as #78)
  if (!detail.error) {
    const d = ((detail.data ?? []) as DetailRow[])[0];
    if (!d) return null;
    return { m: { ...d, pending: d.pending ?? 0, organizer_id: d.organizer_id ?? "" }, tz: d.club_timezone };
  }
  if (detail.error.code !== "PGRST202") loaded(detail, "this game");   // throws: a failed read, not "no game"
  const { data: rows } = loaded(await supabase.rpc("match_board", { p_club: null, p_days: 60 }), "this game");
  const m = ((rows ?? []) as MatchRow[]).find((x) => x.match_id === id);
  return m ? { m, tz: null } : null;
}
