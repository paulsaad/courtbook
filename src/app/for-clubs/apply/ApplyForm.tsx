"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Governorate, Sport, Town } from "@/lib/geo";
import { DECLARATION_TEXT, RELATIONSHIP_LABEL, STEPS, VERIFICATION, applyError, missingLabels, stepData, stepOf, stepProblems, type Relationship } from "@/lib/clubApply";

export type ApplicationForm = {
  id: string | null; status: string; revision: number; kind: "new_club" | "claim"; target_club_slug: string;
  country: string; club_name: string; sports: string[]; description: string;
  town_id: string; district: string; governorate: string; address: string; lat: string; lng: string;
  phone: string; email: string; website: string; social: string;
  applicant_name: string; applicant_phone: string; relationship: string; verification_method: string; evidence: string;
  declaration: boolean;
  /** 0154: the town is not in the list (the address then names it) */
  town_missing?: boolean;
  verification_code: string; decision_reason: string | null;
};

const input = "min-h-11 w-full rounded-xl border border-grid bg-white px-3 text-[15px] focus-visible:outline-2 focus-visible:outline-turf aria-[invalid=true]:border-cedar";
const label = "flex flex-col gap-1 text-sm font-medium text-ink";

/** The three steps (Paul's brief WS4): club details, location and contact, ownership. Each "Continue" saves the step
 *  on MatchSlot (club_application_save), so a person can stop and come back; "Send to MatchSlot" submits once
 *  (club_application_submit with the revision shown: a second click answers the first). Nothing here grants anything. */
