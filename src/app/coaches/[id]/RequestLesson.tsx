"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { beirutDate, fmtDay, fmtTime, usd } from "@/lib/coaching";
import { MAX_PENDING, NOTE_MAX, requestLesson, requestProblem, REQUEST_WORDS, startTimes, type RpcClient } from "@/lib/lessonRequests";

export type RequestOffering = { id: string; sport: string; sportName: string; minutes: number; price_usd: number };
type Props = {
  coachId: string; coachName: string; clubId: string; clubName: string; offerings: RequestOffering[];
  free: { starts_at: string; ends_at: string }[]; pending: number; pendingWithCoach: number;
  /** the server's clock when the page was rendered (render stays pure) */
  now: number;
  /** tests pass their own client */
  client?: RpcClient;
};

/** Checks against the browser's clock at the moment of sending (outside render), and the deadline the coach has. */
const problemNow = (start: Date, note: string, pending: number, withCoach: number) => requestProblem(start, note, Date.now(), pending, withCoach);
const answerBy = (start: Date) => new Date(Math.min(Date.now() + 24 * 3_600_000, start.getTime()));

/**
 * "Request a lesson" (0163, development only): offering → day → start time inside the coach's free times at this club
 * → optional note → Send. The coach must accept; nothing is booked or paid here. One attempt token per chosen offering
 * and time: a double click or a retry after a lost answer is the same request, never a second one.
 */
export default function RequestLesson({ coachId, coachName, clubId, clubName, offerings, free, pending, pendingWithCoach, now, client }: Props) {
  const router = useRouter();
  const [offeringId, setOfferingId] = useState<string>(offerings.length === 1 ? offerings[0].id : "");
  const [day, setDay] = useState("");
  const [time, setTime] = useState("");
  const [note, setNote] = useState("");
  const [token, setToken] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<{ until: Date } | null>(null);
  const offering = offerings.find((o) => o.id === offeringId) ?? null;
  const starts = useMemo(() => (offering ? startTimes(free, offering.minutes, now) : []), [free, offering, now]);
  const days = useMemo(() => [...new Set(starts.map((s) => beirutDate(s)))], [starts]);
  const times = starts.filter((s) => beirutDate(s) === day);
  const start = times.find((s) => String(s.getTime()) === time) ?? null;
  const limit = pendingWithCoach >= 1 ? REQUEST_WORDS.request_limit_coach : pending >= MAX_PENDING ? REQUEST_WORDS.request_limit : null;
  const fresh = () => { setToken(crypto.randomUUID()); setError(null); };

  async function send() {
    if (!offering || !start) return;
    const problem = problemNow(start, note, pending, pendingWithCoach);
    if (problem) { setError(problem); return; }
    setBusy(true); setError(null);
    const r = await requestLesson(client ?? (createClient() as unknown as RpcClient), { coachId, offeringId: offering.id, start, placeClubId: clubId, note, token });
    setBusy(false);
    if (!r.ok) { setError(r.text); return; }
    setSent({ until: answerBy(start) });
    router.refresh();
  }

  if (sent) {
    const { until } = sent;
    return (
      <section className="rounded-2xl border border-grid bg-white p-4" data-testid="request-sent">
        <h2 className="mb-1 font-medium">Request sent</h2>
        <p role="status" className="text-sm">{coachName} has until {fmtDay(until)} {fmtTime(until)} to accept. Nothing is booked or paid until then; you pay the coach directly.</p>
        <Link href="/lessons" className="mt-2 inline-block text-sm text-action underline">See it in My lessons</Link>
      </section>
    );
  }
  return (
    <section className="rounded-2xl border border-grid bg-white p-4" data-testid="request-lesson" aria-labelledby="request-h">
      <h2 id="request-h" className="mb-1 font-medium">Request a lesson at {clubName}</h2>
      <p className="mb-3 text-xs text-muted">The coach confirms or declines within 24 hours (before the lesson at the latest). Individual lessons only. Nothing is paid in MatchSlot.</p>
      {limit ? <p role="status" className="rounded-lg bg-turf-soft px-3 py-2 text-sm text-turf">{limit}</p> : (
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <fieldset className="flex flex-col gap-1 text-sm">
            <legend className="mb-1">Lesson</legend>
            {offerings.map((o) => (
              <label key={o.id} className="flex min-h-11 items-center gap-2">
                <input type="radio" name="offering" value={o.id} checked={offeringId === o.id} onChange={() => { setOfferingId(o.id); setDay(""); setTime(""); fresh(); }} />
                {o.sportName} · {o.minutes} min · {usd(o.price_usd)}
              </label>))}
          </fieldset>
          {offering && (days.length === 0 ? <p className="text-sm text-muted">No free time for this lesson in the next 7 days. Message the coach instead.</p> : <>
            <label className="flex flex-col gap-1 text-sm">Day
              <select className="min-h-11 rounded-xl border border-grid bg-white px-3" value={day} onChange={(e) => { setDay(e.target.value); setTime(""); fresh(); }}>
                <option value="">Choose a day</option>
                {days.map((d) => <option key={d} value={d}>{fmtDay(new Date(`${d}T12:00:00Z`))}</option>)}
              </select></label>
            {day && <label className="flex flex-col gap-1 text-sm">Start (Lebanon time)
              <select className="min-h-11 rounded-xl border border-grid bg-white px-3" value={time} onChange={(e) => { setTime(e.target.value); fresh(); }}>
                <option value="">Choose a time</option>
                {times.map((s) => <option key={s.getTime()} value={String(s.getTime())}>{fmtTime(s)}–{fmtTime(new Date(s.getTime() + offering.minutes * 60_000))}</option>)}
              </select></label>}
            <label className="flex flex-col gap-1 text-sm">Note for the coach (optional)
              <textarea className="min-h-20 rounded-xl border border-grid px-3 py-2" maxLength={NOTE_MAX + 50} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Your level, what you want to work on" /></label>
          </>)}
          {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">{error}</p>}
          <button type="submit" disabled={!start || busy} className="min-h-11 rounded-xl bg-action px-4 font-medium text-white disabled:opacity-50">{busy ? "Sending…" : "Send request"}</button>
        </form>)}
    </section>
  );
}
