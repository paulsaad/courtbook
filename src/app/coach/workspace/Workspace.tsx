"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { friendlyError } from "@/lib/types";
import { beirutDate, beirutInstant, fmtDay, fmtTime, paidLabel, parseRange, PAY_METHODS, usd } from "@/lib/coaching";

type Participant = { id: string; client_id: string | null; status: string; price_usd: number; paid_usd: number; paid_method: string | null; attended: boolean | null };
type Lesson = { id: string; kind: "individual" | "group"; sport: string; during: string; capacity: number; place_club_id: string | null; place_text: string | null;
  booking_id: string | null; status: string; rev: number; note: string | null; lesson_participants: Participant[] };
type Client = { id: string; name: string; phone: string | null; notes: string | null; profile_id: string | null; archived_at: string | null; link_code: string | null; link_expires_at: string | null };
type Offering = { id: string; kind: "individual" | "group"; sport: string; minutes: number; price_usd: number; capacity: number; active: boolean };
export type WsData = {
  coachId: string; coachSports: string[]; blocked: boolean; independent: boolean; lessons: Lesson[]; clients: Client[]; offerings: Offering[];
  quals: { id: string; title: string; issuer: string | null; year: number | null }[];
  rules: { id: string; weekday: number; start_time: string; end_time: string }[];
  excs: { id: string; date: string; start_time: string | null; end_time: string | null; available: boolean }[];
  clubs: { id: string; name: string }[]; sports: { code: string; name: string }[];
  money: { lessons: number; participants: number; earned_usd: number; paid_usd: number; unpaid_usd: number; unpaid_count: number; collected_cancelled_usd: number } | null;
  from: string; to: string;
  /** the server's clock when the page was rendered (render stays pure) */
  now: number;
};
const input = "min-h-11 rounded-xl border border-grid bg-white px-3 py-2 text-base outline-none focus:border-action";
const primary = "min-h-11 rounded-xl bg-action px-4 font-medium text-white disabled:opacity-50";
const ghost = "min-h-11 rounded-xl border border-grid px-3 text-sm disabled:opacity-50";
// weekday 0 = Monday (the database: isodow - 1)
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

function useRun() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  async function run(fn: () => PromiseLike<{ data?: unknown; error: { message: string } | null }>, ok?: string, after?: (data: unknown) => void) {
    setBusy(true); setError(null); setDone(null);
    const { data, error } = await fn();
    setBusy(false);
    // a lesson can't take someone who blocked the coach (or was blocked): said in lesson words, not the game wording
    if (error) { setError(/\bblocked\b/.test(error.message) ? "This person can't be added to your lessons." : friendlyError(error.message)); return false; }
    if (ok) setDone(ok);
    after?.(data);
    router.refresh();
    return true;
  }
  return { busy, error, done, run };
}
function Status({ error, done }: { error: string | null; done: string | null }) {
  if (error) return <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">{error}</p>;
  if (done) return <p role="status" className="rounded-lg bg-turf-soft px-3 py-2 text-sm text-turf">{done}</p>;
  return null;
}

