import { classify, type WalkIn } from "./walkIn";
import { CUSTOMER_PAGE, LEDGER_PAGE, type DeskSource, type Read } from "./source";
import { looksLikePhone, phoneDigits, phoneMatches, phoneQuery } from "./phone";
import type { RawAnswer } from "./payments";
import type { CashSession, Customer, DeskBlock, DeskBooking, DeskClub, DeskCourt, Invitation, Membership, Method, MoneyRow, Overview, PeriodRow, Rank, StaffMember, UsageReport } from "./types";
import type { DeskMark } from "./types";
import type { HoursRow } from "./calendar";
import { minutes as hmMin, type DateRule, type OutsideRow, type SeriesRow } from "./hours";

/**
 * SAMPLE DATA — a synthetic stand-in for the club database functions, for review, screenshots and tests. It is
 * labelled on every screen ("Sample data"), offered only in test builds, and never talks to a server.
 *
 * It behaves like the server where that matters for the desk: a walk-in on a taken period is refused (slot_taken), the
 * same request id returns the same booking (replayed), a withdrawn request books nothing, outside opening hours is
 * refused, and a cancelled booking frees its period. Money follows Main's draft 0141 rules where the desk sees them:
 * one payment per request id (same details → replayed, other details → request_conflict), never more than owed, cash
 * only into the caller's open drawer. The usage and period reports are Main's contract samples (club_usage_report.
 * manager.7d, club_period_report.owner.7d), so the screens are checked against the shapes his functions return.
 *
 * Three clubs cover the review cases: a busy multi-sport club (owner), a club with many courts and a long name
 * (reception), and a newly created club with nothing configured yet (manager).
 */
const TZ = "Asia/Beirut";
const DAY_MS = 86_400_000;

type State = {
  clubs: Record<string, { club: DeskClub; courts: DeskCourt[] }>;
  bookings: DeskBooking[];
  blocks: (DeskBlock & { club_id: string })[];
  requests: Map<string, { booking_id: string | null; key: string }>;
  ledger: { id: number; club_id: string; booking_id: string; method: Method; cents: number; at: string; by: string; session: string | null; request: string; kind?: "payment" | "void"; voids?: number; reason?: string }[];
  sessions: { id: string; club_id: string; by: string; opened_at: string; float_cents: number; closed: boolean }[];
  team: Record<string, StaffMember[]>;
  invitations: Record<string, Invitation[]>;
  seq: number;
};

/** Beirut-local midnight of the day containing `now`, as an instant. */
export function localMidnight(now: Date, plusDays = 0): Date {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const [y, m, d] = parts.split("-").map(Number);
  // Beirut is UTC+2 (winter) / +3 (summer): find the instant whose Beirut clock reads 00:00 on that date
  const guess = Date.UTC(y, m - 1, d + plusDays, 0, 0) - 2 * 3600_000;
  for (const off of [0, -3600_000, 3600_000]) {
    const t = new Date(guess + off);
    const hm = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(t);
    if (hm === "00:00") return t;
  }
  return new Date(guess);
}
const at = (base: Date, h: number, m = 0) => new Date(base.getTime() + (h * 60 + m) * 60_000).toISOString();

export const SAMPLE_CLUBS = {
  busy: "5a000000-0000-4000-8000-0000000000b1",
  many: "5a000000-0000-4000-8000-0000000000b2",
  fresh: "5a000000-0000-4000-8000-0000000000b3",
};

function build(now: Date): State {
  const d0 = localMidnight(now);
  const club = (id: string, name: string, open: string, close: string, extra: Partial<DeskClub> = {}): DeskClub => ({
    id, name, timezone: TZ, open_time: open, close_time: close, slot_minutes: 30, min_booking_minutes: 60, max_booking_minutes: 120,
    cancel_cutoff_hours: 6, payment_mode: "at_desk", ...extra,
  });
  const busyCourts: DeskCourt[] = [
    { id: "5ac00001-0000-4000-8000-000000000001", name: "Padel 1", sport: "padel" },
    { id: "5ac00002-0000-4000-8000-000000000002", name: "Padel 2", sport: "padel" },
    { id: "5ac00003-0000-4000-8000-000000000003", name: "Padel 3 (Panoramic)", sport: "padel" },
    { id: "5ac00004-0000-4000-8000-000000000004", name: "Tennis Clay", sport: "tennis" },
    { id: "5ac00005-0000-4000-8000-000000000005", name: "Squash", sport: "squash" },
    { id: "5ac00006-0000-4000-8000-000000000006", name: "Football 5-a-side", sport: "football" },
  ];
  const manyCourts: DeskCourt[] = Array.from({ length: 12 }, (_, i) => ({
    id: `5ac10${String(i + 1).padStart(3, "0")}-0000-4000-8000-000000000000`,
    name: i < 8 ? `Padel ${i + 1}` : i < 11 ? `Tennis ${i - 7}, hard court by the sea` : "Basketball",
    sport: i < 8 ? "padel" : i < 11 ? "tennis" : "basketball",
  }));
  const s: State = {
    clubs: {
      [SAMPLE_CLUBS.busy]: { club: club(SAMPLE_CLUBS.busy, "Batroun Padel & Tennis Club", "07:00:00", "23:00:00"), courts: busyCourts },
      [SAMPLE_CLUBS.many]: { club: club(SAMPLE_CLUBS.many, "Al-Mina Riverside Sports Academy and Courts, Tripoli", "06:00:00", "00:00:00", { slot_minutes: 30 }), courts: manyCourts },
      [SAMPLE_CLUBS.fresh]: { club: club(SAMPLE_CLUBS.fresh, "Koura Courts (setting up)", "08:00:00", "22:00:00"), courts: [] },
    },
    bookings: [], blocks: [], requests: new Map(), ledger: [], sessions: [], team: {}, invitations: {}, seq: 0,
  };
  const add = (club_id: string, court: DeskCourt, h: number, m: number, mins: number, who: Partial<DeskBooking>, day = 0) => {
    const base = new Date(d0.getTime() + day * DAY_MS);
    s.bookings.push({
      id: `5ab${String(++s.seq).padStart(5, "0")}-0000-4000-8000-000000000000`, court_id: court.id, player_id: null, guest_name: null, guest_phone: null,
      start_at: at(base, h, m), end_at: at(base, h, m + mins), status: "confirmed", source: "app", price_usd: (mins / 60) * (court.sport === "padel" ? 40 : 30),
      fee_usd: 0, hold_expires_at: null, cancelled_at: null, ...who,
    });
    void club_id;
  };
  const [p1, p2, p3, tc, sq, fb] = busyCourts;
  const B = SAMPLE_CLUBS.busy;
  add(B, p1, 8, 0, 90, { player_id: "5a9000a1-0000-4000-8000-000000000000", source: "app" });
  add(B, p1, 10, 0, 60, { guest_name: "Rami Haddad", guest_phone: "+961 3 000 001", source: "desk" });
  add(B, p1, 17, 0, 90, { player_id: "5a9000a2-0000-4000-8000-000000000000" });
  add(B, p1, 18, 30, 90, { guest_name: "Nour & friends", guest_phone: "+961 3 000 002", source: "desk" });
  add(B, p2, 9, 0, 60, { player_id: "5a9000a3-0000-4000-8000-000000000000", status: "no_show" });
  add(B, p2, 18, 0, 120, { guest_name: "Office league, team B", guest_phone: "+961 3 000 003", source: "desk" });
  add(B, p2, 20, 0, 60, { player_id: "5a9000a4-0000-4000-8000-000000000000", status: "pending", hold_expires_at: new Date(now.getTime() + 8 * 60_000).toISOString() });
  add(B, p3, 19, 0, 90, { player_id: "5a9000a5-0000-4000-8000-000000000000" });
  add(B, p3, 12, 0, 60, { player_id: "5a9000a6-0000-4000-8000-000000000000", status: "cancelled", cancelled_at: at(d0, 9, 12) });
  add(B, tc, 7, 0, 120, { guest_name: "Coach Karim, lesson", guest_phone: "+961 3 000 004", source: "desk" });
  add(B, sq, 16, 0, 60, { player_id: "5a9000a7-0000-4000-8000-000000000000" });
  add(B, fb, 20, 0, 60, { guest_name: "Batroun FC U14", guest_phone: "+961 3 000 005", source: "desk" });
  s.blocks.push({ id: "5abb0001-0000-4000-8000-000000000000", club_id: B, court_id: tc.id, start_at: at(d0, 13, 0), end_at: at(d0, 16, 0), reason: "Clay resurfacing" });
  // tomorrow: a fully booked padel evening
  for (const c of [p1, p2, p3]) for (let h = 17; h < 23; h += 1.5) add(B, c, Math.floor(h), (h % 1) * 60, 90, { guest_name: "League night", source: "desk" }, 1);
  const M = SAMPLE_CLUBS.many;
  manyCourts.forEach((c, i) => { if (i % 3 !== 2) add(M, c, 9 + (i % 5) * 2, 0, 60, { guest_name: `Guest ${i + 1}`, guest_phone: "+961 3 000 100", source: "desk" }); });
  // money recorded at the desk earlier today (Maya's drawer, still open), and the team
  const first = s.bookings.filter((b) => b.court_id === p1.id && b.source === "desk")[0];
  s.sessions.push({ id: "5aed0001-0000-4000-8000-000000000000", club_id: B, by: "maya", opened_at: at(d0, 7, 55), float_cents: 5000, closed: false });
  s.ledger.push({ id: 1001, club_id: B, booking_id: first.id, method: "cash", cents: 4000, at: at(d0, 11, 5), by: "maya", session: "5aed0001-0000-4000-8000-000000000000", request: "5aef0001-0000-4000-8000-000000000000" });
  s.team[B] = [
    { profile_id: "5a700001-0000-4000-8000-000000000000", name: "Joelle Haddad (you)", email: "joelle@example.test", role: "owner" },
    { profile_id: "5a700002-0000-4000-8000-000000000000", name: "Elie Mansour", email: "elie@example.test", role: "manager" },
    { profile_id: "5a700003-0000-4000-8000-000000000000", name: "Maya Karam", email: "maya@example.test", role: "receptionist" },
  ];
  s.invitations[B] = [
    { id: "5a7a0001-0000-4000-8000-000000000000", role: "receptionist", note: "Rita, weekend desk", created_at: at(d0, -20, 0), expires_at: at(d0, 52, 0), status: "awaiting_confirmation",
      accepted_name: "Rita Khoury", accepted_contact: "r***@example.test", created_by_me: true },
    { id: "5a7a0002-0000-4000-8000-000000000000", role: "manager", note: "Karim", created_at: at(d0, 9, 0), expires_at: at(d0, 81, 0), status: "pending",
      accepted_name: null, accepted_contact: null, created_by_me: true },
  ];
  return s;
}