export default function ApplyForm({ initial, areas, sports, claimable }: {
  initial: ApplicationForm; areas: Governorate[]; sports: Sport[]; claimable: { slug: string; name: string }[];
}) {
  const router = useRouter();
  const [v, setV] = useState<ApplicationForm>(initial);
  const requestId = useRef<string | null>(typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : null);
  const [step, setStep] = useState<1 | 2 | 3 | 4>(initial.id && initial.status === "changes_requested" ? 4 : 1);
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [missing, setMissing] = useState<string[]>([]);
  const [towns, setTowns] = useState<Town[]>([]);
  // Paul (16 Dec): the declaration covers the details as entered; any edit of steps 1-3 unticks it, so it is confirmed again
  const set = (k: keyof ApplicationForm, val: unknown) =>
    setV((o) => ({ ...o, [k]: val, ...(k !== "declaration" && o[k] !== val ? { declaration: false } : {}) }));
  const districts = areas.find((g) => g.code === v.governorate)?.districts ?? [];

  async function loadTowns(d: string) {
    const { data } = await createClient().from("towns").select("id, district_code, name_en, name_ar").eq("district_code", d).order("name_en");
    setTowns((data ?? []) as Town[]);
  }

  async function saveStep(n: 1 | 2 | 3): Promise<boolean> {
    const p = stepProblems(n, v as unknown as Record<string, unknown>);
    setProblems(p); setError(null);
    if (Object.keys(p).length) return false;
    setBusy(true);
    try {
      const data0 = stepData(n, v as unknown as Record<string, unknown>);
      // the first save carries this form's request id: a retry after a lost answer continues the same application
      // R6: a later save names the revision this screen last saw, so a change made elsewhere is never overwritten
      const p_data = v.id ? { ...data0, revision: v.revision } : requestId.current ? { ...data0, request_id: requestId.current } : data0;
      const { data, error: e } = await createClient().rpc("club_application_save", { p_id: v.id, p_step: n, p_data });
      if (e) { setError(applyError(e)); return false; }
      const r = data as { id: string; status: string; revision: number; missing: string | null; declared?: boolean };
      // Paul (16 Dec): changed club details clear the declaration on the server (declared: false); the box then shows it
      // unticked. A local untick (any edit) is never undone by the answer.
      setV((o) => ({ ...o, id: r.id, status: r.status, revision: r.revision, declaration: o.declaration && r.declared !== false }));
      setMissing((r.missing ?? "").split(",").map((s) => s.trim()).filter(Boolean));
      if (!v.id) router.replace(`/for-clubs/apply?id=${r.id}`, { scroll: false });
      return true;
    } catch { setError("You seem to be offline. Nothing was saved; try again."); return false; }
    finally { setBusy(false); }
  }

  async function submit() {
    if (!v.id) return;
    setBusy(true); setError(null);
    try {
      const { data, error: e } = await createClient().rpc("club_application_submit", { p_id: v.id, p_revision: v.revision });
      if (e) {
        setError(applyError(e));
        if (e.message === "application_incomplete" && e.details) {
          const items = e.details.split(",").map((s) => s.trim());
          setMissing(items); setStep(stepOf(items[0]));
        }
        return;
      }
      const r = data as { status: string; revision: number };
      // tell MatchSlot now (best effort; the scheduled sender retries anyway)
      fetch("/api/club-applications/notify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: v.id }) }).catch(() => {});
      router.push(`/for-clubs/applications?sent=${v.id}&r=${r.revision}`);
    } catch { setError("You seem to be offline. The application was not sent; try again."); }
    finally { setBusy(false); }
  }

  const next = async (n: 1 | 2 | 3) => { if (await saveStep(n)) setStep((n + 1) as 2 | 3 | 4); };
  const field = (k: string) => ({ "aria-invalid": problems[k] ? true : undefined, "aria-describedby": problems[k] ? `${k}-err` : undefined });
  const err = (k: string) => problems[k] ? <span id={`${k}-err`} className="text-[13px] font-normal text-cedar">{problems[k]}</span> : null;
  const method = VERIFICATION.find((m) => m.value === v.verification_method);

  return (
    <div className="flex flex-col gap-5">
      <ol className="flex gap-2" aria-label="Steps">
        {STEPS.map((s) => (
          <li key={s.n} className="flex-1">
            <button type="button" disabled={busy || !v.id && s.n > 1} onClick={() => setStep(s.n)} aria-current={step === s.n ? "step" : undefined}
              className={`flex w-full flex-col gap-1 rounded-xl border px-3 py-2 text-start text-[13px] ${step === s.n ? "border-turf bg-turf-soft text-turf" : "border-grid text-muted"} disabled:opacity-60`}>
              <span className="font-semibold">{s.n}. {s.title}</span>
            </button>
          </li>
        ))}
      </ol>

      {v.status === "changes_requested" && v.decision_reason && (
        <div role="status" className="rounded-2xl border border-sand bg-sand/10 p-4 text-sm"><p className="font-semibold">MatchSlot asked for a change</p><p className="mt-1">{v.decision_reason}</p></div>
      )}
      {error && <p role="alert" className="rounded-xl border border-cedar/40 bg-cedar/5 p-3 text-sm text-cedar">{error}</p>}

      {step === 1 && (
        <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); next(1); }} aria-labelledby="s1">
          <h2 id="s1" className="text-lg font-semibold">Club details</h2>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">Is your club already on MatchSlot?</legend>
            <label className="flex items-center gap-2 text-[15px]"><input type="radio" name="kind" checked={v.kind === "new_club"} onChange={() => set("kind", "new_club")} /> No, add a new club</label>
            {claimable.length > 0 && <label className="flex items-center gap-2 text-[15px]"><input type="radio" name="kind" checked={v.kind === "claim"} onChange={() => set("kind", "claim")} /> Yes, it is listed without an owner</label>}
          </fieldset>
          {v.kind === "claim" ? (
            <label className={label}>Your club
              <select className={input} value={v.target_club_slug} onChange={(e) => set("target_club_slug", e.target.value)} {...field("target_club_slug")}>
                <option value="">Choose the club</option>{claimable.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
              </select>{err("target_club_slug")}
            </label>
          ) : (
            <label className={label}>Club name
              <input className={input} value={v.club_name} maxLength={80} autoComplete="organization" onChange={(e) => set("club_name", e.target.value)} {...field("club_name")} />{err("club_name")}
            </label>
          )}
          <label className={label}>Country
            <select className={input} value={v.country} onChange={(e) => set("country", e.target.value)}><option value="LB">Lebanon</option></select>
            <span className="text-[13px] font-normal text-muted">MatchSlot is open to clubs in Lebanon for now.</span>
          </label>
          <fieldset className="flex flex-col gap-2" {...field("sports")}>
            <legend className="mb-1 text-sm font-medium">Sports played at the club</legend>
            <div className="flex flex-wrap gap-2">
              {sports.filter((s) => s.active).map((s) => {
                const on = v.sports.includes(s.code);
                return <label key={s.code} className={`inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-full border px-3 text-sm ${on ? "border-turf bg-turf-soft text-turf" : "border-grid"}`}>
                  <input type="checkbox" className="sr-only" checked={on} onChange={() => set("sports", on ? v.sports.filter((x) => x !== s.code) : [...v.sports, s.code])} />{s.name_en}
                </label>;
              })}
            </div>{err("sports")}
          </fieldset>
          <label className={label}>A few words about the club <span className="font-normal text-muted">(optional)</span>
            <textarea className={`${input} min-h-24 py-2`} maxLength={600} value={v.description} onChange={(e) => set("description", e.target.value)} {...field("description")} />{err("description")}
          </label>
          <button disabled={busy} className="btn btn-primary min-h-12">{busy ? "Saving…" : "Continue"}</button>
        </form>
      )}

      {step === 2 && (
        <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); next(2); }} aria-labelledby="s2">
          <h2 id="s2" className="text-lg font-semibold">Location and contact</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className={label}>Governorate
              <select className={input} value={v.governorate} onChange={(e) => { set("governorate", e.target.value); set("district", ""); set("town_id", ""); setTowns([]); }}>
                <option value="">Choose</option>{areas.map((g) => <option key={g.code} value={g.code}>{g.name_en}</option>)}
              </select>
            </label>
            <label className={label}>District
              <select className={input} value={v.district} disabled={!v.governorate} onChange={(e) => { set("district", e.target.value); set("town_id", ""); if (e.target.value) loadTowns(e.target.value); }}>
                <option value="">Choose</option>{districts.map((d) => <option key={d.code} value={d.code}>{d.name_en}</option>)}
              </select>
            </label>
            <label className={label}>Town
              <select className={input} value={v.town_missing ? "__missing" : v.town_id} disabled={!v.district} onFocus={() => { if (v.district && towns.length === 0) loadTowns(v.district); }}
                onChange={(e) => { const missingTown = e.target.value === "__missing"; set("town_missing", missingTown); set("town_id", missingTown ? "" : e.target.value); }}>
                <option value="">Choose</option>{towns.map((t) => <option key={t.id} value={t.id}>{t.name_en}{t.name_ar ? ` · ${t.name_ar}` : ""}</option>)}
                <option value="__missing">My town isn&apos;t listed</option>
              </select>
            </label>
          </div>
          <label className={label}>{v.town_missing ? "Town and street" : "Street address"}
            {v.kind === "claim" || (v.town_id && !v.town_missing)
              ? <span className="font-normal text-muted">(optional: the town is enough)</span>
              : v.town_missing ? <span className="font-normal text-muted">Write the town&apos;s name (and the street, if you like). MatchSlot adds the town to the list.</span>
              : <span className="font-normal text-muted">Choose the town above, or write the address here</span>}
            <input className={input} value={v.address} maxLength={200} autoComplete="street-address" placeholder={v.town_missing ? "e.g. Tourza, main road" : undefined} onChange={(e) => set("address", e.target.value)} {...field("address")} />{err("address")}
          </label>
          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm font-medium">Map point <span className="font-normal text-muted">(optional; latitude and longitude, from Google Maps: press and hold on the club)</span></legend>
            <div className="grid grid-cols-2 gap-3">
              <label className={label}><span className="sr-only">Latitude</span><input className={input} inputMode="decimal" placeholder="Latitude, e.g. 34.2553" value={v.lat} onChange={(e) => set("lat", e.target.value)} {...field("lat")} />{err("lat")}</label>
              <label className={label}><span className="sr-only">Longitude</span><input className={input} inputMode="decimal" placeholder="Longitude, e.g. 35.6586" value={v.lng} onChange={(e) => set("lng", e.target.value)} {...field("lng")} />{err("lng")}</label>
            </div>
          </fieldset>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={label}>Club phone{v.kind === "claim" && <span className="font-normal text-muted"> (optional)</span>}
              <input className={input} type="tel" autoComplete="tel" placeholder="+961 3 123 456" value={v.phone} onChange={(e) => set("phone", e.target.value)} {...field("phone")} />{err("phone")}
            </label>
            <label className={label}>Club email <span className="font-normal text-muted">(optional)</span>
              <input className={input} type="email" autoComplete="email" value={v.email} onChange={(e) => set("email", e.target.value)} {...field("email")} />{err("email")}
            </label>
            <label className={label}>Website <span className="font-normal text-muted">(optional)</span>
              <input className={input} type="url" placeholder="https://" value={v.website} onChange={(e) => set("website", e.target.value)} {...field("website")} />{err("website")}
            </label>
            <label className={label}>Instagram or Facebook <span className="font-normal text-muted">(optional)</span>
              <input className={input} placeholder="@yourclub" value={v.social} maxLength={200} onChange={(e) => set("social", e.target.value)} />
            </label>
          </div>
          <div className="flex gap-3"><button type="button" className="btn btn-secondary min-h-12 flex-1" onClick={() => setStep(1)}>Back</button><button disabled={busy} className="btn btn-primary min-h-12 flex-1">{busy ? "Saving…" : "Continue"}</button></div>
        </form>
      )}

      {step === 3 && (
        <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); next(3); }} aria-labelledby="s3">
          <h2 id="s3" className="text-lg font-semibold">Ownership</h2>
          <p className="text-sm text-muted">MatchSlot checks that you represent the club before you can manage it. No formal paperwork is required; choose the check that suits you.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={label}>Your full name
              <input className={input} autoComplete="name" maxLength={80} value={v.applicant_name} onChange={(e) => set("applicant_name", e.target.value)} {...field("applicant_name")} />{err("applicant_name")}
            </label>
            <label className={label}>Your phone
              <input className={input} type="tel" autoComplete="tel" value={v.applicant_phone} onChange={(e) => set("applicant_phone", e.target.value)} {...field("applicant_phone")} />{err("applicant_phone")}
            </label>
          </div>
          <fieldset className="flex flex-col gap-2" {...field("relationship")}>
            <legend className="mb-1 text-sm font-medium">Your relationship to the club</legend>
            {(Object.keys(RELATIONSHIP_LABEL) as Relationship[]).map((k) => (
              <label key={k} className="flex items-center gap-2 text-[15px]"><input type="radio" name="relationship" checked={v.relationship === k} onChange={() => set("relationship", k)} /> {RELATIONSHIP_LABEL[k]}</label>
            ))}{err("relationship")}
          </fieldset>
          <fieldset className="flex flex-col gap-2" {...field("verification_method")}>
            <legend className="mb-1 text-sm font-medium">How MatchSlot can verify <span className="font-normal text-muted">(optional: MatchSlot verifies anyway, usually by calling the club&apos;s public number)</span></legend>
            {VERIFICATION.map((m) => (
              <label key={m.value} className={`flex gap-3 rounded-xl border p-3 text-[15px] ${v.verification_method === m.value ? "border-turf bg-turf-soft" : "border-grid"}`}>
                <input type="radio" name="verification" className="mt-1" checked={v.verification_method === m.value} onChange={() => set("verification_method", m.value)} />
                <span><span className="font-medium">{m.label}</span><span className="block text-sm text-muted">{m.help}</span></span>
              </label>
            ))}{err("verification_method")}
          </fieldset>
          {v.verification_method === "official_page_code" && (
            <p className="rounded-xl border border-grid bg-paper p-3 text-sm">Your code: <b className="font-mono text-base tracking-wider" data-testid="verification-code">{v.verification_code}</b>. Keep it posted until MatchSlot has checked it.</p>
          )}
          <label className={label}>{method?.value === "registration_number" ? "Registration number and registered name" : method?.value === "official_page_code" ? "The page where you posted the code" : method?.value === "club_phone_callback" ? "Where the club's public number is listed" : "Details"}
            <span className="font-normal text-muted">(optional)</span>
            <textarea className={`${input} min-h-24 py-2`} maxLength={600} value={v.evidence} onChange={(e) => set("evidence", e.target.value)} {...field("evidence")} />{err("evidence")}
            <span className="text-[13px] font-normal text-muted">Only MatchSlot sees this. Please don&apos;t send ID documents.</span>
          </label>
          <label className="flex items-start gap-3 rounded-xl border border-grid bg-white p-3 text-[15px]" data-testid="declaration">
            <input type="checkbox" className="mt-1 h-5 w-5" checked={v.declaration} onChange={(e) => set("declaration", e.target.checked)} {...field("declaration")} />
            <span>{DECLARATION_TEXT}</span>
          </label>{err("declaration")}
          <div className="flex gap-3"><button type="button" className="btn btn-secondary min-h-12 flex-1" onClick={() => setStep(2)}>Back</button><button disabled={busy} className="btn btn-primary min-h-12 flex-1">{busy ? "Saving…" : "Review"}</button></div>
        </form>
      )}

      {step === 4 && (
        <section className="flex flex-col gap-4" aria-labelledby="s4">
          <h2 id="s4" className="text-lg font-semibold">Review and send</h2>
          <dl className="card grid gap-3 p-4 text-sm sm:grid-cols-2">
            <div><dt className="text-muted">Club</dt><dd className="font-semibold">{v.kind === "claim" ? claimable.find((c) => c.slug === v.target_club_slug)?.name ?? v.club_name : v.club_name}{v.kind === "claim" && " (already listed)"}</dd></div>
            <div><dt className="text-muted">Sports</dt><dd>{v.sports.map((c) => sports.find((s) => s.code === c)?.name_en ?? c).join(", ")}</dd></div>
            <div><dt className="text-muted">Address</dt><dd>{v.address || "-"}</dd></div>
            <div><dt className="text-muted">Club phone</dt><dd>{v.phone || "-"}</dd></div>
            <div><dt className="text-muted">You</dt><dd>{v.applicant_name} · {RELATIONSHIP_LABEL[v.relationship as Relationship] ?? ""}</dd></div>
            <div><dt className="text-muted">Verification</dt><dd>{method?.label ?? "-"}</dd></div>
            <div><dt className="text-muted">Declaration</dt><dd>{v.declaration ? "Given" : "Not given"}</dd></div>
          </dl>
          {missing.length > 0 && <p role="alert" className="text-sm text-cedar">Still missing: {missingLabels(missing.join(",")).join(", ")}</p>}
          <p className="text-sm text-muted">Sending this does not publish anything. MatchSlot checks the application; if it is approved you become the club&apos;s owner and set the club up before players can see it.</p>
          <div className="flex gap-3"><button type="button" className="btn btn-secondary min-h-12 flex-1" onClick={() => setStep(3)}>Back</button>
            <button type="button" disabled={busy || !v.id} onClick={submit} className="btn btn-primary min-h-12 flex-1" data-testid="send-application">{busy ? "Sending…" : v.status === "changes_requested" ? "Send again" : "Send to MatchSlot"}</button></div>
          <Link href="/for-clubs/applications" className="text-center text-sm text-muted underline">Save and finish later</Link>
        </section>
      )}
    </div>
  );
}