export default function Workspace({ tab, d }: { tab: string; d: WsData }) {
  const clientName = useMemo(() => new Map(d.clients.map((c) => [c.id, c.name])), [d.clients]);
  const lessons = useMemo(() => d.lessons.map((l) => ({ ...l, ...parseRange(l.during) })).sort((a, b) => a.start.getTime() - b.start.getTime()), [d.lessons]);
  if (tab === "clients") return <Clients d={d} />;
  if (tab === "money") return <Money d={d} lessons={lessons} clientName={clientName} />;
  if (tab === "profile") return <Profile d={d} />;
  const today = beirutDate(new Date(d.now));
  const shown = tab === "today" ? lessons.filter((l) => beirutDate(l.start) === today) : lessons.filter((l) => l.end.getTime() >= d.now - 864e5);
  return (
    <>
      {!d.blocked && <NewLesson d={d} />}
      <h2 className="mt-2 font-medium">{tab === "today" ? `Today, ${fmtDay(new Date(d.now))}` : "Coming lessons"}</h2>
      {shown.length === 0 ? <p className="card p-4 text-muted">{tab === "today" ? "No lessons today." : "No lessons in the next 60 days."}</p> : (
        <ul className="flex flex-col gap-3" data-testid="coach-lessons">
          {shown.map((l, i) => (
            <li key={l.id}>
              {tab === "calendar" && (i === 0 || beirutDate(shown[i - 1].start) !== beirutDate(l.start)) && <h3 className="mb-1 mt-2 text-sm font-semibold text-muted">{fmtDay(l.start)}</h3>}
              <LessonCard l={l} d={d} clientName={clientName} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function LessonCard({ l, d, clientName }: { l: Lesson & { start: Date; end: Date }; d: WsData; clientName: Map<string, string> }) {
  const { busy, error, done, run } = useRun();
  const [open, setOpen] = useState(false);
  const [add, setAdd] = useState("");
  const inside = l.lesson_participants.filter((p) => p.status === "in");
  const past = l.end.getTime() < d.now;
  const place = l.place_club_id ? d.clubs.find((c) => c.id === l.place_club_id)?.name : l.place_text;
  const unpaid = inside.filter((p) => Number(p.paid_usd) < Number(p.price_usd)).length;
  const sb = createClient;
  return (
    <article className={`card flex flex-col gap-2 p-4 ${l.status === "cancelled" ? "opacity-60" : ""}`} data-testid="lesson-card">
      <button type="button" className="flex flex-wrap items-baseline gap-x-3 text-start" aria-expanded={open} onClick={() => setOpen(!open)}>
        <b>{fmtTime(l.start)}–{fmtTime(l.end)}</b>
        <span>{d.sports.find((s) => s.code === l.sport)?.name ?? l.sport} · {l.kind === "group" ? `Group ${inside.length}/${l.capacity}` : clientName.get(inside[0]?.client_id ?? "") ?? "Individual"}</span>
        {place && <span className="text-sm text-muted">{place}</span>}
        {l.status === "cancelled" ? <span className="text-sm text-danger">Cancelled</span> : unpaid > 0 && <span className="text-sm text-cedar">{unpaid} unpaid</span>}
      </button>
      {open && (
        <div className="flex flex-col gap-2 border-t border-grid pt-2">
          {l.booking_id && <p className="text-sm text-muted">Court booking linked.</p>}
          {inside.length > 0 && <a href={`/lessons/${l.id}`} className="self-start text-sm text-action underline">Lesson chat</a>}
          {l.note && <p className="text-sm">{l.note}</p>}
          <ul className="flex flex-col gap-2">
            {inside.map((p) => <ParticipantRow key={p.id} p={p} name={clientName.get(p.client_id ?? "") ?? "Removed client"} lesson={l} past={past} />)}
          </ul>
          {!past && l.status === "scheduled" && inside.length < l.capacity && (
            <div className="flex flex-wrap gap-2">
              <select aria-label="Add a client" className={input} value={add} onChange={(e) => setAdd(e.target.value)}>
                <option value="">Add a client…</option>
                {d.clients.filter((c) => !c.archived_at && !inside.some((p) => p.client_id === c.id)).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <button type="button" className={ghost} disabled={!add || busy} onClick={() => run(() => sb().rpc("add_lesson_participant", { p_lesson: l.id, p_client: add, p_price: Number(inside[0]?.price_usd ?? 0) }), "Added.")}>Add</button>
            </div>
          )}
          {!past && l.status === "scheduled" && <Reschedule l={l} />}
          {!past && l.status === "scheduled" && (
            <button type="button" className={`${ghost} self-start text-danger`} disabled={busy}
              onClick={() => run(() => sb().rpc("cancel_lesson", { p_lesson: l.id, p_rev: l.rev, p_reason: null }), "Lesson cancelled; participants were told.")}>Cancel lesson</button>
          )}
          <Status error={error} done={done} />
        </div>
      )}
    </article>
  );
}

/** Change a coming lesson's date, time or length (update_lesson, the app's "Edit lesson": parity, 22 Dec). Everything
 *  else is kept as it is: kind, capacity, place, the linked court booking and the note. The database refuses an overlap
 *  with another of the coach's lessons (lesson_overlap), a time a participant already has another lesson
 *  (client_time_taken), a court booking that no longer covers the lesson (lesson_booking_invalid) and a stale screen
 *  (stale_lesson). Participants are told by the database when the time or place changed. */
function Reschedule({ l }: { l: Lesson & { start: Date; end: Date } }) {
  const { busy, error, done, run } = useRun();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(beirutDate(l.start));
  const [time, setTime] = useState(fmtTime(l.start));
  const [minutes, setMinutes] = useState(Math.round((l.end.getTime() - l.start.getTime()) / 60000));
  if (!open) return <><button type="button" className={`${ghost} self-start`} onClick={() => setOpen(true)}>Change time</button><Status error={null} done={done} /></>;
  return (
    <form className="flex flex-col gap-2 rounded-xl border border-grid p-3" onSubmit={(e) => { e.preventDefault(); run(() => createClient().rpc("update_lesson", {
      p_lesson: l.id, p_rev: l.rev, p_start: beirutInstant(date, time).toISOString(), p_minutes: minutes,
      p_capacity: l.capacity, p_place_club: l.place_club_id, p_place_text: l.place_text, p_booking: l.booking_id, p_note: l.note,
    }), "Lesson moved; participants were told.", () => setOpen(false)); }}>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1 text-sm">Date<input type="date" className={input} value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label className="flex flex-col gap-1 text-sm">Start<input type="time" step={900} className={input} value={time} onChange={(e) => setTime(e.target.value)} /></label>
        <label className="flex flex-col gap-1 text-sm">Minutes<input type="number" min={15} max={480} step={15} className={input} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} /></label>
      </div>
      {l.booking_id && <p className="text-sm text-muted">The linked court booking stays: the new time must be inside it.</p>}
      <Status error={error} done={done} />
      <div className="flex gap-2"><button type="submit" className={primary} disabled={busy}>{busy ? "Saving…" : "Save new time"}</button><button type="button" className={ghost} onClick={() => setOpen(false)}>Close</button></div>
    </form>
  );
}

function ParticipantRow({ p, name, lesson, past }: { p: Participant; name: string; lesson: Lesson; past: boolean }) {
  const { busy, error, run } = useRun();
  const [amount, setAmount] = useState(String(p.price_usd));
  const [method, setMethod] = useState(p.paid_method ?? "cash");
  return (
    <li className="flex flex-col gap-1 rounded-xl border border-grid p-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <b>{name}</b><span>{usd(p.price_usd)}</span><span className="text-muted">{paidLabel(Number(p.price_usd), Number(p.paid_usd))}</span>
        {past && <label className="ms-auto flex items-center gap-1"><input type="checkbox" checked={!!p.attended} disabled={busy}
          onChange={(e) => run(() => createClient().rpc("set_lesson_attendance", { p_participant: p.id, p_attended: e.target.checked }))} /> Came</label>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input aria-label={`Paid by ${name}`} className={`${input} w-24`} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <select aria-label="How" className={input} value={method} onChange={(e) => setMethod(e.target.value)}>{PAY_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}</select>
        <button type="button" className={ghost} disabled={busy} onClick={() => run(() => createClient().rpc("set_lesson_payment", { p_participant: p.id, p_paid: Number(amount), p_method: method }))}>Mark paid</button>
        {!past && lesson.status === "scheduled" && p.client_id && <button type="button" className={`${ghost} text-danger`} disabled={busy}
          onClick={() => run(() => createClient().rpc("remove_lesson_participant", { p_lesson: lesson.id, p_client: p.client_id }))}>Remove</button>}
      </div>
      {error && <p role="alert" className="text-danger">{error}</p>}
    </li>
  );
}

function NewLesson({ d }: { d: WsData }) {
  const { busy, error, done, run } = useRun();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<"individual" | "group">("individual");
  const [sport, setSport] = useState(d.offerings[0]?.sport ?? d.coachSports[0] ?? d.sports[0]?.code ?? "");
  const [date, setDate] = useState(beirutDate(new Date(d.now + 864e5)));
  const [time, setTime] = useState("16:00");
  const [minutes, setMinutes] = useState(60);
  const [capacity, setCapacity] = useState(4);
  const [club, setClub] = useState("");
  const [placeText, setPlaceText] = useState("");
  const [price, setPrice] = useState(String(d.offerings[0]?.price_usd ?? 0));
  const [picked, setPicked] = useState<string[]>([]);
  const offering = (o: Offering) => { setKind(o.kind); setSport(o.sport); setMinutes(o.minutes); setPrice(String(o.price_usd)); setCapacity(o.capacity); };
  const outside = useMemo(() => {
    const start = beirutInstant(date, time); const wd = (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;
    const local = (x: string) => x.slice(0, 5);
    const end = new Date(start.getTime() + minutes * 6e4); const e = fmtTime(end);
    const off = d.excs.find((x) => x.date === date && !x.available);
    if (off) return "This is one of your days off.";
    if (d.rules.length && !d.rules.some((r) => r.weekday === wd && local(r.start_time) <= time && e <= local(r.end_time))) return "Outside your weekly hours.";
    return null;
  }, [date, time, minutes, d.rules, d.excs]);
  if (!open) return <button type="button" className={`${primary} self-start`} onClick={() => setOpen(true)}>+ New lesson</button>;
  return (
    <form className="card flex flex-col gap-3 p-4" onSubmit={(e) => { e.preventDefault(); run(() => createClient().rpc("create_lesson", {
      p_kind: kind, p_sport: sport, p_start: beirutInstant(date, time).toISOString(), p_minutes: minutes, p_capacity: kind === "group" ? capacity : 1,
      p_place_club: club || null, p_place_text: club ? null : placeText, p_booking: null, p_clients: picked, p_price: Number(price), p_note: null,
    }), "Lesson saved; linked players were told.", () => { setPicked([]); setOpen(false); }); }}>
      <h2 className="font-medium">New lesson</h2>
      {d.offerings.length > 0 && <div className="flex flex-wrap gap-2">{d.offerings.map((o) => <button type="button" key={o.id} className={ghost} onClick={() => offering(o)}>
        {o.kind === "group" ? "Group" : "Individual"} · {d.sports.find((s) => s.code === o.sport)?.name ?? o.sport} · {o.minutes} min · {usd(o.price_usd)}</button>)}</div>}
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1 text-sm">Type<select className={input} value={kind} onChange={(e) => setKind(e.target.value as "individual" | "group")}><option value="individual">Individual</option><option value="group">Group</option></select></label>
        <label className="flex flex-col gap-1 text-sm">Sport<select className={input} value={sport} onChange={(e) => setSport(e.target.value)}>{[...d.sports].sort((a, b) => Number(d.coachSports.includes(b.code)) - Number(d.coachSports.includes(a.code))).map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}</select></label>
        <label className="flex flex-col gap-1 text-sm">Date<input type="date" className={input} value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label className="flex flex-col gap-1 text-sm">Start<input type="time" step={900} className={input} value={time} onChange={(e) => setTime(e.target.value)} /></label>
        <label className="flex flex-col gap-1 text-sm">Minutes<input type="number" min={15} max={480} step={15} className={input} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} /></label>
        <label className="flex flex-col gap-1 text-sm">Price per person (USD)<input inputMode="decimal" className={input} value={price} onChange={(e) => setPrice(e.target.value)} /></label>
        {kind === "group" && <label className="flex flex-col gap-1 text-sm">Capacity<input type="number" min={2} max={50} className={input} value={capacity} onChange={(e) => setCapacity(Number(e.target.value))} /></label>}
        <label className="flex flex-col gap-1 text-sm">Club<select className={input} value={club} onChange={(e) => setClub(e.target.value)}><option value="">Another place</option>{d.clubs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      </div>
      {!club && <label className="flex flex-col gap-1 text-sm">Place<input className={input} maxLength={200} value={placeText} onChange={(e) => setPlaceText(e.target.value)} placeholder="e.g. Tourza public court" /></label>}
      <fieldset className="flex flex-col gap-1 text-sm"><legend className="mb-1">Clients ({picked.length}/{kind === "group" ? capacity : 1})</legend>
        <div className="flex flex-wrap gap-2">{d.clients.filter((c) => !c.archived_at).map((c) => <label key={c.id} className="flex min-h-11 items-center gap-1 rounded-xl border border-grid px-2">
          <input type="checkbox" checked={picked.includes(c.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, c.id] : picked.filter((x) => x !== c.id))} />{c.name}</label>)}</div>
        {d.clients.length === 0 && <span className="text-muted">Add clients in the Clients tab first (or save the lesson and add them later).</span>}
      </fieldset>
      {outside && <p role="status" className="rounded-lg bg-sand/20 px-3 py-2 text-sm">{outside} You can still save it.</p>}
      <Status error={error} done={done} />
      <div className="flex gap-2"><button type="submit" className={primary} disabled={busy}>{busy ? "Saving…" : "Save lesson"}</button><button type="button" className={ghost} onClick={() => setOpen(false)}>Close</button></div>
    </form>
  );
}

function Clients({ d }: { d: WsData }) {
  const { busy, error, done, run } = useRun();
  const [name, setName] = useState(""); const [phone, setPhone] = useState(""); const [notes, setNotes] = useState("");
  const [code, setCode] = useState<{ id: string; code: string } | null>(null);
  const history = (id: string) => d.lessons.filter((l) => l.status === "scheduled").flatMap((l) => l.lesson_participants.filter((p) => p.client_id === id && p.status === "in"));
  return (
    <>
      <form className="card flex flex-col gap-2 p-4" onSubmit={(e) => { e.preventDefault(); run(() => createClient().rpc("save_coach_client", { p_id: null, p_name: name, p_phone: phone, p_notes: notes }), "Client added.", () => { setName(""); setPhone(""); setNotes(""); }); }}>
        <h2 className="font-medium">Add a client</h2>
        <input aria-label="Name" className={input} required maxLength={80} placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
        <input aria-label="Phone" className={input} type="tel" placeholder="Phone (optional)" value={phone} onChange={(e) => setPhone(e.target.value)} />
        <textarea aria-label="Private notes" className={input} rows={2} maxLength={2000} placeholder="Private notes (only you see them)" value={notes} onChange={(e) => setNotes(e.target.value)} />
        <button type="submit" className={`${primary} self-start`} disabled={busy || !name.trim()}>Add client</button>
        <Status error={error} done={done} />
      </form>
      <ul className="flex flex-col gap-2" data-testid="coach-clients">
        {d.clients.filter((c) => !c.archived_at).map((c) => {
          const h = history(c.id); const due = h.reduce((s, p) => s + Number(p.price_usd) - Number(p.paid_usd), 0);
          return (
            <li key={c.id} className="card flex flex-col gap-1 p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2"><b className="text-base">{c.name}</b>{c.phone && <a className="underline" href={`https://wa.me/${c.phone.replace(/[^0-9]/g, "")}`}>WhatsApp</a>}
                {c.profile_id ? <span className="text-turf">MatchSlot account linked</span> : <button type="button" className="underline" disabled={busy}
                  onClick={() => run(() => createClient().rpc("coach_client_link_code", { p_id: c.id }), undefined, (x) => setCode({ id: c.id, code: String(x) }))}>Link to their MatchSlot account</button>}</div>
              {code?.id === c.id && <p role="status">Give them this code (valid 72 hours, once): <b className="font-mono tracking-wider">{code.code}</b>. They enter it under My lessons, signed in to MatchSlot.</p>}
              {c.notes && <p className="whitespace-pre-line text-muted">{c.notes}</p>}
              <p className="text-muted">{h.length} lesson{h.length === 1 ? "" : "s"} in the last 30 / next 60 days{due > 0 ? ` · ${usd(due)} unpaid` : ""}</p>
              <button type="button" className="self-start text-xs underline" disabled={busy} onClick={() => run(() => createClient().rpc("archive_coach_client", { p_id: c.id, p_archived: true }))}>Archive</button>
            </li>
          );
        })}
      </ul>
    </>
  );
}

function Money({ d, lessons, clientName }: { d: WsData; lessons: (Lesson & { start: Date; end: Date })[]; clientName: Map<string, string> }) {
  const m = d.money;
  const unpaid = lessons.filter((l) => l.status === "scheduled").flatMap((l) => l.lesson_participants.filter((p) => p.status === "in" && Number(p.paid_usd) < Number(p.price_usd)).map((p) => ({ l, p })));
  return (
    <>
      <form className="flex flex-wrap items-end gap-2" action="/coach/workspace">
        <input type="hidden" name="tab" value="money" />
        <label className="flex flex-col text-sm">From<input type="date" name="from" defaultValue={d.from} className={input} /></label>
        <label className="flex flex-col text-sm">To<input type="date" name="to" defaultValue={d.to} className={input} /></label>
        <button className={ghost}>Show</button>
      </form>
      <section className="grid grid-cols-3 gap-2" data-testid="coach-money">
        <div className="card p-3"><p className="text-sm text-muted">Earned</p><p className="text-xl font-semibold">{usd(m?.earned_usd ?? 0)}</p></div>
        <div className="card p-3"><p className="text-sm text-muted">Collected</p><p className="text-xl font-semibold">{usd(m?.paid_usd ?? 0)}</p></div>
        <div className="card p-3"><p className="text-sm text-muted">Unpaid ({m?.unpaid_count ?? 0})</p><p className="text-xl font-semibold text-cedar">{usd(m?.unpaid_usd ?? 0)}</p></div>
      </section>
      <p className="text-sm text-muted">{m?.lessons ?? 0} lessons, {m?.participants ?? 0} participants. Earned counts lessons that take place; Collected counts every payment you recorded{Number(m?.collected_cancelled_usd ?? 0) > 0 ? `, including ${usd(m!.collected_cancelled_usd)} on cancelled lessons or removed participants (settle any refund directly)` : ""}. Totals are computed by MatchSlot; nothing is charged.</p>
      <h2 className="font-medium">Unpaid (last 30 / next 60 days)</h2>
      {unpaid.length === 0 ? <p className="card p-4 text-muted">Nothing unpaid.</p> : (
        <ul className="flex flex-col gap-2">{unpaid.map(({ l, p }) => (
          <li key={p.id} className="card flex flex-col p-3 text-sm"><span>{fmtDay(l.start)} {fmtTime(l.start)} · {clientName.get(p.client_id ?? "") ?? "Removed client"}</span>
            <ParticipantRow p={p} name={clientName.get(p.client_id ?? "") ?? "Removed client"} lesson={l} past={l.end.getTime() < d.now} /></li>))}
        </ul>
      )}
    </>
  );
}

function Profile({ d }: { d: WsData }) {
  const { busy, error, done, run } = useRun();
  const [o, setO] = useState({ kind: "individual", sport: d.coachSports[0] ?? d.sports[0]?.code ?? "", minutes: 60, price: "30", capacity: 4 });
  const [q, setQ] = useState({ title: "", issuer: "", year: "" });
  const [hours, setHours] = useState(d.rules.map((r) => ({ weekday: r.weekday, start: r.start_time.slice(0, 5), end: r.end_time.slice(0, 5) })));
  const [off, setOff] = useState("");
  return (
    <>
      <Status error={error} done={done} />
      {!d.independent && <p className="card p-3 text-sm">You are listed through your clubs only. <a className="underline" href="/coach/apply">Apply for an independent listing</a>.</p>}
      <section className="card flex flex-col gap-2 p-4"><h2 className="font-medium">Offerings and prices</h2>
        <ul className="text-sm">{d.offerings.map((x) => <li key={x.id} className="flex items-center gap-2">{x.kind === "group" ? `Group (up to ${x.capacity})` : "Individual"} · {d.sports.find((s) => s.code === x.sport)?.name ?? x.sport} · {x.minutes} min · {usd(x.price_usd)}
          <button type="button" className="text-xs underline" disabled={busy} onClick={() => run(() => createClient().rpc("remove_coach_offering", { p_id: x.id }))}>Remove</button></li>)}</ul>
        <div className="grid grid-cols-2 gap-2">
          <select aria-label="Type" className={input} value={o.kind} onChange={(e) => setO({ ...o, kind: e.target.value })}><option value="individual">Individual</option><option value="group">Group</option></select>
          <select aria-label="Sport" className={input} value={o.sport} onChange={(e) => setO({ ...o, sport: e.target.value })}>{d.sports.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}</select>
          <input aria-label="Minutes" type="number" className={input} value={o.minutes} onChange={(e) => setO({ ...o, minutes: Number(e.target.value) })} />
          <input aria-label="Price per person" inputMode="decimal" className={input} value={o.price} onChange={(e) => setO({ ...o, price: e.target.value })} />
          {o.kind === "group" && <input aria-label="Capacity" type="number" className={input} value={o.capacity} onChange={(e) => setO({ ...o, capacity: Number(e.target.value) })} />}
        </div>
        <button type="button" className={`${ghost} self-start`} disabled={busy} onClick={() => run(() => createClient().rpc("save_coach_offering", { p_id: null, p_kind: o.kind, p_sport: o.sport, p_minutes: o.minutes, p_price: Number(o.price), p_capacity: o.capacity }), "Offering saved.")}>Add offering</button>
      </section>
      <section className="card flex flex-col gap-2 p-4"><h2 className="font-medium">Qualifications</h2>
        <ul className="text-sm">{d.quals.map((x) => <li key={x.id}>{x.title}{x.issuer ? `, ${x.issuer}` : ""}{x.year ? ` (${x.year})` : ""} <button type="button" className="text-xs underline" disabled={busy} onClick={() => run(() => createClient().rpc("remove_coach_qualification", { p_id: x.id }))}>Remove</button></li>)}</ul>
        <div className="grid grid-cols-3 gap-2">
          <input aria-label="Title" className={input} placeholder="Title" value={q.title} onChange={(e) => setQ({ ...q, title: e.target.value })} />
          <input aria-label="Issuer" className={input} placeholder="Issuer" value={q.issuer} onChange={(e) => setQ({ ...q, issuer: e.target.value })} />
          <input aria-label="Year" className={input} inputMode="numeric" placeholder="Year" value={q.year} onChange={(e) => setQ({ ...q, year: e.target.value })} />
        </div>
        <button type="button" className={`${ghost} self-start`} disabled={busy || q.title.trim().length < 2} onClick={() => run(() => createClient().rpc("save_coach_qualification", { p_id: null, p_title: q.title, p_issuer: q.issuer, p_year: q.year ? Number(q.year) : null }), "Qualification saved.", () => setQ({ title: "", issuer: "", year: "" }))}>Add qualification</button>
      </section>
      <section className="card flex flex-col gap-2 p-4"><h2 className="font-medium">Weekly hours <span className="text-sm font-normal text-muted">(a guide for players; lessons outside them are allowed)</span></h2>
        {hours.map((h, i) => <div key={i} className="flex flex-wrap items-center gap-2">
          <select aria-label="Day" className={input} value={h.weekday} onChange={(e) => setHours(hours.map((x, j) => j === i ? { ...x, weekday: Number(e.target.value) } : x))}>{DAYS.map((n, k) => <option key={k} value={k}>{n}</option>)}</select>
          <input aria-label="From" type="time" className={input} value={h.start} onChange={(e) => setHours(hours.map((x, j) => j === i ? { ...x, start: e.target.value } : x))} />
          <input aria-label="To" type="time" className={input} value={h.end} onChange={(e) => setHours(hours.map((x, j) => j === i ? { ...x, end: e.target.value } : x))} />
          <button type="button" className="text-xs underline" onClick={() => setHours(hours.filter((_, j) => j !== i))}>Remove</button></div>)}
        <div className="flex gap-2"><button type="button" className={ghost} onClick={() => setHours([...hours, { weekday: 0, start: "16:00", end: "20:00" }])}>Add a time range</button>
          <button type="button" className={primary} disabled={busy} onClick={() => run(() => createClient().rpc("set_coach_hours", { p_weekly: hours }), "Hours saved.")}>Save hours</button></div>
        <div className="flex flex-wrap items-center gap-2 border-t border-grid pt-2"><label className="text-sm">Day off<input type="date" className={`${input} ms-2`} value={off} onChange={(e) => setOff(e.target.value)} /></label>
          <button type="button" className={ghost} disabled={!off || busy} onClick={() => run(() => createClient().rpc("set_coach_day", { p_date: off, p_available: false, p_start: null, p_end: null }), "Day off saved.")}>Mark as day off</button></div>
        {d.excs.length > 0 && <ul className="text-sm text-muted">{d.excs.map((x) => <li key={x.id}>{x.date}: {x.available ? "extra hours" : "day off"} <button type="button" className="underline" onClick={() => run(() => createClient().rpc("set_coach_day", { p_date: x.date, p_available: null, p_start: null, p_end: null }))}>Undo</button></li>)}</ul>}
      </section>
    </>
  );
}
