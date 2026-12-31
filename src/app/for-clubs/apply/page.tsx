import { redirect } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/load";
import { loadRefDataChecked as loadRefData, courtSports } from "@/lib/refData";
import ApplyForm, { type ApplicationForm } from "./ApplyForm";

export const metadata = { title: "Register your club · MatchSlot" };

const EMPTY: ApplicationForm = {
  id: null, status: "draft", revision: 0, kind: "new_club", target_club_slug: "", country: "LB", club_name: "", sports: [],
  description: "", town_id: "", district: "", governorate: "", address: "", lat: "", lng: "", phone: "", email: "", website: "",
  social: "", applicant_name: "", applicant_phone: "", relationship: "", verification_method: "", evidence: "", declaration: false, verification_code: "",
  decision_reason: null,
};

/** Club registration (Paul's brief WS3–WS4): one sign-in for players and club owners, so this asks the person to sign in
 *  first. A new application, or ?id= one of the person's own drafts or applications sent back for changes. */
export default async function ApplyPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const { id } = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(id ? `/for-clubs/apply?id=${id}` : "/for-clubs/apply")}`);
  const ref = await loadRefData(supabase);
  const { data: claim } = await supabase.rpc("claimable_clubs");
  let initial: ApplicationForm = { ...EMPTY, applicant_name: "" };
  if (id && /^[0-9a-f-]{36}$/i.test(id)) {
    const { data } = loaded(await supabase.rpc("my_club_application", { p_id: id }), "your application");
    const a = data as Record<string, unknown> | null;
    if (!a) return <Shell><p className="text-[15px]">This application isn&apos;t available. <Link className="font-semibold text-turf underline" href="/for-clubs/applications">Your applications</Link></p></Shell>;
    if (a.status !== "draft" && a.status !== "changes_requested") redirect("/for-clubs/applications");
    let governorate = "", district = "";
    if (a.town_id) {
      const { data: t } = await supabase.from("towns").select("district_code").eq("id", a.town_id as string).maybeSingle();
      district = (t?.district_code as string | undefined) ?? "";
      governorate = ref.areas.find((g) => g.districts.some((d) => d.code === district))?.code ?? "";
    }
    const s = (k: string) => (a[k] == null ? "" : String(a[k]));
    initial = {
      id: s("id"), status: s("status"), revision: Number(a.revision ?? 0), kind: a.kind === "claim" ? "claim" : "new_club",
      target_club_slug: s("target_club_slug"), country: s("country") || "LB", club_name: s("club_name"),
      sports: (a.sports as string[] | null) ?? [], description: s("description"), town_id: s("town_id"), district, governorate,
      address: s("address"), lat: s("lat"), lng: s("lng"), phone: s("phone"), email: s("email"), website: s("website"), social: s("social"),
      applicant_name: s("applicant_name"), applicant_phone: s("applicant_phone"), relationship: s("relationship"),
      verification_method: s("verification_method"), evidence: s("evidence"), declaration: !!a.declaration_at, verification_code: s("verification_code"),
      decision_reason: a.status === "changes_requested" ? s("decision_reason") || null : null,
    };
  }
  return (
    <Shell>
      <ApplyForm initial={initial} areas={ref.areas} sports={courtSports(ref.sports)} claimable={((claim ?? []) as { slug: string; name: string }[])} />
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main id="main" className="mx-auto flex min-h-screen max-w-md flex-col gap-5 p-5 pt-8 pb-28 md:max-w-2xl lg:max-w-3xl lg:pt-14">
      <Link href="/for-clubs" className="text-sm text-muted">‹ For clubs</Link>
      <div>
        <p className="text-[13px] font-semibold uppercase tracking-[0.12em] text-turf">Club Owner</p>
        <h1 className="mt-1 text-[28px] font-semibold leading-tight tracking-[-0.02em] lg:text-[36px]">Register your club</h1>
        <p className="mt-2 text-[15px] text-muted">Three short steps. MatchSlot checks the application, then you set the club up and publish it.</p>
      </div>
      {children}
    </main>
  );
}