const ok = <T>(value: T): Read<T> => ({ kind: "ok", value, origin: "sample" });
/** As draft 0151: a player by id; a walk-in by lowercased name + phone digits (never merged beyond that, D-CU1). */
const customerKey = (b: { player_id?: string | null; guest_name?: string | null; guest_phone?: string | null }) =>
  b.player_id ? `player:${b.player_id}` : `guest:${(b.guest_name ?? "").trim().toLowerCase()}|${phoneDigits(b.guest_phone ?? "")}`;
const fail = <T>(message: string): Read<T> => ({ kind: "error", message });

/**
 * club_usage_report for the sample club, COMPUTED from its courts, hours and the period asked (review 10 Dec: a fixed
 * sample ignored the period and the court filter). Per court and club day: open minutes = the club's hours; closed
 * minutes = one 3-hour closure on the first clay tennis court every 7th day; booked minutes = a fixed per-court share
 * of open time, on the 30-minute grid. Totals, days, courts, sports and hours are sums of the same court-days, exactly
 * as Main's function builds them, so every filter and period adds up (tested in desk.test.ts).
 */
type CourtDay = { day: string; court: DeskCourt; open: number; closed: number; booked: number; bookings: number; cancelled: number; noShows: number; walkIns: number };
export function sampleCourtDays(courts: DeskCourt[], openMin: number, from: string, to: string): CourtDay[] {
  const out: CourtDay[] = [];
  for (let d = from, n = 0; d <= to && n < 93; d = addDay(d, 1), n++) {
    const dayNo = Math.round(Date.parse(`${d}T12:00:00Z`) / 86_400_000);
    courts.forEach((court, i) => {
      const closed = court.sport === "tennis" && i === courts.findIndex((k) => k.sport === "tennis") && dayNo % 7 === 0 ? 180 : 0;
      const share = [0.55, 0.6, 0.66, 0.35, 0.3, 0.25, 0.4, 0.45][i % 8] + ((dayNo + i) % 5) * 0.02;
      const booked = Math.min(openMin - closed, Math.round(((openMin - closed) * share) / 30) * 30);
      const bookings = Math.round(booked / 75);
      out.push({ day: d, court, open: openMin, closed, booked, bookings, cancelled: (dayNo + i) % 4 === 0 ? 1 : 0, noShows: (dayNo + i) % 9 === 0 ? 1 : 0, walkIns: Math.floor(bookings / 2) });
    });
  }
  return out;
}
const HOUR_WEIGHT = (h: number) => (h < 9 ? 1 : h < 12 ? 2 : h < 16 ? 1.5 : h < 21 ? 4 : 2);
function sampleUsage(courts: DeskCourt[], openTime: string, closeTime: string, from: string, to: string, today: string, court?: string | null, sport?: string | null): UsageReport {
  const oh = Number(openTime.slice(0, 2)), ch = Number(closeTime.slice(0, 2)) || 24;
  const all = sampleCourtDays(courts, (ch - oh) * 60, from, to).filter((x) => (!court || x.court.id === court) && (!sport || x.court.sport === sport));
  const line = (rows: CourtDay[]) => {
    const booked = rows.reduce((n, x) => n + x.booked, 0), avail = rows.reduce((n, x) => n + x.open - x.closed, 0);
    return { booked_min: booked, available_min: avail, occupancy: avail ? Math.round((booked / avail) * 10000) / 10000 : null };
  };
  const sum = (rows: CourtDay[], k: "bookings" | "cancelled" | "noShows" | "walkIns") => rows.reduce((n, x) => n + x[k], 0);
  const days = [...new Set(all.map((x) => x.day))];
  const usedCourts = [...new Map(all.map((x) => [x.court.id, x.court])).values()];
  const sports = [...new Set(usedCourts.map((k) => k.sport))];
  // hours: each court-day's booked minutes spread over its open hours by weight, never more than an hour holds
  const hourBooked = new Map<number, number>(), hourAvail = new Map<number, number>();
  for (const x of all) {
    const hrs = Array.from({ length: ch - oh }, (_, i) => oh + i);
    const closedHrs = x.closed ? [13, 14, 15] : [];
    const open = hrs.filter((h) => !closedHrs.includes(h));
    for (const h of open) hourAvail.set(h, (hourAvail.get(h) ?? 0) + 60);
    let left = x.booked;
    const w = open.reduce((n, h) => n + HOUR_WEIGHT(h), 0);
    for (const h of [...open].sort((p, q) => HOUR_WEIGHT(q) - HOUR_WEIGHT(p))) {
      const m = Math.min(60, left, Math.round((x.booked * HOUR_WEIGHT(h)) / w / 30) * 30 || 30);
      hourBooked.set(h, (hourBooked.get(h) ?? 0) + m); left -= m;
      if (left <= 0) break;
    }
    if (left > 0) for (const h of open) { const add = Math.min(left, 60); hourBooked.set(h, (hourBooked.get(h) ?? 0) + add); left -= add; if (left <= 0) break; }
  }
  const t = line(all);
  return {
    v: 1, from, to, today,
    totals: { bookings: sum(all, "bookings"), app: sum(all, "bookings") - sum(all, "walkIns"), walk_ins: sum(all, "walkIns"), cancelled: sum(all, "cancelled"), no_shows: sum(all, "noShows"),
      booked_min: t.booked_min, available_min: t.available_min, closed_min: all.reduce((n, x) => n + x.closed, 0), occupancy: t.occupancy },
    days: days.map((d) => { const r = all.filter((x) => x.day === d); return { day: d, ahead: d > today, bookings: sum(r, "bookings"), cancelled: sum(r, "cancelled"), ...line(r) }; }),
    courts: usedCourts.map((k) => { const r = all.filter((x) => x.court.id === k.id); return { court_id: k.id, name: k.name, sport: k.sport, bookings: sum(r, "bookings"), ...line(r) }; }),
    sports: sports.map((sp) => { const r = all.filter((x) => x.court.sport === sp); return { sport: sp, bookings: sum(r, "bookings"), ...line(r) }; }),
    hours: [...hourAvail.keys()].sort((p, q) => p - q).map((h) => {
      const bm = hourBooked.get(h) ?? 0, am = hourAvail.get(h) ?? 0;
      return { hour: h, booked_min: bm, available_min: am, occupancy: am ? Math.round((bm / am) * 10000) / 10000 : null };
    }),
  };
}
const addDay = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
/** Main's contract sample club_period_report.owner.7d, one row per club day (synthetic values). */
function samplePeriodRow(day: string, i: number): PeriodRow {
  return { day, bookings_made: 49 - i, bookings_played: 40 - i, bookings_upcoming: 0, no_shows: i % 2, cancelled: 4, late_cancellations: 0,
    reserved_future_cents: 0, earned_cents: 160200 - i * 3600, cash_received_cents: 86400 - i * 2400, card_received_cents: 38400, online_received_cents: 0,
    platform_fee_cents: 0, refunds_at_club_cents: 0, refunds_online_cents: 0, waived_cents: 0, adjustments_cents: 0, outstanding_cents: 35400 - i * 1200, settled_cents: 0 };
}

/** Every word on screen that is about the sample lives here, so none of it is in a release bundle (sampleBundle.ts). */
export const SAMPLE_TEXT = {
  banner: "SAMPLE DATA · not a real club · nothing is saved on a server",
  bannerA11y: "Sample data. This is not a real club; nothing here is saved on a server.",
  open: "Open the sample club (test builds)",
  leave: "Use the real server",
  entry: "Club workspace (sample data, test builds only)",
  entryA11y: "Club workspace with sample data, test builds only",
} as const;

