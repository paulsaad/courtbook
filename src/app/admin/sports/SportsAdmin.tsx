"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { codeLabel } from "@/lib/labels";

export type SportRow = { code: string; name_en: string; name_ar: string | null; aliases: string[] | null; active: boolean };

/** The code a new sport gets from its English name: "Beach volleyball" → "beach_volleyball" (the database's rule:
 *  a lower-case letter, then letters, digits or "_", 2–31 characters). It never changes once created. */
export function codeFromName(name: string): string {
  return name.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().trim()
    .replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").replace(/^[^a-z]+/, "").slice(0, 31);
}
export const CODE_RULE = /^[a-z][a-z0-9_]{1,30}$/;

/** "ping pong, Ping-Pong , ,tt" → ["ping pong", "Ping-Pong", "tt"] (trimmed, empty and repeated ones dropped). */
export function parseAliases(text: string): string[] {
  const seen = new Set<string>();
  return text.split(",").map((a) => a.trim()).filter((a) => a && !seen.has(a.toLowerCase()) && (seen.add(a.toLowerCase()), true));
}

/** The database's refusals in words; anything else is shown as a generic failure (never raw text). */
export function sportError(e: { message?: string; code?: string } | null | undefined): string {
  const m = `${e?.message ?? ""} ${e?.code ?? ""}`;
  if (/sports_name_en_unique/.test(m)) return "Another sport already has that English name.";
  if (/sports_pkey|23505/.test(m)) return "A sport with that code already exists.";
  if (/sport_code_permanent/.test(m)) return "A sport's code can't be changed.";
  if (/sports_names_present|sports_names_trimmed/.test(m)) return "Enter an English name.";
  if (/sport_check|value for domain sport|23514/.test(m)) return "That code isn't allowed: a lower-case letter first, then letters, numbers or _.";
  if (/row-level security|42501|permission denied/.test(m)) return "Only admins can change sports.";
  return "That didn't work, and nothing was changed. Please try again.";
}

function SportEditor({ row, onDone }: { row: SportRow; onDone: () => void }) {
  const [nameEn, setNameEn] = useState(row.name_en);
  const [nameAr, setNameAr] = useState(row.name_ar ?? "");
  const [aliases, setAliases] = useState((row.aliases ?? []).join(", "));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    const { error } = await createClient().from("sports")
      .update({ name_en: nameEn.trim(), name_ar: nameAr.trim() || null, aliases: parseAliases(aliases) })
      .eq("code", row.code);
    setBusy(false);
    if (error) { setError(sportError(error)); return; }
    onDone();
  }
  return (
    <form onSubmit={save} className="flex flex-col gap-2 px-4 pb-4" aria-label={`Edit ${row.name_en}`}>
      <label className="text-xs text-muted">English name
        <input className="mt-1 w-full rounded-xl border border-grid px-3 py-2 text-base text-ink" required value={nameEn} onChange={(e) => setNameEn(e.target.value)} />
      </label>
      <label className="text-xs text-muted">Arabic name (optional)
        <input dir="rtl" className="mt-1 w-full rounded-xl border border-grid px-3 py-2 text-base text-ink" value={nameAr} onChange={(e) => setNameAr(e.target.value)} />
      </label>
      <label className="text-xs text-muted">Other names players may search for, separated by commas
        <input className="mt-1 w-full rounded-xl border border-grid px-3 py-2 text-base text-ink" value={aliases} onChange={(e) => setAliases(e.target.value)} />
      </label>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <button disabled={busy} className="rounded-xl bg-action py-2.5 font-medium text-white disabled:opacity-50">{busy ? "Saving…" : "Save"}</button>
    </form>
  );
}

