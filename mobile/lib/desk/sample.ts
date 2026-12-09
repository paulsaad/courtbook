import { classify, type WalkIn } from "./walkIn";
import type { DeskSource, Read } from "./source";
import type { CourtStats, Dashboard, DaySummary, DeskBlock, DeskBooking, DeskClub, DeskCourt, Membership, MoneyEntry } from "./types";

/**
 * SAMPLE DATA — a synthetic stand-in for the club database functions, for review, screenshots and tests. It is
 * labelled on every screen ("Sample data"), offered only in test builds, and never talks to a server.
 *
 * It behaves like the server where that matters for the desk: a walk-in on a taken period is refused (slot_taken), the
 * same request id returns the same booking (replayed), a withdrawn request books nothing, outside opening hours is
 * refused, and a cancelled booking frees its period. Figures for the dashboard are Main's synthetic example
 * (07-ANALYTICS.md), so the screen is checked against the same expected values as his reports.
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
  money: (MoneyEntry & { club_id: string })[];
  moneyRequests: Map<string, string>;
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
    bookings: [], blocks: [], requests: new Map(), money: [], moneyRequests: new Map(), seq: 0,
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
  // reception money recorded today (prototype ledger)
  const first = s.bookings.filter((b) => b.court_id === p1.id && b.source === "desk")[0];
  s.money.push({ club_id: B, id: "5aee0001-0000-4000-8000-000000000000", booking_id: first.id, method: "cash", amount_cents: 4000, kind: "payment", at: at(d0, 11, 5), by_name: "Maya (reception)" });
  s.money.push({ club_id: B, id: "5aee0002-0000-4000-8000-000000000000", booking_id: null, method: "card", amount_cents: 6000, kind: "payment", at: at(d0, 9, 40), by_name: "Maya (reception)" });
  return s;
}

const ok = <T>(value: T): Read<T> => ({ kind: "ok", value, origin: "sample" });
const fail = <T>(message: string): Read<T> => ({ kind: "error", message });
const fig = (v: number | null, reason = "not available"): { value: number } | { value: null; reason: string } => (v === null ? { value: null, reason } : { value: v });

/** Main's synthetic week (07-ANALYTICS.md), as the server would answer it. */
export function sampleWeek(): CourtStats[] {
  const row = (court_id: string, name: string, sport: string, open: number, blocked: number, played: number, noShow: number, occ: number, rev: number, perH: number): CourtStats => ({
    court_id, name, sport, open_h: fig(open), blocked_h: fig(blocked), played_h: fig(played), no_show_h: fig(noShow), occupancy_pct: fig(occ), revenue_cents: fig(rev), per_played_hour_cents: fig(perH),
  });
  const inactive = "inactive this week";
  return [
    row("w1", "Padel 1", "padel", 112, 6, 77, 2, 72.6, 308000, 4000),
    row("w3", "Padel 3", "padel", 112, 32, 49, 0, 61.3, 196000, 4000),
    row("w5", "Squash", "squash", 112, 0, 30, 0, 26.8, 90000, 3000),
    { court_id: "w6", name: "Tennis 2", sport: "tennis", open_h: fig(null, inactive), blocked_h: fig(null, inactive), played_h: fig(null, inactive), no_show_h: fig(null, inactive),
      occupancy_pct: fig(null, inactive), revenue_cents: fig(null, inactive), per_played_hour_cents: fig(null, inactive) },
  ];
}

