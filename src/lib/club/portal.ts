// 0.9.0 club portal (Track B): the club context every private club page shares. Server-side only.
// Authorization is the database's (drafts 0140–0142): these helpers only decide what to SHOW; every read and write is
// refused by the database for a person without the rank in THAT club, whatever the page shows or the URL says.
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type MyClub = {
  club_id: string; slug: string; name: string; role: "owner" | "manager" | "receptionist"; rank: number;
  timezone: string; payment_mode: string; published: boolean; is_demo: boolean;
};
export type PortalContext = {
  supabase: Awaited<ReturnType<typeof createClient>>;
  userId: string;
  club: MyClub;
  clubs: MyClub[];
  isAdmin: boolean;
};

export const ROLE_LABEL: Record<string, string> = { owner: "Owner", manager: "Manager", receptionist: "Reception" };

/** The signed-in person's clubs and the one named by the URL; a club they do not manage is not found (no hint). */
export async function portalContext(slug: string): Promise<PortalContext> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/staff/${slug}/overview`)}`);
  const [{ data: clubs, error }, { data: profile }] = await Promise.all([
    supabase.rpc("my_clubs"),
    supabase.from("profiles").select("roles").eq("id", user.id).single(),
  ]);
  if (error) throw new Error("Couldn't load your clubs");
  const mine = (clubs ?? []) as MyClub[];
  const isAdmin = ((profile?.roles as string[] | null) ?? []).includes("admin");
  const club = mine.find((c) => c.slug === slug);
  if (!club) notFound();
  return { supabase, userId: user.id, club, clubs: mine, isAdmin };
}

/** What a responsibility may open (the database enforces the same ranks; this only hides what would be refused). */
export function can(rank: number, what: "overview" | "calendar" | "bookings" | "customers" | "money_record" | "money_totals" | "reports" | "money_reports" | "setup" | "team" | "profile" | "payments") {
  const need = { overview: 1, calendar: 1, bookings: 1, customers: 1, money_record: 1, money_totals: 2, reports: 2,
                 money_reports: 2, setup: 2, team: 2, profile: 2, payments: 3 }[what];
  return rank >= need;
}

export function money(cents: number | null | undefined): string {
  if (cents == null) return "-";
  const neg = cents < 0, v = Math.abs(cents);
  return `${neg ? "−" : ""}$${Math.floor(v / 100).toLocaleString("en-US")}.${String(v % 100).padStart(2, "0")}`;
}
export function pct(ratio: number | string | null | undefined): string {
  if (ratio == null || ratio === "") return "-";
  return `${Math.round(Number(ratio) * 100)}%`;
}
export function hours(min: number | string | null | undefined): string {
  if (min == null) return "-";
  const m = Math.round(Number(min));
  return m % 60 === 0 ? `${m / 60} h` : `${Math.floor(m / 60)} h ${m % 60}`;
}
/** A CSV cell that a spreadsheet can never read as a formula (#366's rule): numbers as numbers, text quoted and defused. */
export function csvCell(v: unknown): string {
  if (v == null) return "";
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
}
