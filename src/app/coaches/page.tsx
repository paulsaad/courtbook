import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { allLoaded } from "@/lib/load";
import { sportLabel } from "@/lib/labels";
import Avatar from "@/components/Avatar";
import { photoUrl } from "@/lib/playerPhoto/shared";
import { LEVELS } from "@/lib/coaching";

type Row = { coach_id: string; name: string | null; sports: string[]; levels: string[]; price_usd: number; from_usd: number | null; group_lessons: boolean;
  town: string | null; independent: boolean; clubs: { id: string; name: string; slug: string }[]; qualifications: number; profile_id: string; photo_version: number | null };
type Gov = { code: string; name_en: string; districts: { code: string; name_en: string }[] };
const sel = "min-h-11 rounded-xl border border-grid bg-white px-3 text-[15px]";

/** 0160: every coach a player may see, independent and club-listed, one card each; filters by sport, level, area,
 *  price and name (coach_search). Contact goes through the coach page as before. */
export default async function CoachesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/coaches");
  const max = Number(sp.max);
  const [{ data }, { data: sportRows }, { data: areas }] = allLoaded(await Promise.all([
    supabase.rpc("coach_search", { p_sport: sp.sport || null, p_level: sp.level || null, p_governorate: sp.gov || null, p_district: sp.district || null,
      p_max_price: Number.isFinite(max) && max > 0 ? max : null, p_query: sp.q || null }),
    supabase.from("sports").select("code, name_en, active").order("sort_order"),
    supabase.rpc("areas"),
  ]), "the coaches");
  const sports = ((sportRows ?? []) as { code: string; name_en: string; active: boolean }[]).filter((s) => s.active && s.code !== "other");
  const names = new Map(sports.map((s) => [s.code, s.name_en]));
  const govs = (areas ?? []) as Gov[];
  const rows = (data ?? []) as Row[];
  const filtered = Boolean(sp.sport || sp.level || sp.gov || sp.district || sp.max || sp.q);
  return (
    <main className="mx-auto flex min-h-screen max-w-md md:max-w-2xl lg:max-w-3xl flex-col gap-4 p-5 pt-8 lg:py-12">
      <Link href="/" className="text-sm text-muted">‹ Home</Link>
      <h1 className="text-[28px] font-bold tracking-[-0.02em] lg:text-[36px]">Find a coach</h1>
      <p className="-mt-2 text-[15px] text-muted">Independent coaches and coaches at the clubs, with their prices.</p>
      <form className="card grid grid-cols-2 gap-2 p-3 md:grid-cols-3" role="search" aria-label="Filter coaches">
        <input name="q" defaultValue={sp.q ?? ""} placeholder="Coach name" aria-label="Coach name" className={`${sel} col-span-2 md:col-span-1`} />
        <select name="sport" defaultValue={sp.sport ?? ""} aria-label="Sport" className={sel}><option value="">Any sport</option>{sports.map((s) => <option key={s.code} value={s.code}>{s.name_en}</option>)}</select>
        <select name="level" defaultValue={sp.level ?? ""} aria-label="Level" className={sel}><option value="">Any level</option>{LEVELS.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}</select>
        <select name="gov" defaultValue={sp.gov ?? ""} aria-label="Area" className={sel}><option value="">Anywhere</option>{govs.map((g) => <option key={g.code} value={g.code}>{g.name_en}</option>)}</select>
        <select name="district" defaultValue={sp.district ?? ""} aria-label="District" className={sel}><option value="">Any district</option>
          {govs.filter((g) => !sp.gov || g.code === sp.gov).flatMap((g) => g.districts).map((d) => <option key={d.code} value={d.code}>{d.name_en}</option>)}</select>
        <select name="max" defaultValue={sp.max ?? ""} aria-label="Price" className={sel}><option value="">Any price</option>{[20, 30, 40, 60].map((p) => <option key={p} value={p}>Up to ${p}</option>)}</select>
        <button className="min-h-11 rounded-xl bg-action px-4 font-medium text-white">Search</button>
        {filtered && <Link href="/coaches" className="inline-flex min-h-11 items-center justify-center text-sm underline">Clear</Link>}
      </form>
      {rows.length === 0 && <p className="card p-6 text-center text-sm text-muted">{filtered ? "No coach matches these filters." : "No coaches listed yet."} Are you a coach? <Link href="/coach/apply" className="font-semibold text-turf">Get listed</Link></p>}
      <ul className="flex flex-col gap-3" data-testid="coach-results">
        {rows.map((c) => (
          <li key={c.coach_id}>
            <Link href={`/coaches/${c.coach_id}${c.clubs[0] && !c.independent ? `?club=${c.clubs[0].slug}` : ""}`} className="card flex items-center gap-3 p-4 hover:border-turf">
              <Avatar name={c.name} src={c.photo_version ? photoUrl(c.profile_id, c.photo_version) : null} size={48} />
              <div className="min-w-0 flex-1">
                <div className="break-words text-base font-bold">{c.name ?? "Coach"}</div>
                <div className="break-words text-sm text-muted">{c.sports.map((s) => sportLabel(s, names.get(s))).join(", ")}
                  {c.town ? ` · ${c.town}` : ""}{c.clubs.length ? ` · ${c.clubs.map((k) => k.name).join(", ")}` : ""}</div>
                <div className="text-xs text-muted">{[c.independent && "Independent", c.group_lessons && "Group lessons", c.qualifications > 0 && "Qualified"].filter(Boolean).join(" · ")}</div>
              </div>
              <span className="whitespace-nowrap text-[17px] font-bold">{c.from_usd != null ? "from " : ""}${Number(c.from_usd ?? c.price_usd).toFixed(0)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
