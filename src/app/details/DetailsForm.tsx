"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { normalizePhone } from "@/lib/phone";
import { NAME_MAX, PHONE_HELP, PHONE_PRIVACY, checkDetails, detailsPatch, saveProblem, whyWeAsk, type Field } from "@/lib/playerDetails";

const input = "h-[52px] rounded-[14px] border border-[#c9cfcb] bg-white px-4 text-base font-normal outline-none focus:border-turf focus-visible:outline-2 focus-visible:outline-turf aria-[invalid=true]:border-danger";

/** The details step before a first court booking: only the missing fields; Save goes back to the same selection. */
export default function DetailsForm({ userId, ask, next, email = null }: { userId: string; ask: Field[]; next: string; email?: string | null }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const savedAs = phone.trim() ? normalizePhone(phone) : null;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setProblem(null);
    const found = checkDetails({ name, phone }, ask, true);
    setErrors(found);
    if (Object.keys(found).length) return;
    setBusy(true);
    // .select() makes "no row was changed" visible: an update the permissions filtered out returns nothing
    const { data, error } = await createClient().from("profiles").update(detailsPatch({ name, phone }, ask)).eq("id", userId).select("id");
    if (error || !data || data.length !== 1) { setBusy(false); setProblem(saveProblem(error ?? { message: "not_saved" })); return; }
    router.replace(next);
    router.refresh();
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md md:max-w-2xl lg:max-w-[720px] flex-col gap-5 p-5 pt-12">
      <div>
        <h1 className="text-[28px] font-bold tracking-[-0.02em]">Before you book</h1>
        <p className="mt-1 text-[15px] text-muted">{whyWeAsk(ask)}</p>
      </div>
      <form onSubmit={save} noValidate className="flex flex-col gap-4">
        {ask.includes("name") && (
          <label className="flex flex-col gap-1.5 text-sm font-medium">Name
            <input className={input} autoComplete="name" maxLength={NAME_MAX + 20} value={name} aria-invalid={!!errors.name}
              onChange={(e) => { setName(e.target.value); setErrors((x) => ({ ...x, name: undefined })); }} />
            {errors.name && <span role="alert" className="text-danger">{errors.name}</span>}
          </label>
        )}
        {ask.includes("phone") && (
          <label className="flex flex-col gap-1.5 text-sm font-medium">Contact phone
            <input className={input} inputMode="tel" autoComplete="tel" maxLength={24} placeholder="03 123 456 or +961 3 123 456" value={phone} aria-invalid={!!errors.phone}
              onChange={(e) => { setPhone(e.target.value); setErrors((x) => ({ ...x, phone: undefined })); }} />
            {errors.phone ? <span role="alert" className="text-danger">{errors.phone}</span>
              : savedAs && savedAs !== phone.trim() ? <span className="text-xs text-muted">Saved as {savedAs}</span> : null}
            <span className="text-xs text-muted">{PHONE_HELP}</span>
            <span className="text-xs text-muted">{PHONE_PRIVACY}</span>
          </label>
        )}
        {problem && <p role="alert" className="rounded-xl bg-[#fdf2f2] px-3.5 py-2.5 text-sm text-danger">{problem}</p>}
        <button type="submit" disabled={busy} className="btn btn-primary">{busy ? "Saving…" : "Save and continue"}</button>
        <button type="button" onClick={() => router.replace(next)} className="btn btn-secondary">Not now</button>
      </form>
      {/* Sign out stays reachable during the first-booking setup (review of 7d00dac), as on the name step and 18+ */}
      <form action="/auth/signout" method="post" className="text-center text-[14px] text-muted">
        {email ? <>Signed in as <span className="font-medium text-ink">{email}</span> · </> : null}Not you?{" "}
        <button className="min-h-11 font-semibold text-cedar">Sign out</button>
      </form>
    </main>
  );
}