export function sampleSource(opts: { now?: () => Date; memberships?: Membership[] } = {}): DeskSource & { reset(): void } {
  const now = opts.now ?? (() => new Date());
  let s = build(now());
  const memberships: Membership[] = opts.memberships ?? [
    { club_id: SAMPLE_CLUBS.busy, slug: "batroun-padel", name: "Batroun Padel & Tennis Club", rank: "owner" },
    { club_id: SAMPLE_CLUBS.many, slug: "al-mina-riverside", name: "Al-Mina Riverside Sports Academy and Courts, Tripoli", rank: "receptionist" },
    { club_id: SAMPLE_CLUBS.fresh, slug: "koura-courts", name: "Koura Courts (setting up)", rank: "manager" },
  ];
  const member = (club: string) => memberships.some((m) => m.club_id === club);
  const courtClub = (court: string) => Object.values(s.clubs).find((c) => c.courts.some((k) => k.id === court))?.club;
  const overlaps = (court: string, a: number, b: number, skip?: string) =>
    s.bookings.some((x) => x.id !== skip && x.court_id === court && x.status !== "cancelled" && Date.parse(x.start_at) < b && Date.parse(x.end_at) > a) ||
    s.blocks.some((x) => x.court_id === court && Date.parse(x.start_at) < b && Date.parse(x.end_at) > a);
  return {
    origin: "sample",
    reset() { s = build(now()); },
    async memberships() { return ok(memberships); },
    async club(id) { return member(id) && s.clubs[id] ? ok(s.clubs[id]) : fail("not_found"); },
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
    async find(id, q, from, to) {
      if (!member(id) || !s.clubs[id]) return fail("forbidden");
      const courts = new Set(s.clubs[id].courts.map((c) => c.id));
      const n = q.trim().toLowerCase();
      const a = Date.parse(from), b = Date.parse(to);
      return ok(s.bookings.filter((x) => courts.has(x.court_id) && Date.parse(x.start_at) >= a && Date.parse(x.start_at) < b &&
        (!n || (x.guest_name ?? "").toLowerCase().includes(n) || (x.guest_phone ?? "").replace(/\s/g, "").includes(n.replace(/\s/g, "")))).slice(0, 20));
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
    async noShow(id) {
      const b = s.bookings.find((x) => x.id === id);
      if (!b) return fail("not_found");
      if (Date.parse(b.start_at) > now().getTime()) return fail("not_started");
      b.status = "no_show";
      return ok(true as const);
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
    async dashboard(club, from, to) {
      if (!member(club)) return fail("forbidden");
      if (club === SAMPLE_CLUBS.fresh) {
        const none = "the club has no courts yet";
        const nf = { value: null, reason: none } as const;
        return ok<Dashboard>({ period: { from, to, label: "This week" }, bookings: { value: 0 }, cancellations: { value: 0 }, no_shows: { value: 0 }, occupancy_pct: nf,
          revenue_cents: { value: 0 }, received_cents: { value: null, reason: "the club does not record desk money in MatchSlot yet" }, outstanding_cents: { value: null, reason: "the club does not record desk money in MatchSlot yet" },
          by_court: [], by_sport: [], by_hour: [], attention: [] });
      }
      const courts = sampleWeek();
      return ok<Dashboard>({
        period: { from, to, label: "This week" },
        bookings: { value: 118 }, cancellations: { value: 9 }, no_shows: { value: 2 },
        occupancy_pct: { value: 52.3 },   // played 77 + 49 + 30 = 156 h ÷ open (112−6) + (112−32) + 112 = 298 h
        revenue_cents: { value: 594000 }, // $3,080 + $1,960 + $900
        received_cents: { value: 512000 }, outstanding_cents: { value: 82000 },
        by_court: courts,
        by_sport: [{ sport: "padel", played_h: 126, revenue_cents: 504000 }, { sport: "squash", played_h: 30, revenue_cents: 90000 }],
        by_hour: Array.from({ length: 16 }, (_, i) => ({ hour: 7 + i, occupancy_pct: [12, 20, 28, 31, 25, 22, 18, 20, 34, 48, 71, 88, 92, 86, 64, 30][i] })),
        attention: [
          { kind: "unpaid_played", count: 3, text: "3 played bookings have no payment recorded" },
          { kind: "hold_expiring", count: 1, text: "1 hold expires in the next 10 minutes" },
          { kind: "closure_today", count: 1, text: "Tennis Clay is closed 13:00–16:00 (resurfacing)" },
        ],
      });
    },
    async moneyDay(club, day) {
      if (!member(club)) return fail("forbidden");
      const a = localMidnight(new Date(`${day}T12:00:00Z`)).getTime(), b = a + DAY_MS;
      const entries: MoneyEntry[] = s.money.filter((e) => e.club_id === club && Date.parse(e.at) >= a && Date.parse(e.at) < b).map(({ club_id: _c, ...e }) => e);
      const sum = (m: string, k = "payment") => entries.filter((e) => e.method === m && e.kind === k).reduce((n, e) => n + e.amount_cents, 0);
      return ok<DaySummary>({ day, cash_cents: sum("cash"), card_cents: sum("card"), online_cents: sum("online"),
        refunds_cents: entries.filter((e) => e.kind === "refund").reduce((n, e) => n + e.amount_cents, 0), entries });
    },
    async recordPayment(club, booking, method, cents, requestId) {
      await new Promise((r) => setTimeout(r, 250));
      if (!member(club)) return fail("forbidden");
      const prior = s.moneyRequests.get(requestId);
      if (prior) return ok({ entry_id: prior, replayed: true });
      if (!Number.isInteger(cents) || cents <= 0) return fail("bad_amount");
      const id = `5aee${String(++s.seq).padStart(4, "0")}-0000-4000-8000-000000000000`;
      s.money.push({ club_id: club, id, booking_id: booking, method, amount_cents: cents, kind: "payment", at: now().toISOString(), by_name: "You" });
      s.moneyRequests.set(requestId, id);
      return ok({ entry_id: id, replayed: false });
    },
  };
}