export function sampleSource(opts: { now?: () => Date; memberships?: Membership[]; me?: string } = {}): DeskSource & { reset(): void; loseAnswers(n: number): void; ledgerSize(): number } {
  const now = opts.now ?? (() => new Date());
  let s = build(now());
  const me = opts.me ?? "maya";
  const mem = (club_id: string, slug: string, name: string, rank: Rank): Membership =>
    ({ club_id, slug, name, rank, level: rank === "owner" ? 3 : rank === "manager" ? 2 : 1, timezone: TZ, payment_mode: "at_desk", published: true, is_demo: true });
  const memberships: Membership[] = opts.memberships ?? [
    mem(SAMPLE_CLUBS.busy, "batroun-padel", "Batroun Padel & Tennis Club", "owner"),
    mem(SAMPLE_CLUBS.many, "al-mina-riverside", "Al-Mina Riverside Sports Academy and Courts, Tripoli", "receptionist"),
    mem(SAMPLE_CLUBS.fresh, "koura-courts", "Koura Courts (setting up)", "manager"),
  ];
  const marks = new Map<string, DeskMark>();
  const member = (club: string) => memberships.some((m) => m.club_id === club);
  const level = (club: string) => memberships.find((m) => m.club_id === club)?.level ?? 0;
  let lose = 0;
  const proposals: { id: string; booking: string; club: string; status: string; court: string; start: string; end: string; price: number; req: string; at: string; expires: string }[] = [];
  const shortReq = new Map<string, { booking: string; start: string; end: string; price: number }>();
  const notes: { id: number; booking: string; body: string | null; at: string; by: string; req: string; withdrawn_at: string | null }[] = [];
  const arrivedCancelReq = new Map<string, { booking: string; reason: string }>();
  const lateReq = new Map<string, { booking: string; answer: { arrived_at: string; late_minutes: number; was_no_show: boolean; replayed: boolean } }>();
  // hours (0143 in the sample): a weekly schedule per club (absent = the club's single pair every day), date rules, series
  const week = new Map<string, { isodow: number; open_min: number; close_min: number }[]>();
  const dates = new Map<string, Map<string, { open_min: number | null; close_min: number | null; note: string | null }[]>>();
  const series: { id: string; club_id: string; court_ids: string[]; isodow: number; start_min: number; end_min: number; from_date: string; until_date: string; reason: string; ended_from: string | null }[] = [];
  const pairMin = (t: string) => { const [h, m] = t.split(":").map(Number); const v = h * 60 + (m || 0); return v === 0 ? 1440 : v; };
  const isoDow = (day: string) => ((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
  const todayIn = () => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(now());
  const intervalsOn = (club: string, day: string): { open_min: number | null; close_min: number | null; source: string; note: string | null }[] => {
    const ex = dates.get(club)?.get(day);
    if (ex) return ex.map((x) => ({ ...x, source: "date" }));
    const w = week.get(club);
    if (w) { const l = w.filter((x) => x.isodow === isoDow(day)); return l.length ? l.map((x) => ({ open_min: x.open_min, close_min: x.close_min, source: "week", note: null })) : [{ open_min: null, close_min: null, source: "week", note: null }]; }
    const c = s.clubs[club].club; return [{ open_min: pairMin(c.open_time), close_min: pairMin(c.close_time), source: "club", note: null }];
  };
  const dayOf = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(iso));
  const minOf = (iso: string) => { const d = dayOf(iso); return Math.round((Date.parse(iso) - localMidnight(new Date(`${d}T12:00:00Z`)).getTime()) / 60_000); };
  const insideHours = (club: string, a: string, b: string) => {
    const d = dayOf(a), s0 = minOf(a), e0 = dayOf(b) === d ? minOf(b) : 1440;
    return intervalsOn(club, d).some((i) => i.open_min !== null && i.close_min !== null && i.open_min <= s0 && e0 <= i.close_min);
  };
  const outside = (club: string): OutsideRow[] => s.bookings
    .filter((b) => courtClub(b.court_id)?.id === club && (b.status === "confirmed" || b.status === "pending") && Date.parse(b.end_at) > now().getTime() && !insideHours(club, b.start_at, b.end_at))
    .map((b) => ({ booking_id: b.id, court_name: s.clubs[club].courts.find((k) => k.id === b.court_id)?.name ?? "", start_at: b.start_at, end_at: b.end_at, status: b.status, name: b.guest_name, verdict: "outside_opening_hours" }))
    .sort((x, y) => x.start_at.localeCompare(y.start_at));
  const dayRange = (day: string) => { const a = localMidnight(new Date(`${day}T12:00:00Z`)).getTime(); return [a, a + DAY_MS] as const; };
  const clubOfBooking = (id: string) => { const b = s.bookings.find((x) => x.id === id); return b ? courtClub(b.court_id)?.id ?? null : null; };
  const money = (b: DeskBooking): MoneyRow => {
    const price = Math.round((b.price_usd ?? 0) * 100);
    const due = b.status === "pending" || b.status === "cancelled" ? 0 : price;
    const paid = s.ledger.filter((l) => l.booking_id === b.id).reduce((n, l) => n + l.cents, 0);   // the sample stands in for the server here
    const court = Object.values(s.clubs).flatMap((c) => c.courts).find((k) => k.id === b.court_id);
    return { booking_id: b.id, court: court?.name ?? "", start_at: b.start_at, end_at: b.end_at, status: b.status, source: b.source === "desk" ? "staff" : b.source,
      customer: b.guest_name ?? (b.player_id ? "App player" : null), phone: b.guest_phone, played: Date.parse(b.end_at) <= now().getTime(),
      price_cents: price, due_cents: due, paid_cents: paid, refunded_cents: 0, outstanding_cents: Math.max(due - paid, 0), refund_due_cents: 0, paid_online: false,
      ledger_rev: s.ledger.filter((l) => l.booking_id === b.id).length };
  };
  const courtClub = (court: string) => Object.values(s.clubs).find((c) => c.courts.some((k) => k.id === court))?.club;
  const overlaps = (court: string, a: number, b: number, skip?: string) =>
    s.bookings.some((x) => x.id !== skip && x.court_id === court && x.status !== "cancelled" && Date.parse(x.start_at) < b && Date.parse(x.end_at) > a) ||
    s.blocks.some((x) => x.court_id === court && Date.parse(x.start_at) < b && Date.parse(x.end_at) > a);
  return {
    origin: "sample",
    reset() { s = build(now()); marks.clear(); },
    async memberships() { return ok(memberships); },
    async club(id) { return member(id) && s.clubs[id] ? ok(s.clubs[id]) : fail("not_found"); },
    async setupPreview(id) {
      if (!member(id) || !s.clubs[id]) return fail("forbidden");
      const day = new Date(Date.now() + DAY_MS).toISOString().slice(0, 10);
      return ok(s.clubs[id].courts.slice(0, 3).map((k, i) => ({ day, court_id: k.id, court: k.name, free_starts: 6 - i, first_start: new Date(Date.now() + DAY_MS + 3_600_000).toISOString(), first_price: 20 + i * 5, problem: null })));
    },
    async cancelledDay(id, from, to) {
      if (!member(id) || !s.clubs[id]) return fail("forbidden");
      const courts = new Set(s.clubs[id].courts.map((c) => c.id));
      const a = Date.parse(from), b = Date.parse(to);
      return ok(s.bookings.filter((x) => x.status === "cancelled" && courts.has(x.court_id) && Date.parse(x.start_at) < b && Date.parse(x.end_at) > a)
        .map((x) => ({ id: x.id, court_id: x.court_id, guest_name: x.guest_name, start_at: x.start_at, end_at: x.end_at, cancelled_at: x.cancelled_at })));
    },
    async day(id, from, to) {
      if (!member(id) || !s.clubs[id]) return fail("forbidden");
      const courts = new Set(s.clubs[id].courts.map((c) => c.id));
      const a = Date.parse(from), b = Date.parse(to);
      return ok({
        bookings: s.bookings.filter((x) => courts.has(x.court_id) && Date.parse(x.start_at) < b && Date.parse(x.end_at) > a),
        blocks: s.blocks.filter((x) => x.club_id === id && Date.parse(x.start_at) < b && Date.parse(x.end_at) > a),
      });
    },
    async contacts(id, ids) {
      if (!member(id)) return fail("forbidden");
      return ok(Object.fromEntries(s.bookings.filter((b) => ids.includes(b.id)).map((b) => [b.id, { name: b.guest_name ?? (b.player_id ? "App player" : null), phone: b.guest_phone }])));
    },
    async freeNow(id) {
      if (!member(id) || !s.clubs[id]) return fail("forbidden");
      const t = now().getTime();
      return ok(s.clubs[id].courts.map((c) => {
        const busy = s.bookings.find((x) => x.court_id === c.id && x.status !== "cancelled" && Date.parse(x.start_at) <= t && Date.parse(x.end_at) > t);
        return { court_id: c.id, court_name: c.name, sport: c.sport, busy: !!busy, free_at: busy ? busy.end_at : null };
      }));
    },
    async quote(court, start, end) {
      const k = Object.values(s.clubs).flatMap((c) => c.courts).find((x) => x.id === court);
      const mins = (Date.parse(end) - Date.parse(start)) / 60_000;
      return k ? ok({ cents: Math.round((mins / 60) * (k.sport === "padel" ? 4000 : 3000)), mode: "at_desk" }) : fail("court_not_found");
    },
    async recentGuests(id, q) {
      if (!member(id)) return fail("forbidden");
      const n = q.trim().toLowerCase();
      const seen = new Map<string, { name: string; phone: string | null }>();
      for (const b of s.bookings) if (b.guest_name && (!n || b.guest_name.toLowerCase().includes(n))) seen.set(b.guest_name, { name: b.guest_name, phone: b.guest_phone });
      return ok([...seen.values()].slice(0, 8));
    },
    async walkIn(w: WalkIn, requestId: string) {
      await new Promise((r) => setTimeout(r, 250));
      if (!member(w.club)) return classify({ error: { message: "forbidden" } });
      const key = JSON.stringify([w.court, w.start, w.end, w.name.trim(), w.phone.trim()]);
      const prior = s.requests.get(requestId);
      if (prior) {
        // the order of 0128's staff_book_req: a withdrawn request first, then a changed payload
        if (!prior.booking_id) return classify({ error: { message: "request_withdrawn" } });
        if (prior.key !== key) return classify({ error: { message: "request_conflict" } });
        return classify({ data: [{ booking_id: prior.booking_id, replayed: true }] });
      }
      if (!w.name.trim()) return classify({ error: { message: "name_required" } });
      const club = courtClub(w.court);
      if (!club || club.id !== w.club) return classify({ error: { message: "court_not_found" } });
      const a = Date.parse(w.start), b = Date.parse(w.end);
      const mins = (b - a) / 60_000;
      if (mins < club.min_booking_minutes || mins > club.max_booking_minutes || mins % club.slot_minutes) return classify({ error: { message: "bad_duration" } });
      if (overlaps(w.court, a, b)) return classify({ error: { message: "slot_taken" } });
      const id = `5ab${String(++s.seq).padStart(5, "0")}-0000-4000-8000-000000000000`;
      const court = Object.values(s.clubs).flatMap((c) => c.courts).find((k) => k.id === w.court)!;
      s.bookings.push({ id, court_id: w.court, player_id: null, guest_name: w.name.trim(), guest_phone: w.phone.trim() || null, start_at: w.start, end_at: w.end,
        status: "confirmed", source: "desk", price_usd: (mins / 60) * (court.sport === "padel" ? 40 : 30), fee_usd: 0, hold_expires_at: null, cancelled_at: null });
      s.requests.set(requestId, { booking_id: id, key });
      return classify({ data: [{ booking_id: id, replayed: false }] });
    },
    async checkRequest(_id, req) { return ok(s.requests.get(req)?.booking_id ? "landed" : "not_received"); },
    async withdraw(_id, req) {
      const r = s.requests.get(req);
      if (r?.booking_id) return ok("landed");
      s.requests.set(req, { booking_id: null, key: "" });
      return ok("withdrawn");
    },
    async cancel(id) {
      const b = s.bookings.find((x) => x.id === id);
      if (!b) return fail("not_found");
      if (b.status === "cancelled") return fail("already_cancelled");
      b.status = "cancelled"; b.cancelled_at = now().toISOString();
      return ok(true as const);
    },
    async cancelAfterArrival(id, reason, req) {
      const b = s.bookings.find((x) => x.id === id);
      if (!b) return fail("not_found");
      const rk = memberships.find((m) => m.club_id === courtClub(b.court_id)?.id)?.rank;
      if (!rk) return fail("not_found");
      if (rk === "receptionist") return fail("forbidden");
      const prev = arrivedCancelReq.get(req);
      if (prev) return prev.booking === id && prev.reason === reason ? ok({ replayed: true, refund_due_cents: 0 }) : fail("request_conflict");
      if (!["court_unusable", "weather", "injury_or_emergency", "club_closed_unexpectedly", "checked_in_in_error"].includes(reason)) return fail("bad_cancel_reason");
      if (b.status !== "confirmed") return fail("not_confirmed");
      if (!marks.get(id)?.arrived_at) return fail("not_arrived");
      b.status = "cancelled"; b.cancelled_at = now().toISOString();
      arrivedCancelReq.set(req, { booking: id, reason });
      return ok({ replayed: false, refund_due_cents: 0 });
    },
    async noShow(id) {
      const b = s.bookings.find((x) => x.id === id);
      if (!b) return fail("not_found");
      if (Date.parse(b.start_at) > now().getTime()) return fail("not_started");
      if (marks.get(id)?.arrived_at) return fail("arrived");
      b.status = "no_show";
      marks.set(id, { booking_id: id, arrived_at: null, no_show_at: now().toISOString(), no_show_undo_until: new Date(now().getTime() + 24 * 3600e3).toISOString() });
      return ok(true as const);
    },
    // draft 0143 in the sample: the club's single pair every day (no weekly schedule), arrivals, undo, live version
    async hoursOn(id, from, to) {
      if (!s.clubs[id]) return fail("forbidden");
      const out: HoursRow[] = [];
      for (let d = from; d <= to; d = new Date(Date.parse(d + "T12:00:00Z") + 864e5).toISOString().slice(0, 10)) {
        for (const i of intervalsOn(id, d)) out.push({ on_date: d, open_min: i.open_min, close_min: i.close_min, source: i.source, note: i.note });
      }
      return ok(out);
    },
    async hoursWeek(id) {
      if (!s.clubs[id]) return fail("club_not_found");
      const w = week.get(id);
      if (w) return ok(w.map((x) => ({ ...x, source: "week" })));
      const c = s.clubs[id].club;
      return ok([1, 2, 3, 4, 5, 6, 7].map((d) => ({ isodow: d, open_min: pairMin(c.open_time), close_min: pairMin(c.close_time), source: "club" })));
    },
    async dateExceptions(id) {
      if (!member(id)) return fail("forbidden");
      const t = todayIn();
      return ok([...(dates.get(id) ?? new Map()).entries()].filter(([d]) => d >= t).sort(([x], [y]) => x.localeCompare(y)).flatMap(([d, l]) => l.map((x: { open_min: number | null; close_min: number | null; note: string | null }) => ({ on_date: d, ...x }))));
    },
    async outsideHours(id) { return member(id) ? ok(outside(id)) : fail("forbidden"); },
    async setHours(id, weekly, rules, dryRun, ack) {
      if (level(id) < 2) return fail("forbidden");
      const keepWeek = week.get(id), keepDates = new Map(dates.get(id) ?? []);
      const before = new Set(outside(id).map((r) => r.booking_id));
      const undo = () => { if (keepWeek) week.set(id, keepWeek); else week.delete(id); dates.set(id, keepDates); };
      try {
        if (weekly !== null) {
          const rows = weekly.map((e) => { const o = hmMin(e.open, false), c = hmMin(e.close, true); if (o === null || c === null || e.isodow < 1 || e.isodow > 7) throw new Error("bad_time"); return { isodow: e.isodow, open_min: o, close_min: c }; });
          for (const r of rows) if (r.open_min >= r.close_min || rows.some((q) => q !== r && q.isodow === r.isodow && q.open_min < r.close_min && r.open_min < q.close_min)) throw new Error("hours_overlap");
          if (rows.length) week.set(id, rows); else week.delete(id);
        }
        const t = todayIn(); const m = new Map(dates.get(id) ?? []);
        for (const r of (rules ?? []) as DateRule[]) {
          if (r.date < t) throw new Error("date_in_past");
          m.delete(r.date);
          if ("clear" in r) continue;
          if ("closed" in r) { m.set(r.date, [{ open_min: null, close_min: null, note: r.note ?? null }]); continue; }
          m.set(r.date, r.intervals.map((iv) => { const o = hmMin(iv.open, false), c = hmMin(iv.close, true); if (o === null || c === null || o >= c) throw new Error("bad_time"); return { open_min: o, close_min: c, note: r.note ?? null }; }));
        }
        dates.set(id, m);
      } catch (e) { undo(); return fail((e as Error).message); }
      const newly = outside(id).filter((r) => !before.has(r.booking_id));
      if (dryRun) { undo(); return ok(newly); }
      if (newly.length !== ack) { undo(); return fail("bookings_outside_new_hours"); }
      s.seq++;
      return ok(newly);
    },
    async blockSeries(a) {
      if (level(a.p_club) < 2) return fail("forbidden");
      if (!a.p_reason.trim()) return fail("reason_required");
      const s0 = hmMin(a.p_start, false), e0 = hmMin(a.p_end, true);
      if (s0 === null || e0 === null || s0 >= e0 || a.p_isodow < 1 || a.p_isodow > 7 || a.p_until < a.p_from || !a.p_courts.length) return fail("bad_series");
      const rows: SeriesRow[] = [];
      for (let d = a.p_from; d <= a.p_until; d = new Date(Date.parse(d + "T12:00:00Z") + 864e5).toISOString().slice(0, 10)) {
        if (isoDow(d) !== a.p_isodow) continue;
        const base = localMidnight(new Date(`${d}T12:00:00Z`));
        const st = at(base, 0, s0), en = at(base, 0, e0);
        for (const k of [...new Set(a.p_courts)].sort()) {
          let outcome = "ok"; let booking: string | null = null;
          if (Date.parse(en) <= now().getTime()) outcome = "past";
          else if (!insideHours(a.p_club, st, en)) outcome = "outside_opening_hours";
          else {
            const b = s.bookings.find((x) => x.court_id === k && (x.status === "confirmed" || x.status === "pending") && Date.parse(x.start_at) < Date.parse(en) && Date.parse(x.end_at) > Date.parse(st));
            if (b) { outcome = "booking"; booking = b.id; }
            else if (s.blocks.some((x) => x.court_id === k && Date.parse(x.start_at) < Date.parse(en) && Date.parse(x.end_at) > Date.parse(st))) outcome = "block";
          }
          rows.push({ on_date: d, court_id: k, start_at: st, end_at: en, outcome, booking_id: booking, series_id: null });
        }
      }
      if (a.p_dry_run) return ok(rows);
      if (!rows.some((r) => r.outcome === "ok")) return fail("series_empty");
      if (rows.some((r) => r.outcome !== "ok" && r.outcome !== "past")) return fail("series_conflicts");
      const sid = `5a5e${String(++s.seq).padStart(4, "0")}-0000-4000-8000-000000000000`;
      series.push({ id: sid, club_id: a.p_club, court_ids: [...new Set(a.p_courts)].sort(), isodow: a.p_isodow, start_min: s0, end_min: e0, from_date: a.p_from, until_date: a.p_until, reason: a.p_reason.trim(), ended_from: null });
      for (const r of rows) if (r.outcome === "ok") s.blocks.push({ id: `5ab5${String(++s.seq).padStart(4, "0")}-0000-4000-8000-000000000000`, club_id: a.p_club, court_id: r.court_id, start_at: r.start_at, end_at: r.end_at, reason: a.p_reason.trim(), series_id: sid } as DeskBlock & { club_id: string });
      return ok(rows.map((r) => ({ ...r, outcome: r.outcome === "ok" ? "created" : r.outcome, series_id: sid })));
    },
    async endBlockSeries(id, from) {
      const x = series.find((q) => q.id === id);
      if (!x) return fail("not_found");
      if (level(x.club_id) < 2) return fail("forbidden");
      const cut = Math.max(now().getTime(), localMidnight(new Date(`${from}T12:00:00Z`)).getTime());
      const n0 = s.blocks.length;
      s.blocks = s.blocks.filter((b) => !((b as { series_id?: string }).series_id === id && Date.parse(b.start_at) >= cut));
      x.ended_from = from; s.seq++;
      return ok(n0 - s.blocks.length);
    },
    async seriesList(id) { return member(id) ? ok(series.filter((q) => q.club_id === id)) : fail("forbidden"); },
    async marks(id) {
      if (!member(id)) return fail("forbidden");
      const courts = new Set(s.clubs[id].courts.map((c) => c.id));
      return ok([...marks.values()].filter((m) => courts.has(s.bookings.find((b) => b.id === m.booking_id)?.court_id ?? "")));
    },
    async arrive(id) {
      const b = s.bookings.find((x) => x.id === id);
      if (!b) return fail("not_found");
      if (b.status === "no_show") return fail("is_no_show");
      if (b.status !== "confirmed") return fail("not_confirmed");
      const day = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(iso));
      if (day(b.start_at) !== day(now().toISOString())) return fail("not_today");
      const m = marks.get(id);
      if (!m?.arrived_at) marks.set(id, { booking_id: id, arrived_at: now().toISOString(), no_show_at: null, no_show_undo_until: null });
      return ok(true as const);
    },
    async shorten(id, s0, e0, price, seen, req) {
      const b = s.bookings.find((x) => x.id === id);
      if (!b) return fail("not_found");
      const club = courtClub(b.court_id)?.id ?? "";
      if (!member(club)) return fail("forbidden");
      const prev = shortReq.get(req);
      if (prev) return prev.booking === id && prev.start === s0 && prev.end === e0 ? ok({ start_at: s0, end_at: e0, price: prev.price, replayed: true }) : fail("request_conflict");
      if (b.status !== "confirmed") return fail("not_confirmed");
      if (Date.parse(b.start_at) !== Date.parse(seen.start) || Date.parse(b.end_at) !== Date.parse(seen.end)) return fail("booking_changed_elsewhere");
      if (Date.parse(b.end_at) <= now().getTime()) return fail("booking_ended");
      if (Date.parse(s0) < Date.parse(b.start_at) || Date.parse(e0) > Date.parse(b.end_at)) return fail("outside_booking");
      if (Date.parse(s0) === Date.parse(b.start_at) && Date.parse(e0) === Date.parse(b.end_at)) return fail("not_shorter");
      const q = await this.quoteMove(id, b.court_id, s0, e0);
      if (q.kind !== "ok") return q;
      if (Math.abs(q.value.next - price) > 0.001) return fail("price_changed");
      const collected = s.ledger.filter((l) => l.booking_id === id).reduce((a, l) => a + l.cents, 0);
      if (collected > Math.round(q.value.next * 100)) return fail("collected_exceeds_new_price");
      b.start_at = s0; b.end_at = e0; b.price_usd = q.value.next; s.seq++;
      shortReq.set(req, { booking: id, start: s0, end: e0, price: q.value.next });
      return ok({ start_at: s0, end_at: e0, price: q.value.next, replayed: false });
    },
    async proposeReschedule(a) {
      const b = s.bookings.find((x) => x.id === a.booking);
      if (!b) return fail("not_found");
      const club = courtClub(b.court_id)?.id ?? "";
      if (!member(club)) return fail("forbidden");
      const prev = proposals.find((p) => p.req === a.requestId);
      if (prev) return prev.booking === a.booking ? ok(prev.id) : fail("request_conflict");
      if (!b.player_id) return fail("not_player_booking");
      if (b.status !== "confirmed") return fail("not_confirmed");
      if (b.court_id !== a.seen.court || Date.parse(b.start_at) !== Date.parse(a.seen.start) || Date.parse(b.end_at) !== Date.parse(a.seen.end)) return fail("booking_changed_elsewhere");
      if (proposals.some((p) => p.booking === a.booking && p.status === "open")) return fail("proposal_open");
      const id = `5b0b${String(++s.seq).padStart(4, "0")}-0000-4000-8000-000000000000`;
      proposals.push({ id, booking: a.booking, club, status: "open", court: a.court, start: a.start, end: a.end, price: a.expectedPrice, req: a.requestId,
        at: now().toISOString(), expires: new Date(Math.min(now().getTime() + (a.validMinutes ?? 1440) * 60_000, Date.parse(b.start_at), Date.parse(a.start))).toISOString() });
      return ok(id);
    },
    async withdrawReschedule(id) {
      const p = proposals.find((x) => x.id === id);
      if (!p || !member(p.club)) return fail("forbidden");
      if (p.status === "open") { p.status = "withdrawn"; s.seq++; }
      return ok(p.status);
    },
    async deskProposals(club) {
      if (!member(club)) return fail("forbidden");
      return ok(proposals.filter((p) => p.club === club).map((p) => ({ proposal_id: p.id, booking_id: p.booking, status: p.status === "open" && Date.parse(p.expires) <= now().getTime() ? "expired" : p.status,
        to_court: p.court, to_start: p.start, to_end: p.end, price: p.price, proposed_by_name: "You", proposed_at: p.at, expires_at: p.expires, decided_at: null, failure: null })));
    },
    async staffClose(club, day) {
      if (!member(club)) return fail("forbidden");
      const rows = s.ledger.filter((l) => l.club_id === club && new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(l.at)) === day);
      const by = new Map<string, typeof rows>();
      for (const l of rows) by.set(l.by, [...(by.get(l.by) ?? []), l]);
      return ok([...by.entries()].map(([who, ls]) => ({ profile_id: who, name: who === "me" ? "You" : "Staff", role: "receptionist", current_member: true,
        cash_cents: ls.filter((l) => l.method === "cash").reduce((a, l) => a + l.cents, 0), card_cents: ls.filter((l) => l.method === "card").reduce((a, l) => a + l.cents, 0),
        voids_cents: 0, refunds_cents: 0, refunds_cash_cents: 0, waivers_cents: 0, adjustments_cents: 0, entries: ls.length, drawers: 0, drawers_open: 0, float_cents: 0,
        expected_cents: null, counted_cents: null, difference_cents: null, difference_notes: null })));
    },
    async staffCloseCheck(club) { return member(club) ? ok({ reconciled: true, people: 1 }) : fail("forbidden"); },
    async notes(id) {
      const b = s.bookings.find((x) => x.id === id);
      if (!b || !member(courtClub(b.court_id)?.id ?? "")) return fail("forbidden");
      return ok(notes.filter((n) => n.booking === id).map((n) => ({ note_id: n.id, body: n.body, created_at: n.at, created_by_name: "You", mine: true,
        withdrawn_at: n.withdrawn_at, withdrawn_by_name: n.withdrawn_at ? "You" : null, purged: false,
        can_withdraw: !n.withdrawn_at && now().getTime() - Date.parse(n.at) < 24 * 3600e3 })));
    },
    async addNote(id, body, req) {
      const b = s.bookings.find((x) => x.id === id);
      if (!b || !member(courtClub(b.court_id)?.id ?? "")) return fail("forbidden");
      const prev = notes.find((n) => n.req === req);
      if (prev) return prev.booking === id && prev.body === body.trim() ? ok(prev.id) : fail("request_conflict");
      const t = body.trim();
      if (!t) return fail("note_empty");
      if (t.length > 500) return fail("note_too_long");
      if (notes.filter((n) => n.booking === id && !n.withdrawn_at).length >= 50) return fail("too_many_notes");
      const n = { id: notes.length + 1, booking: id, body: t, at: now().toISOString(), by: "me", req, withdrawn_at: null };
      notes.push(n); s.seq++;
      return ok(n.id);
    },
    async withdrawNote(nid) {
      const n = notes.find((x) => x.id === nid);
      if (!n) return fail("forbidden");
      if (n.withdrawn_at) return ok(true as const);
      if (now().getTime() - Date.parse(n.at) >= 24 * 3600e3) return fail("too_late_ask_owner");
      n.withdrawn_at = now().toISOString(); n.body = null; s.seq++;
      return ok(true as const);
    },
    async lateArrival(id, req) {
      const b = s.bookings.find((x) => x.id === id);
      if (!b) return fail("not_found");
      if (!member(courtClub(b.court_id)?.id ?? "")) return fail("forbidden");
      const prev = lateReq.get(req);
      if (prev) return prev.booking === id ? ok({ ...prev.answer, replayed: true }) : fail("request_conflict");
      const day = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(iso));
      if (day(b.start_at) !== day(now().toISOString())) return fail("not_today");
      if (b.status !== "confirmed" && b.status !== "no_show") return fail("not_confirmed");
      const m = marks.get(id);
      if (m?.arrived_at) return ok({ arrived_at: m.arrived_at, late_minutes: Math.max(0, Math.floor((Date.parse(m.arrived_at) - Date.parse(b.start_at)) / 60_000)), was_no_show: false, replayed: true });
      const was = b.status === "no_show" || !!m?.no_show_at;
      b.status = "confirmed";
      const t = now().toISOString();
      marks.set(id, { booking_id: id, arrived_at: t, no_show_at: null, no_show_undo_until: null, arrived_by_name: "You" });
      const answer = { arrived_at: t, late_minutes: Math.max(0, Math.floor((Date.parse(t) - Date.parse(b.start_at)) / 60_000)), was_no_show: was, replayed: false };
      lateReq.set(req, { booking: id, answer }); s.seq++;
      return ok(answer);
    },
    async undoArrive(id) {
      const m = marks.get(id);
      if (m?.arrived_at) marks.delete(id);
      return ok(true as const);
    },
    async undoNoShow(id) {
      const b = s.bookings.find((x) => x.id === id), m = marks.get(id);
      if (!b || b.status !== "no_show") return fail("not_no_show");
      if (m?.no_show_undo_until && Date.parse(m.no_show_undo_until) < now().getTime()) return fail("too_late_to_undo");
      b.status = "confirmed"; marks.delete(id);
      return ok(true as const);
    },
    async dayVersion(id) {
      if (!member(id)) return fail("forbidden");
      return ok(`v${s.seq}.${s.bookings.length}.${s.bookings.filter((b) => b.status !== "confirmed").length}.${marks.size}.${s.ledger.length}.${s.blocks.length}`);
    },
    async find(id, search, offset, limit) {
      if (!member(id)) return fail("forbidden");
      const t = search.trim(), digits = t.replace(/\D/g, "");
      const phone = /^[\d\s+()\-.]+$/.test(t);
      if (phone ? digits.length < 3 : t.length < 2) return fail("search_too_short");
      const courts = new Map(s.clubs[id].courts.map((c) => [c.id, c.name]));
      const nowMs = now().getTime();
      const hits = s.bookings.filter((b) => courts.has(b.court_id) && (phone ? (b.guest_phone ?? "").replace(/\D/g, "").includes(digits) : (b.guest_name ?? "").toLowerCase().includes(t.toLowerCase())))
        .map((b) => ({ b, up: Date.parse(b.end_at) > nowMs }))
        .sort((x, y) => (x.up === y.up ? (x.up ? Date.parse(x.b.start_at) - Date.parse(y.b.start_at) : Date.parse(y.b.start_at) - Date.parse(x.b.start_at)) : x.up ? -1 : 1));
      return ok(hits.slice(offset, offset + limit).map(({ b, up }) => ({ booking_id: b.id, court_id: b.court_id, court_name: courts.get(b.court_id) ?? "", start_at: b.start_at, end_at: b.end_at,
        status: b.status, source: b.source, name: b.guest_name, phone: b.guest_phone, upcoming: up, total_matches: hits.length })));
    },
    async quoteMove(id, court, start, end) {
      const b = s.bookings.find((x) => x.id === id);
      if (!b) return fail("not_found");
      const k = Object.values(s.clubs).flatMap((c) => c.courts).find((x) => x.id === court);
      const mins = (Date.parse(end) - Date.parse(start)) / 60_000;
      return ok({ current: b.price_usd ?? 0, next: Math.round((mins / 60) * (k?.sport === "padel" ? 40 : 30) * 100) / 100 });
    },
    async move(id, court, start, end, price, seen) {
      const b = s.bookings.find((x) => x.id === id);
      if (!b) return fail("not_found");
      if (b.status !== "confirmed") return fail("not_confirmed");
      if (b.court_id !== seen.court || b.start_at !== seen.start || b.end_at !== seen.end) return fail("booking_changed_elsewhere");
      if (overlaps(court, Date.parse(start), Date.parse(end), id)) return fail("slot_taken");
      Object.assign(b, { court_id: court, start_at: start, end_at: end, price_usd: price });
      return ok(true as const);
    },
    async paymentStates(ids) { return ok(Object.fromEntries(ids.map((i) => [i, { status: "none", kind: "at_desk" }]))); },
    async closeCourt(club, court, start, end, reason) {
      if (!member(club)) return fail("forbidden");
      const a = Date.parse(start), b = Date.parse(end);
      if (overlaps(court, a, b)) return fail("slot_taken");
      const id = `5abb${String(++s.seq).padStart(4, "0")}-0000-4000-8000-000000000000`;
      s.blocks.push({ id, club_id: club, court_id: court, start_at: start, end_at: end, reason });
      return ok(id);
    },
    async closure(club, blockId) {
      if (!member(club)) return fail("forbidden");
      const b = s.blocks.find((x) => x.id === blockId && x.club_id === club);
      return ok(b ? { id: b.id, court_id: b.court_id, start_at: b.start_at, end_at: b.end_at, reason: b.reason, weekly: !!(b as { series_id?: string }).series_id } : null);
    },
    async reopenCourt(club, blockId) {
      if (!member(club)) return fail("forbidden");
      const i = s.blocks.findIndex((b) => b.id === blockId && b.club_id === club);
      if (i < 0) return ok("already_gone" as const);
      s.blocks.splice(i, 1);
      return ok("removed" as const);
    },
    loseAnswers(n) { lose = n; },
    ledgerSize() { return s.ledger.length; },
    async overview(club, day) {
      if (!member(club) || !s.clubs[club]) return fail("forbidden");
      const { club: c, courts } = s.clubs[club];
      const [a, b] = dayRange(day);
      const t = now().getTime();
      const rows = s.bookings.filter((x) => courts.some((k) => k.id === x.court_id) && Date.parse(x.start_at) >= a && Date.parse(x.start_at) < b);
      const live = rows.filter((x) => x.status === "confirmed");
      const busy = courts.filter((k) => live.some((x) => x.court_id === k.id && Date.parse(x.start_at) <= t && Date.parse(x.end_at) > t)).length;
      const closedNow = courts.filter((k) => s.blocks.some((x) => x.court_id === k.id && Date.parse(x.start_at) <= t && Date.parse(x.end_at) > t)).length;
      const openMin = courts.length * ((Number(c.close_time.slice(0, 2)) || 24) * 60 - Number(c.open_time.slice(0, 2)) * 60);
      const bookedMin = live.reduce((n, x) => n + (Date.parse(x.end_at) - Date.parse(x.start_at)) / 60_000, 0);
      const ms = money;
      const today = rows.map(ms);
      const paidHere = s.ledger.filter((l) => l.club_id === club && Date.parse(l.at) >= a && Date.parse(l.at) < b);
      const lvl = level(club);
      return ok<Overview>({
        v: 1, club_id: club, name: c.name, day, timezone: TZ, role: memberships.find((m) => m.club_id === club)!.rank, rank: lvl, as_of: new Date(t).toISOString(),
        today: { confirmed: live.length, still_to_come: live.filter((x) => Date.parse(x.end_at) > t).length, walk_ins: live.filter((x) => x.source === "desk").length,
          app: live.filter((x) => x.source !== "desk").length, being_paid: rows.filter((x) => x.status === "pending").length,
          cancelled: rows.filter((x) => x.status === "cancelled").length, no_shows: rows.filter((x) => x.status === "no_show").length },
        free_now: courts.length - busy - closedNow, occupied_now: busy, closed_now: closedNow,
        closures_today: s.blocks.filter((x) => x.club_id === club && Date.parse(x.start_at) < b && Date.parse(x.end_at) > a).length, courts_active: courts.length,
        is_open_now: true, open_time: c.open_time.slice(0, 5), close_time: c.close_time.slice(0, 5),
        occupancy_today: { booked_min: bookedMin, available_min: openMin, ratio: openMin ? Math.round((bookedMin / openMin) * 10000) / 10000 : null },
        upcoming_7d: s.bookings.filter((x) => courts.some((k) => k.id === x.court_id) && x.status === "confirmed" && Date.parse(x.start_at) > t).length,
        recent: rows.slice(-6).reverse().map((x) => ({ event: x.status === "cancelled" ? "cancelled" as const : "booked" as const, at: x.cancelled_at ?? x.start_at, start_at: x.start_at,
          court: courts.find((k) => k.id === x.court_id)?.name ?? "", customer: x.guest_name ?? (x.player_id ? "App player" : null), source: x.source, status: x.status, booking_id: x.id })),
        money: lvl < 2 ? { state: "not_permitted" } : s.ledger.every((l) => l.club_id !== club) ? { state: "not_recorded" } : {
          state: "recorded", currency: "USD", cash_cents: paidHere.filter((l) => l.method === "cash").reduce((n, l) => n + l.cents, 0),
          card_cents: paidHere.filter((l) => l.method === "card").reduce((n, l) => n + l.cents, 0),
          outstanding_today_cents: today.filter((r) => r.played).reduce((n, r) => n + r.outstanding_cents, 0), refunded_cents: 0 },
      });
    },
    async usage(club, from, to, court, sport) {
      if (level(club) < 2 || !s.clubs[club]) return fail("forbidden");
      if (to < from) return fail("bad_range");
      if (Date.parse(to) - Date.parse(from) > 92 * DAY_MS) return fail("range_too_long");
      if (court && !s.clubs[club].courts.some((k) => k.id === court)) return fail("forbidden");
      const c = s.clubs[club];
      return ok(sampleUsage(c.courts, c.club.open_time, c.club.close_time, from, to, new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(now()), court, sport));
    },
    async period(club, from, to) {
      const lvl = level(club);
      const today = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(now());
      if (!(lvl >= 3 || (lvl === 2 && from >= addDay(today, -1)))) return fail("forbidden");
      if (to < from) return fail("bad_range");
      const out: PeriodRow[] = [];
      for (let d = from, i = 0; d <= to; d = addDay(d, 1), i++) out.push(samplePeriodRow(d, i));
      // today's row agrees with the sample's own ledger and bookings (the overview reads the same), so screens match
      const t = out.find((r) => r.day === today);
      if (t && s.clubs[club]) {
        const [a, b] = dayRange(today);
        const paid = s.ledger.filter((l) => l.club_id === club && Date.parse(l.at) >= a && Date.parse(l.at) < b);
        const rows = s.bookings.filter((x) => s.clubs[club].courts.some((k) => k.id === x.court_id) && Date.parse(x.start_at) >= a && Date.parse(x.start_at) < b).map(money);
        Object.assign(t, {
          cash_received_cents: paid.filter((l) => l.method === "cash").reduce((n, l) => n + l.cents, 0),
          card_received_cents: paid.filter((l) => l.method === "card").reduce((n, l) => n + l.cents, 0),
          earned_cents: rows.filter((r) => r.played).reduce((n, r) => n + r.due_cents, 0),
          reserved_future_cents: rows.filter((r) => !r.played && r.status === "confirmed").reduce((n, r) => n + r.due_cents, 0),
          outstanding_cents: rows.filter((r) => r.played).reduce((n, r) => n + r.outstanding_cents, 0),
          bookings_played: rows.filter((r) => r.played && r.status === "confirmed").length, bookings_upcoming: rows.filter((r) => !r.played && r.status === "confirmed").length,
        });
      }
      return ok(out);
    },
    async moneyDay(club, day) {
      if (!member(club) || !s.clubs[club]) return fail("forbidden");
      const courts = s.clubs[club].courts;
      const [a, b] = dayRange(day);
      return ok(s.bookings.filter((x) => courts.some((k) => k.id === x.court_id) && Date.parse(x.start_at) >= a && Date.parse(x.start_at) < b && x.status !== "pending")
        .sort((x, y) => x.start_at.localeCompare(y.start_at)).map(money));
    },
    async cashSession(club) {
      if (!member(club)) return fail("forbidden");
      const x = s.sessions.find((k) => k.club_id === club && k.by === me && !k.closed);
      return ok<CashSession | null>(x ? { session_id: x.id, opened_at: x.opened_at, float_cents: x.float_cents,
        cash_in_cents: s.ledger.filter((l) => l.session === x.id && l.method === "cash").reduce((n, l) => n + l.cents, 0) } : null);
    },
    async openCash(club, cents) {
      if (!member(club)) return fail("forbidden");
      if (!Number.isInteger(cents) || cents < 0) return fail("bad_amount");
      if (s.sessions.some((k) => k.club_id === club && k.by === me && !k.closed)) return fail("session_already_open");
      const id = `5aed${String(++s.seq).padStart(4, "0")}-0000-4000-8000-000000000000`;
      s.sessions.push({ id, club_id: club, by: me, opened_at: now().toISOString(), float_cents: cents, closed: false });
      return ok(id);
    },
    async closeCash(session, counted, note) {
      const x = s.sessions.find((k) => k.id === session && k.by === me);
      if (!x) return fail("not_found");
      if (x.closed) return fail("session_closed");
      const expected = x.float_cents + s.ledger.filter((l) => l.session === x.id && l.method === "cash").reduce((n, l) => n + l.cents, 0);
      if (counted !== expected && !note.trim()) return fail("note_required");
      x.closed = true;
      return ok(counted - expected);
    },
    async periodTotals(club, from, to) {
      const r = await this.period(club, from, to);
      if (r.kind !== "ok") return r;
      const cols = Object.keys(r.value[0] ?? {}).filter((k) => k !== "day") as (keyof PeriodRow)[];
      const t = Object.fromEntries(cols.map((k) => [k, r.value.reduce((n, x) => n + Number(x[k]), 0)]));   // the sample stands in for the server here
      return ok({ ...(t as Omit<PeriodRow, "day">), from_day: from, to_day: to, days: r.value.length });
    },
    async recordPayment(booking, cents, method, request, seen, rev): Promise<RawAnswer> {
      await new Promise((r) => setTimeout(r, 200));
      // screenshots and reviews of the "answer lost" state: the web sample reads a one-shot flag (sample data only, never a server)
      const g = globalThis as { __deskSampleLoseNext?: number };
      if (g.__deskSampleLoseNext) { lose += g.__deskSampleLoseNext; g.__deskSampleLoseNext = 0; }
      const answer = (r: RawAnswer): RawAnswer => (lose > 0 ? (lose--, { networkLost: true, error: { message: "TypeError: Network request failed" } }) : r);
      const refuse = (m: string) => answer({ error: { message: m } });
      const club = clubOfBooking(booking);
      if (!club) return refuse("not_found");
      if (!member(club)) return refuse("forbidden");
      const prior = s.ledger.find((l) => l.club_id === club && l.request === request);
      if (prior) {
        if (prior.booking_id !== booking || prior.cents !== cents || prior.method !== method || prior.by !== me) return refuse("request_conflict");
        return answer({ data: [{ entry_id: prior.id, outstanding_cents: money(s.bookings.find((x) => x.id === booking)!).outstanding_cents, replayed: true }] });
      }
      if (!Number.isInteger(cents) || cents <= 0) return refuse("bad_amount");
      if (method !== "cash" && method !== "card") return refuse("bad_method");
      const b = s.bookings.find((x) => x.id === booking)!;
      // as Main's 0141 (10 Dec): both the balance and the ledger revision the screen showed, checked after a replay
      if (!Number.isInteger(seen) || !Number.isInteger(rev)) return refuse("seen_required");
      if (money(b).outstanding_cents !== seen || s.ledger.filter((l) => l.booking_id === booking).length !== rev) return refuse("payment_changed_elsewhere");
      if (cents > money(b).outstanding_cents) return refuse("more_than_owed");
      const drawer = s.sessions.find((k) => k.club_id === club && k.by === me && !k.closed);
      if (method === "cash" && !drawer) return refuse("no_open_session");
      const id = 1000 + ++s.seq;
      s.ledger.push({ id, club_id: club, booking_id: booking, method, cents, at: now().toISOString(), by: me, session: drawer?.id ?? null, request });
      return answer({ data: [{ entry_id: id, outstanding_cents: money(b).outstanding_cents, replayed: false }] });
    },
    async customers(club, search, offset = 0) {
      if (!member(club) || !s.clubs[club]) return fail("forbidden");
      const courts = s.clubs[club].courts, n = search.trim().toLowerCase(), digits = phoneQuery(search), byPhone = looksLikePhone(search.trim());
      const by = new Map<string, Customer>();
      for (const b of s.bookings.filter((x) => courts.some((k) => k.id === x.court_id))) {
        const name = b.guest_name ?? (b.player_id ? "App player" : null);
        if (n && !(byPhone ? digits.length >= 3 && phoneMatches(b.guest_phone, search) : (name ?? "").toLowerCase().includes(n))) continue;
        const key = customerKey(b);
        const c = by.get(key) ?? { customer_key: key, kind: b.player_id ? "player" as const : "walk_in" as const, name, phone: b.guest_phone, bookings: 0, upcoming: 0, cancelled: 0, no_shows: 0, booked_min: 0, last_visit: null, next_visit: null };
        if (b.status === "cancelled") c.cancelled++; else c.bookings++;
        if (b.status === "no_show") c.no_shows++;
        if (Date.parse(b.start_at) > now().getTime() && b.status === "confirmed") { c.upcoming++; if (!c.next_visit || b.start_at < c.next_visit) c.next_visit = b.start_at; }
        else if (b.status !== "cancelled" && (!c.last_visit || b.start_at > c.last_visit)) c.last_visit = b.start_at;
        by.set(key, c);
      }
      const all = [...by.values()];
      return ok({ rows: all.slice(offset, offset + CUSTOMER_PAGE), total: all.length });
    },
    async ledger(booking, offset = 0) {
      const b = s.bookings.find((x) => x.id === booking);
      const club = b ? courtClub(b.court_id)?.id : undefined;
      if (!b || !club || !member(club)) return fail("not_found");
      const mine = s.ledger.filter((l) => l.booking_id === booking);
      const rev = mine.length, manager = level(club) >= 2;
      const rows = mine.map((l, i) => {
        const voidedBy = mine.find((x) => x.voids === l.id);
        const open = l.session ? !s.sessions.find((x) => x.id === l.session)?.closed : null;
        return { entry_id: l.id, booking_id: booking, kind: l.kind ?? "payment", method: l.method, amount_cents: l.cents, recorded_at: l.at, actor_is_me: l.by === me,
          actor_name: manager || l.by === me ? (l.by === me ? "You" : l.by) : null, reason: manager || l.by === me ? l.reason ?? null : null,
          reverses_entry: l.voids ?? null, reversed_by_entry: voidedBy?.id ?? null, session_id: l.session, session_open: open, entry_rev: i + 1, ledger_rev: rev,
          can_void: (l.kind ?? "payment") === "payment" && l.by === me && !voidedBy && now().getTime() - Date.parse(l.at) < 24 * 3600e3 && open !== false };
      }).reverse();
      return ok({ rows: rows.slice(offset, offset + LEDGER_PAGE), total: rows.length, ledgerRev: rows.length ? rev : null });
    },
    async attendance(booking) {
      const b = s.bookings.find((x) => x.id === booking);
      const club = b ? courtClub(b.court_id)?.id : undefined;
      if (!b || !club || !member(club)) return fail("not_found");
      const m = marks.get(booking);
      const out = [] as { kind: string; at: string; actor_is_me: boolean; actor_name: string | null; late_minutes: number | null; current: boolean }[];
      if (m?.arrived_at) out.push({ kind: "arrived", at: m.arrived_at, actor_is_me: true, actor_name: "You", late_minutes: Math.max(0, Math.floor((Date.parse(m.arrived_at) - Date.parse(b.start_at)) / 60_000)), current: true });
      if (m?.no_show_at || b.status === "no_show") out.push({ kind: "no_show", at: m?.no_show_at ?? b.start_at, actor_is_me: true, actor_name: "You", late_minutes: null, current: true });
      return ok(out);
    },
    async voidPayment(entry, reason, request) {
      const prior = s.ledger.find((l) => l.request === request);
      if (prior) return prior.voids === entry ? ok(prior.id) : fail("request_conflict");
      const l = s.ledger.find((x) => x.id === entry);
      if (!l || !member(l.club_id)) return fail("not_found");
      if (!reason.trim()) return fail("reason_required");
      if ((l.kind ?? "payment") !== "payment") return fail("not_found");
      if (l.by !== me) return fail("not_your_entry");
      if (s.ledger.some((x) => x.voids === entry)) return fail("already_voided");
      if (now().getTime() - Date.parse(l.at) >= 24 * 3600e3) return fail("too_late_ask_owner");
      if (l.session && s.sessions.find((x) => x.id === l.session)?.closed) return fail("session_closed_ask_owner");
      const id = 1000 + ++s.seq;
      s.ledger.push({ id, club_id: l.club_id, booking_id: l.booking_id, method: l.method, cents: -l.cents, at: now().toISOString(), by: me, session: l.session, request, kind: "void", voids: entry, reason: reason.trim() });
      return ok(id);
    },
    async onboarding(club) {
      if (level(club) < 2) return fail("not_found");
      const r = await this.readiness(club);
      if (r.kind !== "ok") return r;
      return ok([...r.value.map((i) => ({ state: "published", section: i.item === "hours" ? "hours" : "identity", item: i.item, required: true, ok: i.ok, detail: i.detail })),
        { state: "published", section: "staff", item: "owner", required: true, ok: true, detail: null }, { state: "published", section: "photos", item: "photos", required: false, ok: false, detail: "a cover photo or a gallery photo" }]);
    },
    async readiness(club) {
      if (level(club) < 2) return fail("forbidden");
      const courts = s.clubs[club]?.courts ?? [];
      return ok([{ item: "name", ok: true, detail: null }, { item: "location", ok: true, detail: null }, { item: "contact", ok: false, detail: "add a phone number players can call" },
        { item: "hours", ok: true, detail: null }, { item: "courts", ok: courts.length > 0, detail: `${courts.length} active` }, { item: "prices", ok: true, detail: null },
        { item: "prices_unambiguous", ok: true, detail: null }, { item: "staff", ok: true, detail: "3 assigned" }, { item: "payment", ok: true, detail: null }]);
    },
    async customerBookings(club, key, offset = 0) {
      if (!member(club) || !s.clubs[club]) return fail("forbidden");
      const courts = s.clubs[club].courts;
      const mine = s.bookings.filter((x) => courts.some((k) => k.id === x.court_id) && customerKey(x) === key);
      const t = now().getTime();
      const up = mine.filter((b) => Date.parse(b.start_at) > t && b.status === "confirmed").sort((a, b) => a.start_at.localeCompare(b.start_at));
      const past = mine.filter((b) => !up.includes(b)).sort((a, b) => b.start_at.localeCompare(a.start_at));
      const all = [...up, ...past].map((b) => { const m = money(b); return { booking_id: b.id, court: courts.find((k) => k.id === b.court_id)?.name ?? "", start_at: b.start_at, end_at: b.end_at,
        status: b.status, source: b.player_id ? "app" : "staff", attendance: b.status === "no_show" ? "no_show" : b.status === "cancelled" ? "cancelled" : up.includes(b) ? "upcoming" : "not_recorded", price_cents: m.price_cents, paid_cents: m.paid_cents,
        outstanding_cents: m.outstanding_cents, refund_due_cents: 0, upcoming: up.includes(b) }; });
      return ok({ rows: all.slice(offset, offset + CUSTOMER_PAGE), total: all.length });
    },
    async team(club) { return level(club) >= 2 ? ok(s.team[club] ?? []) : fail("forbidden"); },
    async invitations(club) { return level(club) >= 2 ? ok(s.invitations[club] ?? []) : fail("forbidden"); },
    async invite(club, role, note) {
      const lvl = level(club);
      if (!((lvl === 3 && role !== "owner") || (lvl === 2 && role === "receptionist"))) return fail("forbidden");
      (s.invitations[club] ??= []).unshift({ id: `5a7a${String(++s.seq).padStart(4, "0")}-0000-4000-8000-000000000000`, role, note: note.slice(0, 80), created_at: now().toISOString(),
        expires_at: new Date(now().getTime() + 72 * 3600_000).toISOString(), status: "pending", accepted_name: null, accepted_contact: null, created_by_me: true });
      return ok("0123456789abcdef".repeat(4));
    },
    async decideInvitation(id, what) {
      for (const [club, list] of Object.entries(s.invitations)) {
        const i = list.find((x) => x.id === id);
        if (!i) continue;
        if (what === "confirm") {
          if (i.status !== "awaiting_confirmation") return fail("invitation_invalid");
          i.status = "confirmed";
          (s.team[club] ??= []).push({ profile_id: `5a70${String(++s.seq).padStart(4, "0")}-0000-4000-8000-000000000000`, name: i.accepted_name, email: i.accepted_contact, role: i.role });
          return ok("confirmed");
        }
        if (i.status === "confirmed" || i.status === "revoked") return ok("unchanged");
        i.status = "revoked";
        return ok("revoked");
      }
      return fail("not_found");
    },
    async changeMember(club, who, what) {
      const lvl = level(club);
      const list = s.team[club] ?? [];
      const m = list.find((x) => x.profile_id === who);
      if (!m) return fail("not_found");
      if (what === "remove") {
        if (!(lvl === 3 && m.role !== "owner") && !(lvl === 2 && m.role === "receptionist")) return fail("forbidden");
        s.team[club] = list.filter((x) => x !== m);
        return ok("removed");
      }
      if (lvl < 3 || m.role === "owner") return fail("forbidden");
      if (m.role === what) return ok("unchanged");
      m.role = what;
      return ok("changed");
    },
    async acceptInvitation(token) { return /^[0-9a-f]{64}$/.test(token) ? ok({ status: "awaiting_confirmation", club: SAMPLE_CLUBS.busy }) : fail("invitation_invalid"); },
  };
}