export default function SportsAdmin({ rows }: { rows: SportRow[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState<string | null>(null);
  const [busyCode, setBusyCode] = useState<string | null>(null);
  const [rowError, setRowError] = useState<{ code: string; text: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [codeEdited, setCodeEdited] = useState(false);
  const [nameAr, setNameAr] = useState("");
  const [aliases, setAliases] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function setActive(r: SportRow, active: boolean) {
    setBusyCode(r.code); setRowError(null);
    const { error } = await createClient().from("sports").update({ active }).eq("code", r.code);
    setBusyCode(null);
    if (error) { setRowError({ code: r.code, text: sportError(error) }); return; }
    router.refresh();
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const c = code.trim();
    if (!CODE_RULE.test(c)) { setError(sportError({ code: "23514" })); return; }
    setBusy(true); setError(null);
    // new sports start OFF: an admin checks the names, then turns it on (as table tennis was added, I-1)
    const { error } = await createClient().from("sports")
      .insert({ code: c, name_en: name.trim(), name_ar: nameAr.trim() || null, aliases: parseAliases(aliases), active: false });
    setBusy(false);
    if (error) { setError(sportError(error)); return; }
    setAdding(false); setName(""); setCode(""); setCodeEdited(false); setNameAr(""); setAliases("");
    router.refresh();
  }

  return (
    <>
      <ul className="divide-y divide-grid rounded-2xl border border-grid bg-white">
        {rows.map((r) => (
          <li key={r.code} data-testid={`sport-${r.code}`}>
            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <div className="font-medium">{r.name_en}{r.name_ar ? <span className="ms-2 text-muted" dir="rtl">{r.name_ar}</span> : null}</div>
                <div className="text-sm text-muted">
                  {r.active ? "On" : "Off"} · code {r.code}
                  {r.aliases?.length ? ` · also: ${r.aliases.join(", ")}` : ""}
                  {codeLabel(r.code) !== r.name_en ? ` · some screens say "${codeLabel(r.code)}"` : ""}
                </div>
              </div>
              <div className="flex shrink-0 gap-2">
                <button type="button" onClick={() => setEditing(editing === r.code ? null : r.code)} className="rounded-xl border border-grid px-3 py-2 text-sm">
                  {editing === r.code ? "Close" : "Edit"}
                </button>
                <button type="button" disabled={busyCode === r.code} onClick={() => setActive(r, !r.active)}
                  className="rounded-xl border border-grid px-3 py-2 text-sm disabled:opacity-50">
                  {r.active ? "Turn off" : "Turn on"}
                </button>
              </div>
            </div>
            {rowError?.code === r.code && <p role="alert" className="px-4 pb-3 text-sm text-danger">{rowError.text}</p>}
            {editing === r.code && <SportEditor row={r} onDone={() => { setEditing(null); router.refresh(); }} />}
          </li>
        ))}
      </ul>

      {!adding ? (
        <button type="button" onClick={() => setAdding(true)} className="rounded-xl border border-grid bg-white py-3.5">Add a sport</button>
      ) : (
        <form onSubmit={add} className="flex flex-col gap-3 rounded-2xl border border-grid bg-white p-4" aria-label="Add a sport">
          <input className="rounded-xl border border-grid px-4 py-3" placeholder="English name, e.g. Badminton" required value={name}
            onChange={(e) => { setName(e.target.value); if (!codeEdited) setCode(codeFromName(e.target.value)); }} />
          <input className="rounded-xl border border-grid px-4 py-3" placeholder="code, e.g. badminton" required value={code}
            onChange={(e) => { setCode(e.target.value); setCodeEdited(true); }} aria-label="Code" />
          <p className="text-xs text-muted">The code is permanent. Keep it the English name in lower case with _ for spaces: some screens show the sport by its code.</p>
          <input dir="rtl" className="rounded-xl border border-grid px-4 py-3" placeholder="الاسم بالعربية (اختياري)" value={nameAr} onChange={(e) => setNameAr(e.target.value)} aria-label="Arabic name" />
          <input className="rounded-xl border border-grid px-4 py-3" placeholder="Other names, separated by commas (optional)" value={aliases} onChange={(e) => setAliases(e.target.value)} aria-label="Other names" />
          <p className="text-xs text-muted">A new sport starts off. Check it, then turn it on.</p>
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          <div className="flex gap-2">
            <button disabled={busy} className="flex-1 rounded-xl bg-action py-3 font-medium text-white disabled:opacity-50">{busy ? "Adding…" : "Add sport"}</button>
            <button type="button" onClick={() => { setAdding(false); setError(null); }} className="rounded-xl border border-grid px-4 py-3">Cancel</button>
          </div>
        </form>
      )}
    </>
  );
}
