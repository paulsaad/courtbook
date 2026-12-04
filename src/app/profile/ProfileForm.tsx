"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import LevelSheet from "@/components/LevelSheet";
import { levelLabel } from "@/lib/levels";
import DeleteAccount from "./DeleteAccount";
import SignOutEverywhere from "./SignOutEverywhere";
import PlayingAreasSection from "./PlayingAreasSection";
import ProfilePhoto from "./ProfilePhoto";
import type { MyPhoto } from "@/lib/playerPhoto/myPhoto";
import type { Governorate } from "@/lib/geo";
import { LegalLinks } from "@/components/legal";
import { PHONE_HELP, PHONE_PRIVACY, checkDetails, detailsPatch, saveProblem } from "@/lib/playerDetails";
import { sportLabel } from "@/lib/labels";

type Initial = { name: string; phone: string; level: string; sports: string[]; email_notifications: boolean };
const LEVELS = [["beginner", "Beginner"], ["intermediate", "Intermediate"], ["advanced", "Advanced"]] as const;

type Manage = { staffHref: string | null; isAdmin: boolean; isCoach: boolean; email: string };

export default function ProfileForm({ initial, next, firstTime, sports, manage, levels: initialLevels, areas = [], photo }: { initial: Initial; next: string; firstTime: boolean; sports: { code: string; name_en: string }[]; manage: Manage; levels: Record<string, number>; areas?: Governorate[]; photo?: { userId: string } & MyPhoto }) {
  const router = useRouter();
  const [f, setF] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(firstTime);
  const [levels, setLevels] = useState<Record<string, number>>(initialLevels);
  const [sheet, setSheet] = useState<string | null>(null);          // sport being rated
  const [onboard, setOnboard] = useState<string[] | null>(null);   // first sign-in: sports still to rate
  const legacyName = (v: string) => LEVELS.find(([k]) => k === v)?.[1] ?? null;
  const sportName = (code: string) => sportLabel(code, sports.find((s) => s.code === code)?.name_en);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    // the same checks as the booking details step and the app: a phone is optional here, but a typed one must be a
    // full number, and it is saved in international form so a club can dial it
    const bad = checkDetails({ name: f.name, phone: f.phone }, ["name", "phone"], false);
    if (bad.name || bad.phone) { setError(bad.name ?? bad.phone ?? null); return; }
    setBusy(true);
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    const { error } = await supabase.from("profiles")
      .update({ ...detailsPatch({ name: f.name, phone: f.phone }, ["name", "phone"]), sports: f.sports, email_notifications: f.email_notifications })
      .eq("id", user!.id);
    if (error) { setBusy(false); setError(saveProblem(error)); return; }
    setBusy(false);
    if (firstTime) {
      const todo = f.sports.filter((sp) => levels[sp] == null);
      if (todo.length === 0) { router.replace(next); router.refresh(); return; }
      setOnboard(todo); setSheet(todo[0]); return;
    }
    setEditing(false); router.refresh();
  }
  function onSaved(sport: string, level: number | null) {
    setLevels((l) => { const n = { ...l }; if (level == null) delete n[sport]; else n[sport] = level; return n; });
    if (onboard) {
      const rest = onboard.filter((x) => x !== sport);
      setOnboard(rest.length ? rest : null);
      if (rest.length) { setSheet(rest[0]); return; }
      setSheet(null); router.replace(next); router.refresh(); return;
    }
    setSheet(null); router.refresh();
  }
  const sheetEl = sheet && (
    <LevelSheet sport={sheet} sportName={sportName(sheet)} current={levels[sheet] ?? null} legacy={levels[sheet] == null ? legacyName(initial.level) : null}
      onClose={() => { if (onboard) { onSaved(sheet, levels[sheet] ?? null); } else setSheet(null); }} onSaved={(lv) => onSaved(sheet, lv)} />
  );

  const toggleSport = (s: string) => setF({ ...f, sports: f.sports.includes(s) ? f.sports.filter((x) => x !== s) : [...f.sports, s] });
  const input = "rounded-xl border border-grid bg-white px-4 py-3 text-base outline-none focus:border-action";

  const row = (label: React.ReactNode, href: string) => (
    <Link href={href} className="flex items-center justify-between border-t border-grid px-4 py-4 text-base">{label}<span className="text-[#8a918e]">›</span></Link>
  );
  const initials = (initial.name || manage.email || "?").split(/[\s@]+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();

  if (!editing) return (
    <main className="mx-auto flex min-h-screen max-w-md md:max-w-2xl lg:max-w-[720px] flex-col gap-5 p-5 pt-12">
      <div className="flex flex-col items-center gap-2">
        {photo ? <ProfilePhoto userId={photo.userId} initials={initials} approved={photo.approved} pending={photo.pending} declined={photo.declined} /> : (
        <span className="flex h-28 w-28 items-center justify-center rounded-full border-4 border-white bg-turf text-[40px] font-extrabold text-white shadow-[0_0_0_1px_#e6e8e5]" aria-hidden="true">{initials}</span>
        )}
        <div className="text-2xl font-extrabold tracking-tight">{initial.name}</div>
        <div className="text-sm text-muted">{manage.email}{initial.phone ? ` · ${initial.phone}` : ""}</div>
        {/* H8: the chip's text may wrap at large text (it pushed the page 25 px sideways at 200 %) */}
        <button onClick={() => setEditing(true)} className="chip chip-wrap mt-1">Edit name, phone, sports</button>
      </div>
      <section className="flex flex-col gap-2.5">
        <h2 className="text-xl font-bold">Your sports</h2>
        <div className="flex flex-wrap gap-2">
          {initial.sports.map((sp) => (
            <button key={sp} onClick={() => setSheet(sp)} className="chip gap-2">
              {sportName(sp)} <span className="text-[#8a918e]">·</span>
              {levels[sp] != null ? <b className="text-turf">{levelLabel(levels[sp])}</b> : legacyName(initial.level) ? <b className="text-sand">{legacyName(initial.level)} · choose your number</b> : <b className="text-cedar">Set your level</b>}
            </button>
          ))}
          <button onClick={() => setEditing(true)} className="chip border-dashed border-cedar font-semibold text-cedar">+ Add a sport</button>
        </div>
        <Link href="/levels" className="text-sm text-muted">How levels work · <span className="font-semibold text-turf">Find your playing level</span></Link>
      </section>
      {sheetEl}
      <section className="card overflow-hidden">
        <div className="eyebrow px-4 pb-1.5 pt-3.5">Account</div>
        {row("Activity", "/notifications")}
        {row("Your bookings and matches", "/me")}
        {/* the page comes with #74 (BLOCKED_PATH there); the app has the same list on its Profile */}
        {row("Blocked players", "/profile/blocked")}
      </section>
      {!firstTime && areas.length > 0 && <PlayingAreasSection govs={areas} />}
      {(manage.staffHref || manage.isAdmin || manage.isCoach) && (
        <section className="card overflow-hidden">
          <div className="eyebrow px-4 pb-1.5 pt-3.5">You manage</div>
          {manage.staffHref && row("Staff calendar", manage.staffHref)}
          {manage.isAdmin && row("Admin: clubs & payments", "/admin")}
          {manage.isCoach && row("Coach profile", "/coach")}
        </section>
      )}
      {!manage.isCoach && <Link href="/coach" className="text-center text-sm text-muted">Are you a coach? <span className="font-semibold text-turf">Set up your coach profile</span></Link>}
      <form action="/auth/signout" method="post" className="text-center"><button className="py-2 text-[15px] font-semibold text-cedar">Sign out</button></form>
      <SignOutEverywhere />
      <DeleteAccount />
      <LegalLinks className="justify-center" />
    </main>
  );

  return (
    <main className="mx-auto flex min-h-screen max-w-md md:max-w-2xl lg:max-w-[720px] flex-col gap-5 p-5 pt-12">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight">{firstTime ? "Welcome. Who are you?" : "Edit profile"}</h1>
        <p className="mt-1 text-sm text-muted">Clubs see your name on your bookings.</p>
      </div>
      <form onSubmit={save} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1 text-sm">Name
          <input className={input} required autoComplete="name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </label>
        <label className="flex flex-col gap-1 text-sm">Contact phone (needed to book a court)
          <input className={input} inputMode="tel" autoComplete="tel" placeholder="03 123 456 or +961 3 123 456" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
          <span className="text-xs text-muted">{PHONE_HELP}</span>
          <span className="text-xs text-muted">{PHONE_PRIVACY}</span>
        </label>
        <fieldset className="flex flex-col gap-2 text-sm">
          <legend className="mb-1">Sports</legend>
          <div className="flex flex-wrap gap-2">
            {sports.map((sp) => (
              <button type="button" key={sp.code} onClick={() => toggleSport(sp.code)} className={`rounded-xl border px-4 py-2 ${f.sports.includes(sp.code) ? "border-ink bg-ink text-white" : "border-grid bg-white"}`}>{sp.name_en}</button>
            ))}
          </div>
        </fieldset>
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">{error}</p>}
        <button type="submit" disabled={busy} className="btn btn-primary">{busy ? "Saving…" : firstTime ? "Continue" : "Save"}</button>
        {!firstTime && <button type="button" onClick={() => setEditing(false)} className="btn btn-secondary">Cancel</button>}
        {firstTime && <p className="text-center text-xs text-muted">Next: your level for each sport (you can say “Not sure yet”).</p>}
      </form>
      {sheetEl}
    </main>
  );
}
