"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { friendlyError } from "@/lib/types";
import type { Governorate, Sport, Town } from "@/lib/geo";
import { COACH_STATUS_LABEL, LEVELS, type CoachAppStatus } from "@/lib/coaching";

type AppData = { sports: string[]; levels: string[]; town_id: string; bio: string | null; whatsapp: string | null; price_usd: number };
export type MyApplication = {
  application?: { id: string; status: CoachAppStatus; revision: number; data: AppData; reason: string | null; submitted_at: string } | null;
  coach?: { id: string; sports: string[]; levels: string[]; town_id: string | null; bio: string | null; whatsapp: string | null; price_usd: number; independent_at: string | null; blocked: boolean } | null;
};
const input = "min-h-11 rounded-xl border border-grid bg-white px-3 py-2.5 text-base outline-none focus:border-action";
const chip = (on: boolean) => `min-h-11 rounded-xl border px-3 py-2 text-sm ${on ? "border-turf bg-turf text-white" : "border-grid bg-white"}`;

/** Sports → levels → town → price → about → WhatsApp → declaration → Send; then the status. A request for changes
 *  reopens the same form with MatchSlot's note; a stale form is refused by the database ("changed in the meantime"). */
export default function CoachApplyForm({ mine, areas, sports }: { mine: MyApplication; areas: Governorate[]; sports: Sport[] }) {
  const router = useRouter();
  const app = mine.application ?? null;
  const coach = mine.coach ?? null;
  const editable = !app || ["changes_requested", "rejected", "withdrawn"].includes(app.status);
  const seed: AppData = app?.data ?? { sports: coach?.sports ?? [], levels: coach?.levels ?? [], town_id: coach?.town_id ?? "", bio: coach?.bio ?? "", whatsapp: coach?.whatsapp ?? "", price_usd: coach?.price_usd ?? 0 };
  const [v, setV] = useState<AppData>(seed);
  const [gov, setGov] = useState("");
  const [district, setDistrict] = useState("");
  const [towns, setTowns] = useState<Town[]>([]);
  const [declared, setDeclared] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toggle = (k: "sports" | "levels", x: string) => setV({ ...v, [k]: v[k].includes(x) ? v[k].filter((y) => y !== x) : [...v[k], x] });

  async function loadTowns(d: string) {
    const { data } = await createClient().from("towns").select("id, district_code, name_en, name_ar").eq("district_code", d).order("name_en");
    setTowns((data ?? []) as Town[]);
  }
  async function send() {
    setBusy(true); setError(null);
    const resubmit = app?.status === "changes_requested";
    const { error } = await createClient().rpc("submit_coach_application", {
      p_id: resubmit ? app!.id : null, p_revision: resubmit ? app!.revision : null,
      p_data: { ...v, price_usd: Number(v.price_usd), declaration: declared },
    });
    setBusy(false);
    if (error) { setError(friendlyError(error.message)); return; }
    router.refresh();
  }
  async function withdraw() {
    if (!app) return;
    setBusy(true); setError(null);
    const { error } = await createClient().rpc("withdraw_coach_application", { p_id: app.id, p_revision: app.revision });
    setBusy(false);
    if (error) { setError(friendlyError(error.message)); return; }
    router.refresh();
  }

  if (coach?.independent_at) {
    return <section className="card flex flex-col gap-2 p-4" data-testid="coach-approved">
      <p className="font-medium">You are listed as an independent coach.</p>
      <Link href="/coach/workspace" className="text-action underline">Open your coach workspace</Link>
    </section>;
  }
  if (coach?.blocked) return <p role="alert" className="card p-4">Your coach profile is blocked. Contact MatchSlot.</p>;

  return (
    <>
      {app && (
        <section className="card flex flex-col gap-1 p-4" data-testid="coach-app-status">
          <p><span className="text-muted">Status: </span><b>{COACH_STATUS_LABEL[app.status]}</b></p>
          {app.reason && app.status !== "approved" && <p className="text-sm"><span className="text-muted">MatchSlot: </span>{app.reason}</p>}
          {app.status === "submitted" && <>
            <p className="text-sm text-muted">MatchSlot reviews it and tells you in your notifications. Until then you are not listed on your own.</p>
            <button type="button" disabled={busy} onClick={withdraw} className="self-start text-sm underline">Withdraw the application</button>
          </>}
        </section>
      )}
      {!app && <p className="text-muted">Players find independent coaches by sport, town and price, and contact you on WhatsApp. MatchSlot checks each application before listing it.{coach ? " Your coach profile is filled in below; your club listings stay as they are." : ""}</p>}
      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">{error}</p>}
      {editable && (
        <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); send(); }}>
          <fieldset className="flex flex-col gap-2"><legend className="mb-1 font-medium">Sports you coach</legend>
            <div className="flex flex-wrap gap-2">{sports.map((s) => <button type="button" key={s.code} aria-pressed={v.sports.includes(s.code)} className={chip(v.sports.includes(s.code))} onClick={() => toggle("sports", s.code)}>{s.name_en}</button>)}</div>
          </fieldset>
          <fieldset className="flex flex-col gap-2"><legend className="mb-1 font-medium">Levels</legend>
            <div className="flex flex-wrap gap-2">{LEVELS.map((l) => <button type="button" key={l.value} aria-pressed={v.levels.includes(l.value)} className={chip(v.levels.includes(l.value))} onClick={() => toggle("levels", l.value)}>{l.label}</button>)}</div>
          </fieldset>
          <fieldset className="flex flex-col gap-2"><legend className="mb-1 font-medium">Where you coach</legend>
            {v.town_id && !district && <p className="text-sm text-muted">Town chosen. Choose again below to change it.</p>}
            <select aria-label="Governorate" className={input} value={gov} onChange={(e) => { setGov(e.target.value); setDistrict(""); setTowns([]); }}>
              <option value="">Governorate</option>{areas.map((g) => <option key={g.code} value={g.code}>{g.name_en}</option>)}
            </select>
            <select aria-label="District" className={input} value={district} disabled={!gov} onChange={(e) => { setDistrict(e.target.value); if (e.target.value) loadTowns(e.target.value); }}>
              <option value="">District</option>{areas.find((g) => g.code === gov)?.districts.map((d) => <option key={d.code} value={d.code}>{d.name_en}</option>)}
            </select>
            <select aria-label="Town" className={input} value={towns.some((t) => t.id === v.town_id) ? v.town_id : ""} disabled={!district} onChange={(e) => setV({ ...v, town_id: e.target.value })}>
              <option value="">Town</option>{towns.map((t) => <option key={t.id} value={t.id}>{t.name_en}{t.name_ar ? ` · ${t.name_ar}` : ""}</option>)}
            </select>
          </fieldset>
          <label className="flex flex-col gap-1 font-medium">Usual price per hour (USD)
            <input className={input} inputMode="decimal" value={String(v.price_usd)} onChange={(e) => setV({ ...v, price_usd: e.target.value as unknown as number })} />
          </label>
          <label className="flex flex-col gap-1 font-medium">About you <span className="text-sm font-normal text-muted">experience, qualifications, what a lesson looks like</span>
            <textarea className={input} rows={4} maxLength={1000} value={v.bio ?? ""} onChange={(e) => setV({ ...v, bio: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1 font-medium">WhatsApp number <span className="text-sm font-normal text-muted">(optional: players contact you here)</span>
            <input className={input} type="tel" autoComplete="tel" value={v.whatsapp ?? ""} placeholder="+961 3 123 456" onChange={(e) => setV({ ...v, whatsapp: e.target.value })} />
          </label>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1 h-5 w-5" checked={declared} onChange={(e) => setDeclared(e.target.checked)} />
            I coach these sports myself, the details are true, and I follow MatchSlot&apos;s community rules.</label>
          <button type="submit" disabled={busy} className="rounded-xl bg-action px-4 py-3 font-medium text-white disabled:opacity-50">{busy ? "Sending…" : app?.status === "changes_requested" ? "Send again" : "Send to MatchSlot"}</button>
        </form>
      )}
    </>
  );
}
