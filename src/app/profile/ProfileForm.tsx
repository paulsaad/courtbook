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

/**
 * Profile, and the name step (approved onboarding, 4 Dec): nothing is required at sign-up. A person without a name sees
 * their Profile like anyone else (account card, Sign out, Account settings with Delete account), with an optional
 * "Add your name". The name is asked only when an activity needs it (joining or posting a game: `asked`, with `next`),
 * as a name-only step with "Not now" and "Sign out"; after saving it goes back to that page, where the person taps Join or
 * Post themselves (nothing is done on their behalf). Sports and levels stay optional, from Profile.
 */
export default function ProfileForm({ initial, next, firstTime, asked = false, sports, manage, levels: initialLevels, areas = [], photo }: { initial: Initial; next: string; firstTime: boolean; asked?: boolean; sports: { code: string; name_en: string }[]; manage: Manage; levels: Record<string, number>; areas?: Governorate[]; photo?: { userId: string } & MyPhoto }) {
  const router = useRouter();
  const [f, setF] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(firstTime && asked);
  const nameStep = firstTime && asked;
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
    const fields: ("name" | "phone")[] = nameStep ? ["name"] : ["name", "phone"];
    const bad = checkDetails({ name: f.name, phone: f.phone }, fields, false);
    if (bad.name || bad.phone) { setError(bad.name ?? bad.phone ?? null); return; }
    setBusy(true);
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    const { error } = await supabase.from("profiles")
      .update(nameStep ? detailsPatch({ name: f.name }, ["name"]) : { ...detailsPatch({ name: f.name, phone: f.phone }, ["name", "phone"]), sports: f.sports, email_notifications: f.email_notifications })
      .eq("id", user!.id);
    if (error) { setBusy(false); setError(saveProblem(error)); return; }
    setBusy(false);
    if (nameStep) { router.replace(next); router.refresh(); return; }   // back to the game: the person taps Join or Post
    if (firstTime) {
      const todo = f.sports.filter((sp) => levels[sp] == null);
      if (todo.length === 0) { setEditing(false); router.refresh(); return; }   // optional setup from Profile: back to Profile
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
      setSheet(null); setEditing(false); router.refresh(); return;
    }
    setSheet(null); router.refresh();
  }
  const sheetEl = sheet && (
    <LevelSheet sport={sheet} sportName={sportName(sheet)} current={levels[sheet] ?? null} legacy={levels[sheet] == null ? legacyName(initial.level) : null}
      onClose={() => { if (onboard) { onSaved(sheet, levels[sheet] ?? null); } else setSheet(null); }} onSaved={(lv) => onSaved(sheet, lv)} />
  );

  const toggleSport = (s: string) => setF({ ...f, sports: f.sports.includes(s) ? f.sports.filter((x) => x !== s) : [...f.sports, s] });
  const input = "h-[52px] rounded-[14px] border border-[#c9cfcb] bg-white px-4 text-base outline-none focus:border-turf focus-visible:outline-2 focus-visible:outline-turf";

  const row = (label: React.ReactNode, href: string) => (
    <Link href={href} className="flex min-h-[52px] items-center justify-between border-t border-grid px-4 py-3.5 text-base">{label}<span aria-hidden="true" className="text-muted">›</span></Link>
  );
  const initials = (initial.name || manage.email || "?").split(/[\s@]+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();

  if (!editing) return (
    // Website visual design v1 (approved 4 Dec): the account card first (who is signed in, Sign out as an outlined red
    // button, not a warning); Account settings is a section of Profile (decision B, #account); destructive actions last.
    <main className="mx-auto flex min-h-screen max-w-md md:max-w-2xl lg:max-w-[880px] flex-col gap-5 p-5 pt-8 lg:gap-6 lg:py-12">
      <h1 className="text-[28px] font-bold tracking-[-0.02em] lg:text-[36px]">Profile</h1>
      <section className="card flex flex-col gap-4 p-5 lg:gap-5 lg:p-7" aria-label="Your account">
        <div className="flex flex-wrap items-center gap-4">
          {photo ? <ProfilePhoto userId={photo.userId} initials={initials} approved={photo.approved} pending={photo.pending} declined={photo.declined} /> : (
          <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-turf text-[22px] font-semibold text-white lg:h-20 lg:w-20 lg:text-[26px]" aria-hidden="true">{initials}</span>
          )}
          <div className="min-w-0 flex-1">
            <div className="text-[20px] font-bold leading-tight lg:text-[24px]">{initial.name || "Your profile"}</div>
            <div className="mt-1 text-[13px] text-muted">Signed in as</div>
            <div className="break-all text-[14px] text-ink">{manage.email}{initial.phone ? ` · ${initial.phone}` : ""}</div>
          </div>
        </div>
        <div className="flex gap-3 lg:max-w-[420px]">
          {/* H8: the label may wrap at large text */}
          <button onClick={() => setEditing(true)} className="btn btn-secondary chip-wrap flex-1 py-3 text-[15px]">Edit profile</button>
          <form action="/auth/signout" method="post" className="flex-1"><button className="btn btn-signout py-3 text-[15px]">Sign out</button></form>
        </div>
      </section>
      {!initial.name && (
        <section className="flex flex-col gap-3 rounded-[16px] bg-turf-soft p-4 lg:flex-row lg:items-center lg:justify-between lg:p-5" aria-label="Your name">
          <p className="text-[15px] text-turf">Optional for now. Players see your name when you join or post a game, so we&apos;ll ask then.</p>
          <button onClick={() => setEditing(true)} className="btn btn-primary shrink-0 py-3 text-[15px] lg:w-auto lg:px-6">Add your name</button>
        </section>
      )}
      <section className="flex flex-col gap-2.5">
        <h2 className="text-[18px] font-bold lg:text-[20px]">Your sports</h2>
        <div className="flex flex-wrap gap-2">
          {initial.sports.map((sp) => (
            <button key={sp} onClick={() => setSheet(sp)} className="chip gap-2">
              {sportName(sp)} <span className="text-muted">·</span>
              {levels[sp] != null ? <b className="font-semibold text-turf">{levelLabel(levels[sp])}</b> : legacyName(initial.level) ? <b className="font-semibold text-sand">{legacyName(initial.level)} · choose your number</b> : <b className="font-semibold text-cedar">Set your level</b>}
            </button>
          ))}
          <button onClick={() => setEditing(true)} className="chip border-dashed border-turf font-semibold text-turf">+ Add sport</button>
        </div>
        <Link href="/levels" className="text-sm text-muted">How levels work · <span className="font-semibold text-turf">Find your playing level</span></Link>
      </section>
      {sheetEl}
      <section className="card overflow-hidden">
        <h2 className="eyebrow px-4 pb-1.5 pt-3.5">Your activity</h2>
        {row("Notifications", "/notifications")}
        {row("Your bookings and games", "/me")}
        {/* the page comes with #74 (BLOCKED_PATH there); the app has the same list on its Profile */}
        {row("Blocked players", "/profile/blocked")}
      </section>
      {!firstTime && areas.length > 0 && <PlayingAreasSection govs={areas} />}
      {(manage.staffHref || manage.isAdmin || manage.isCoach) && (
        <section className="card overflow-hidden">
          <h2 className="eyebrow px-4 pb-1.5 pt-3.5">You manage</h2>
          {manage.staffHref && row("Staff calendar", manage.staffHref)}
          {manage.isAdmin && row("Admin: clubs & payments", "/admin")}
          {manage.isCoach && row("Coach profile", "/coach")}
        </section>
      )}
      {!manage.isCoach && <Link href="/coach" className="text-center text-sm text-muted">Are you a coach? <span className="font-semibold text-turf">Set up your coach profile</span></Link>}
      <section id="account" className="flex scroll-mt-28 flex-col gap-3" aria-labelledby="account-settings">
        <h2 id="account-settings" className="text-[18px] font-bold lg:text-[20px]">Account settings</h2>
        <SignOutEverywhere />
        <DeleteAccount />
      </section>
      <LegalLinks className="justify-center" />
    </main>
  );

  if (nameStep) return (
    <main className="mx-auto flex min-h-screen max-w-md md:max-w-2xl lg:max-w-[720px] flex-col gap-5 p-5 pt-12">
      <div>
        <h1 className="text-[28px] font-bold tracking-[-0.02em]">What should players call you?</h1>
        <p className="mt-1 text-[15px] text-muted">Players in your games see this name. You can change it any time.</p>
      </div>
      <form onSubmit={save} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5 text-sm font-medium">Name
          <input className={input} required autoComplete="name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </label>
        {error && <p role="alert" className="rounded-xl bg-[#fdf2f2] px-3.5 py-2.5 text-sm text-danger">{error}</p>}
        <button type="submit" disabled={busy} className="btn btn-primary">{busy ? "Saving…" : "Continue"}</button>
        <button type="button" onClick={() => { router.replace(next); }} className="btn btn-secondary">Skip for now</button>
      </form>
      <form action="/auth/signout" method="post" className="text-center text-[14px] text-muted">
        Signed in as <span className="font-medium text-ink">{manage.email}</span> · Not you?{" "}
        <button className="min-h-11 font-semibold text-cedar">Sign out</button>
      </form>
    </main>
  );

  return (
    <main className="mx-auto flex min-h-screen max-w-md md:max-w-2xl lg:max-w-[720px] flex-col gap-5 p-5 pt-12">
      <div>
        <h1 className="text-[28px] font-bold tracking-[-0.02em]">{firstTime ? "Your profile" : "Edit profile"}</h1>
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
              <button type="button" key={sp.code} onClick={() => toggleSport(sp.code)} className={`chip ${f.sports.includes(sp.code) ? "chip-on" : ""}`} aria-pressed={f.sports.includes(sp.code)}>{sp.name_en}</button>
            ))}
          </div>
        </fieldset>
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">{error}</p>}
        <button type="submit" disabled={busy} className="btn btn-primary">{busy ? "Saving…" : "Save"}</button>
        <button type="button" onClick={() => setEditing(false)} className="btn btn-secondary">Cancel</button>
        <p className="text-center text-xs text-muted">Sports and levels are optional. After saving you can set a level for each sport, or choose “Not sure yet”.</p>
      </form>
      {sheetEl}
    </main>
  );
}
