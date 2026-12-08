/**
 * Club finance report (WS27, 9 Dec; separate draft branch, NOT in the 0.8.0 core; nothing calls it yet).
 * The pure half of the owner's dashboard (docs/club/RECEPTION-AND-MONEY.md §13–§14): it validates the rows that the
 * prototype's `club_period_report` returns, keeps the three groups apart, formats integer cents, writes the CSV, and
 * decides which date range each club role may ask for. Integer cents only: no floating-point money anywhere.
 *
 * The three groups are never added together (§14):
 *   received  money that changed hands on that day (cash, card/other, online, refunds handed back)
 *   played    courts played on that day and their revenue (a future booking is not money)
 *   owed      still unpaid for those days, owner adjustments, MatchSlot fees, payouts to the club
 */

export const COUNT_FIELDS = ["bookings_made", "bookings_played", "completed", "no_shows", "cancelled"] as const;
export const CENTS_FIELDS = [
  "court_revenue_cents", "cash_received_cents", "other_received_cents", "online_received_cents", "platform_fee_cents",
  "refunds_at_club_cents", "refunds_online_cents", "outstanding_cents", "settled_cents", "adjustments_cents",
] as const;
type Count = (typeof COUNT_FIELDS)[number];
type Cents = (typeof CENTS_FIELDS)[number];
export type ReportDay = { day: string } & Record<Count, number> & Record<Cents, number>;

const SIGNED: ReadonlySet<string> = new Set(["adjustments_cents"]);   // an owner correction can be negative; nothing else
const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

const realDay = (s: string) => DAY.test(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

/** Strict: every field present, integers only (cents included), days real, unique and ascending. Anything else: null. */
export function parseReport(json: unknown): ReportDay[] | null {
  if (!Array.isArray(json)) return null;
  const out: ReportDay[] = [];
  for (const row of json) {
    if (!row || typeof row !== "object" || Array.isArray(row)) return null;
    const r = row as Record<string, unknown>;
    if (typeof r.day !== "string" || !realDay(r.day)) return null;
    if (out.length && r.day <= out[out.length - 1].day) return null;
    const day = { day: r.day } as ReportDay;
    for (const f of [...COUNT_FIELDS, ...CENTS_FIELDS]) {
      const v = r[f];
      if (typeof v !== "number" || !Number.isSafeInteger(v)) return null;
      if (v < 0 && !SIGNED.has(f)) return null;
      (day as Record<string, number | string>)[f] = v;
    }
    out.push(day);
  }
  return out;
}

const sum = (days: ReportDay[], f: Count | Cents) => days.reduce((a, d) => a + d[f], 0);

export type Summary = {
  received: { cash: number; other: number; online: number; refunds: number; net: number };
  played: { played: number; noShows: number; cancelled: number; revenue: number };
  owed: { outstanding: number; adjustments: number; platformFees: number; settled: number };
  bookingsMade: number;
};

export function summarize(days: ReportDay[]): Summary {
  const cash = sum(days, "cash_received_cents"), other = sum(days, "other_received_cents"), online = sum(days, "online_received_cents");
  const refunds = sum(days, "refunds_at_club_cents") + sum(days, "refunds_online_cents");
  const s: Summary = {
    received: { cash, other, online, refunds, net: cash + other + online - refunds },
    played: { played: sum(days, "bookings_played"), noShows: sum(days, "no_shows"), cancelled: sum(days, "cancelled"), revenue: sum(days, "court_revenue_cents") },
    owed: { outstanding: sum(days, "outstanding_cents"), adjustments: sum(days, "adjustments_cents"), platformFees: sum(days, "platform_fee_cents"), settled: sum(days, "settled_cents") },
    bookingsMade: sum(days, "bookings_made"),
  };
  for (const g of [s.received, s.played, s.owed]) for (const v of Object.values(g)) if (!Number.isSafeInteger(v)) throw new Error("overflow");
  return s;
}

/** "$75.30", "−$5.00" (a true minus sign), "$0.00". Integer arithmetic only. */
export function formatCents(c: number): string {
  if (!Number.isSafeInteger(c)) throw new Error("not integer cents");
  const neg = c < 0, a = Math.abs(c);
  const dollars = Math.floor(a / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${neg ? "−" : ""}$${dollars}.${String(a % 100).padStart(2, "0")}`;
}

/** A plain decimal for the CSV ("75.30", "-5.00"): no currency sign, no grouping, so spreadsheets read it as a number. */
export function csvAmount(c: number): string {
  if (!Number.isSafeInteger(c)) throw new Error("not integer cents");
  const a = Math.abs(c);
  return `${c < 0 ? "-" : ""}${Math.floor(a / 100)}.${String(a % 100).padStart(2, "0")}`;
}

const HEADER = ["day", ...COUNT_FIELDS, ...CENTS_FIELDS.map((f) => f.replace(/_cents$/, "_usd"))];
/** The same rows as the dashboard, CRLF, every cell either a validated day, an integer or a decimal: nothing a
 *  spreadsheet could run as a formula (validated input cannot start with = + @; a negative amount is a number). */
export function toCsv(days: ReportDay[]): string {
  const rows = days.map((d) => [d.day, ...COUNT_FIELDS.map((f) => String(d[f])), ...CENTS_FIELDS.map((f) => csvAmount(d[f]))]);
  for (const r of rows) for (const cell of r) if (!/^-?[\d.]+$|^\d{4}-\d{2}-\d{2}$/.test(cell)) throw new Error("unsafe cell");
  return [HEADER, ...rows].map((r) => r.join(",")).join("\r\n") + "\r\n";
}

export type ClubRole = "owner" | "manager" | "receptionist";
/** Which range a role may request (§14): owners up to 93 days ending no later than today, managers today and
 *  yesterday only, receptionists none (the cash-drawer close is theirs). Days are the club's local days (Asia/Beirut),
 *  given as YYYY-MM-DD by the caller; the database enforces the same rule (prototype F14–F14d). */
export function rangeAllowed(role: ClubRole, from: string, to: string, today: string): boolean {
  if (!realDay(from) || !realDay(to) || !realDay(today) || from > to || to > today) return false;
  const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 + 1;
  if (role === "owner") return days <= 93;
  if (role === "manager") {
    const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
    return from >= yesterday;
  }
  return false;
}
