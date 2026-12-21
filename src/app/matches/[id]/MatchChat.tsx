"use client";
import Avatar from "@/components/Avatar";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatInTimeZone } from "date-fns-tz";
import { createClient } from "@/lib/supabase/client";
import { COMMUNITY_RULES, COMMUNITY_RULES_TITLE } from "@/lib/types";
import { actionError } from "@/lib/actionError";
import { BLOCK_EXPLAINED, BLOCKED_PATH, blockPlayer, reportMessage } from "@/lib/gameSafety";
import SafetyConfirm from "@/components/SafetyConfirm";
import ReportSheet from "./ReportSheet";
import NameFirst from "@/components/NameFirst";
import { loadThread, markThreadRead, shownUpTo } from "@/lib/chatRead";
import { NOTICES_READ_EVENT } from "@/lib/noticeRead";

type Msg = { id: string; seq?: number; profile_id: string; name: string | null; body: string; created_at: string; deleted?: boolean; /** M3-S: the reader blocked the sender (text withheld) */ blocked?: boolean };

// what the thread looks like right now, so we only re-render when it really changed
/** Report and block are offered only on another player's message that is still shown. */
const canReport = (m: Msg, meId: string) => m.profile_id !== meId && !m.deleted && !m.blocked;

/** A duplicate-key refusal that could not be matched to this exact message: not sent as far as we know. */
export const NOT_CONFIRMED = "Your message wasn't sent. Try again.";
/** H15: the send was refused by row-level security: no longer the organiser or an accepted player (as the app). */
export const NOT_IN_GAME = "You're no longer in this game.";
const notMember = (e: { code?: string; message?: string }) => e.code === "42501" || /row-level security/i.test(e.message ?? "");

/** Someone is looking at this tab: shown and focused (not a background tab, not a window behind another). */
const pageActive = () => typeof document === "undefined" || (document.visibilityState === "visible" && document.hasFocus());
const RETRY_MS = [5_000, 15_000, 30_000, 60_000];
/** The account signed in right now in this browser (undefined when it cannot be read: then nothing is marked). */
async function currentUserId(supabase: { auth?: { getSession?: () => Promise<{ data: { session: { user?: { id?: string } } | null } }> } }): Promise<string | null | undefined> {
  try { const r = await supabase.auth?.getSession?.(); return r ? (r.data.session?.user?.id ?? null) : undefined; } catch { return undefined; }
}

// with the sequence number (review of #288, finding 3): the same ids with different numbers are a different thread
const signature = (rows: Msg[]) => rows.map((r) => `${r.id}:${r.seq ?? "-"}:${r.deleted ? 1 : 0}${r.blocked ? 1 : 0}`).join(",");

export default function MatchChat({ matchId, meId, tz, initial, finished, hidden, hasName = true, photos }: { matchId: string; meId: string; tz: string; initial: Msg[]; finished: boolean; hidden: boolean; /** WS3: co-players' photo addresses (the same visibility as the player list); initials otherwise */ photos?: Record<string, string>; hasName?: boolean }) {
  const router = useRouter();
  const [gone, setGone] = useState(hidden);
  const [msgs, setMsgs] = useState<Msg[]>(initial);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rules, setRules] = useState(false);   // M3-S: shown when the server asks for the rules first
  // H13: one id per message, made here and kept for its retries (as the app, mobile/lib/chat.ts). If the
  // first try reached the database and only the answer was lost, the retry hits the primary key: sent once.
  const outgoing = useRef<{ body: string; id: string } | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  // report and block (M3-S, as the app's long-press menu): only on other players' visible messages
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [reporting, setReporting] = useState<Msg | null>(null);
  const [blocking, setBlocking] = useState<Msg | null>(null);
  const [blockedName, setBlockedName] = useState<string | null>(null);
  // a message's options only while it can still be reported: not after it is deleted, withheld or gone
  // a new copy of the thread (poll or reload) closes a menu whose message can no longer be reported
  const closeStaleMenu = (rows: Msg[]) => setMenuFor((open) => (open && rows.some((m) => m.id === open && canReport(m, meId)) ? open : null));

  // Every copy of the thread (poll, reload, check after a send) goes through apply(): copies are applied in the order
  // they were ASKED for, so a slow, older answer never replaces a newer one (review of #285, finding 5), and a copy
  // whose highest number is below what is shown is ignored (numbers only grow; an older snapshot cannot be newer).
  const mounted = useRef(true);
  const asked = useRef(0);
  const applied = useRef(0);
  const fetchThread = async () => { const n = ++asked.current; const { rows, noAccess } = await loadThread(createClient(), matchId); return { n, rows, noAccess }; };
  // the server refused explicitly (no_access: removed, left, hidden elsewhere, or the game cancelled): stop showing and
  // marking this conversation, and let the page show the game as it now is
  const [lost, setLost] = useState(false);
  const loseAccess = () => { if (!mounted.current) return; setLost(true); router.refresh(); };
  const apply = (n: number, rows: Msg[] | null, noAccess?: boolean): boolean => {
    if (noAccess) { if (n >= applied.current) { applied.current = n; loseAccess(); } return false; }
    if (!rows || n < applied.current) return false;
    applied.current = n;
    setMsgs((cur) => (signature(cur) === signature(rows) || shownUpTo(rows) < shownUpTo(cur) ? cur : rows));
    closeStaleMenu(rows);
    return true;
  };

  // poll the whole thread every 5 s, not just what is newer: a message deleted further up
  // would never come back through an incremental read (boring and reliable; realtime can replace it later)
  // (0121: the thread now carries sequence numbers; the page's first copy already has them)
  useEffect(() => {
    let alive = true;
    const poll = async () => { const { n, rows, noAccess } = await fetchThread(); if (alive) apply(n, rows, noAccess); };
    const id = setInterval(poll, 5000);
    return () => { alive = false; clearInterval(id); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matchId, meId]);

  // 0121 read-through (Paul, 6 Dec): opening the game does not read its chat; SEEING the end of the thread does, up to
  // the highest number shown: a message that arrived meanwhile has a higher number and stays unread.
  // Review of #285 (finding 2): "seen" now needs ALL of: the end of this thread on screen; this browser tab visible AND
  // focused (a background tab, or a window behind another, still polls and still lays out the thread, but nobody is
  // looking); the account signed in right now is the one this page was opened for (another tab may have switched
  // accounts); and the chat shown (not removed). A failed mark is retried while those still hold (5 s, 15 s, 30 s, then
  // every 60 s), not only the next time the end is seen.
  const markedUpTo = useRef(0);
  const inflight = useRef(false);
  const failures = useRef(0);
  const [atEnd, setAtEnd] = useState(false);
  const [active, setActive] = useState(pageActive);
  const [retry, setRetry] = useState(0);
  const [otherAccount, setOtherAccount] = useState(false);
  useEffect(() => {
    const el = bottom.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => setAtEnd(entries.some((e) => e.isIntersecting)));
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    const update = () => setActive(pageActive());
    document.addEventListener("visibilitychange", update);
    window.addEventListener("focus", update);
    window.addEventListener("blur", update);
    return () => { document.removeEventListener("visibilitychange", update); window.removeEventListener("focus", update); window.removeEventListener("blur", update); };
  }, []);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // set true in the body too: React's development double-mount runs this cleanup once before the real mount
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; clearTimeout(retryTimer.current); }; }, []);
  // what is true NOW, for the recheck after the asynchronous account check (review of #288, finding 2)
  const now = useRef({ atEnd: false, gone, lost: false, matchId });
  useEffect(() => { now.current = { atEnd, gone, lost, matchId }; }, [atEnd, gone, lost, matchId]);
  useEffect(() => {
    const upto = shownUpTo(msgs);
    if (!atEnd || !active || gone || lost || otherAccount || inflight.current || upto <= markedUpTo.current) return;
    const forMatch = matchId;
    inflight.current = true;
    clearTimeout(retryTimer.current);
    // the outcome is applied even if the thread changed meanwhile (a later run of this effect found it in flight and
    // stepped aside); `retry` then runs the check again with whatever is shown by then
    void (async () => {
      const supabase = createClient();
      const signedIn = await currentUserId(supabase);
      if (signedIn !== meId) {
        inflight.current = false;
        if (mounted.current && signedIn !== undefined) { setOtherAccount(true); router.refresh(); }
        return;
      }
      // checked again right before sending, after the await: the tab may have been hidden or blurred, the end scrolled
      // away, the chat removed or lost, or another conversation shown meanwhile. Then nothing is sent; the next change
      // of any of those runs this again.
      const c = now.current;
      if (!mounted.current || !pageActive() || !c.atEnd || c.gone || c.lost || c.matchId !== forMatch) { inflight.current = false; return; }
      const r = await markThreadRead(supabase, forMatch, upto);
      inflight.current = false;
      if (!mounted.current) return;
      if (r.ok) {
        failures.current = 0;
        markedUpTo.current = Math.max(markedUpTo.current, upto);
        window.dispatchEvent(new Event(NOTICES_READ_EVENT));   // the Messages count and the inbox follow
        setRetry((x) => x + 1);   // a message shown meanwhile is marked next
        return;
      }
      if (r.noAccess) { loseAccess(); return; }   // explicit refusal: nothing to retry
      const wait = RETRY_MS[Math.min(failures.current++, RETRY_MS.length - 1)];
      retryTimer.current = setTimeout(() => { if (mounted.current) setRetry((x) => x + 1); }, wait);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [atEnd, active, msgs, gone, lost, otherAccount, retry, matchId, meId]);

  // Keep the newest message in view ONLY inside the thread's own box, and only when the reader was already at its end.
  // It used to scroll the page to the chat on every new message (scrollIntoView), so a background poll could bring the
  // end on screen by itself. Never scrolls the page.
  const box = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const onScroll = () => { const b = box.current; if (b) stick.current = b.scrollHeight - b.scrollTop - b.clientHeight < 24; };
  useEffect(() => { const b = box.current; if (b && stick.current) b.scrollTop = b.scrollHeight; }, [msgs.length]);

  // the whole thread again, now: after a block the server withholds that player's messages
  async function reload() {
    const { n, rows } = await fetchThread();
    apply(n, rows);
  }
  async function block(m: Msg): Promise<string | null> {
    const p = await blockPlayer((fn, args) => createClient().rpc(fn, args), m.profile_id);
    if (p) return p;
    setBlockedName(m.name ?? "this player");
    await reload();
    return null;
  }

  async function removeMessage(id: string) {
    const before = msgs.find((m) => m.id === id);
    setError(null);
    setMsgs((cur) => cur.map((m) => (m.id === id ? { ...m, body: "", deleted: true } : m)));
    const { error } = await createClient().rpc("delete_match_message", { p_id: id });
    // H16: it used to reset the whole thread to the page's first copy (newer messages vanished) and said nothing.
    // Now only this message comes back, and the reason is shown (as the Activity fix, #83).
    if (error) {
      if (before) setMsgs((cur) => cur.map((m) => (m.id === id ? before : m)));
      setError(actionError(error.message));
    }
  }
  async function removeConversation() {
    const { error } = await createClient().rpc("hide_match", { p_match: matchId, p_hidden: true });
    if (!error) { setGone(true); setMsgs([]); }
  }

  /** Does the thread hold exactly this message (id, sender, text)? null when the thread can't be read. */
  async function findSent(id: string, body: string): Promise<{ sent: boolean; otherMessage: boolean; rows: Msg[]; n: number } | null> {
    const { n, rows } = await fetchThread();
    if (!rows) return null;
    const m = rows.find((r) => r.id === id);
    const sent = !!m && m.profile_id === meId && m.body === body;   // a deleted message has empty text: never a match
    return { sent, otherMessage: !!m && !sent, rows, n };
  }
  async function send(e?: React.FormEvent) {
    e?.preventDefault();
    const body = text.trim();
    if (!body) return;
    const retry = outgoing.current?.body === body;
    if (!retry) outgoing.current = { body, id: crypto.randomUUID() };
    const id = outgoing.current!.id;
    setBusy(true); setError(null);
    const supabase = createClient();
    const { data, error } = await supabase.from("match_messages").insert({ id, match_id: matchId, profile_id: meId, body }).select("id, profile_id, body, created_at").single();
    if (error) {
      // the text stays in the box; the rules are asked for once, then the same message is sent
      if (error.message?.includes("rules_not_accepted")) { setBusy(false); setRules(true); return; }
      const duplicate = error.code === "23505";
      // A duplicate key, or a retry refused for another reason (e.g. slow_down after a lost answer), counts as
      // sent only if the thread holds exactly this message: this id, from me, with this text. Anything else is
      // not proof (another unique rule, an id that names someone else's message): the text stays, try again.
      const found = duplicate || retry ? await findSent(id, body) : null;
      if (found?.sent) { apply(found.n, found.rows); }
      else {
        if (found?.otherMessage) outgoing.current = null;   // this id is taken by a different message: a new id next time
        setBusy(false);
        // H15: left the game (or was removed) elsewhere: say so and show the game as it now is, not "Refresh"
        if (notMember(error)) { setError(NOT_IN_GAME); router.refresh(); return; }
        setError(duplicate ? NOT_CONFIRMED : actionError(error.message));   // no connection: says so (H3)
        return;
      }
    } else if (data) setMsgs((cur) => (cur.some((m) => m.id === data.id) ? cur : [...cur, { ...data, name: "You" }]));
    else await reload();
    setBusy(false);
    outgoing.current = null; setText("");
  }
  async function acceptRules() {
    setBusy(true); setError(null);
    const { error } = await createClient().rpc("accept_community_rules");
    setBusy(false);
    if (error) { setError(actionError(error.message)); return; }
    setRules(false);
    await send();
  }

  if (lost && !gone) return (
    <section className="card p-5 text-center text-[15px] text-muted" role="status">{NOT_IN_GAME}</section>
  );
  if (gone) return (
    <section className="card p-5 text-center text-[15px] text-muted">
      You removed this conversation. <button onClick={async () => { await createClient().rpc("hide_match", { p_match: matchId, p_hidden: false }); location.reload(); }} className="font-semibold text-turf">Undo</button>
    </section>
  );

  // Website visual design v1: the game's chat as a proper thread. A day line between days; other players' messages
  // on the left with their initials and name; mine on the right in emerald; the composer pinned under the thread.
  const dayOf = (iso: string) => formatInTimeZone(new Date(iso), tz, "yyyy-MM-dd");
  const today = formatInTimeZone(new Date(), tz, "yyyy-MM-dd");
  const dayLabel = (iso: string) => (dayOf(iso) === today ? "Today" : formatInTimeZone(new Date(iso), tz, "EEE d MMM"));
  const initials = (n: string | null) => (n ?? "P").split(/\s+/).filter(Boolean).map((w) => [...w][0]).join("").slice(0, 2).toUpperCase();

  return (
    <section className="card overflow-hidden" aria-labelledby="game-chat">
      <div className="flex items-center justify-between gap-3 border-b border-grid px-4 py-3.5 lg:px-5">
        <div>
          <h2 id="game-chat" className="text-[18px] font-bold">Chat</h2>
          <p className="text-[13px] text-muted">Only players in this game can read it.</p>
        </div>
        {finished && <button onClick={removeConversation} className="min-h-11 text-sm font-semibold text-danger">Delete conversation</button>}
      </div>
      <div ref={box} onScroll={onScroll} className="flex max-h-[420px] min-h-[160px] flex-col gap-1.5 overflow-y-auto bg-paper px-3 py-4 text-[15px] lg:max-h-[480px] lg:px-5" aria-live="polite">
        {msgs.length === 0 && <p className="m-auto max-w-[280px] text-center text-[14px] text-muted">No messages yet. Agree on balls, who brings what and where to meet.</p>}
        {msgs.map((x, i) => {
          const mine = x.profile_id === meId;
          const newDay = i === 0 || dayOf(msgs[i - 1].created_at) !== dayOf(x.created_at);
          const sameSender = !newDay && i > 0 && msgs[i - 1].profile_id === x.profile_id;
          return (
            <div key={x.id} className="flex flex-col">
              {newDay && <div className="my-2 flex items-center gap-3 text-[12px] font-semibold uppercase tracking-[0.08em] text-muted"><span className="h-px flex-1 bg-grid" />{dayLabel(x.created_at)}<span className="h-px flex-1 bg-grid" /></div>}
              <div className={`flex items-end gap-2 ${mine ? "justify-end" : "justify-start"} ${sameSender ? "" : "mt-1.5"}`}>
                {!mine && (photos?.[x.profile_id] && !x.blocked
                  ? <span className={sameSender ? "invisible" : ""}><Avatar name={x.name} src={photos[x.profile_id]} size={32} /></span>
                  : <span aria-hidden="true" className={`grid h-8 w-8 shrink-0 place-items-center rounded-full bg-turf text-[12px] font-semibold text-white ${sameSender ? "invisible" : ""}`}>{initials(x.name)}</span>)}
                <div className={`group max-w-[78%] rounded-[18px] px-3.5 py-2 shadow-[0_1px_1px_rgba(0,42,25,0.04)] ${x.deleted ? "border border-dashed border-[#c9cfcb] bg-white text-muted" : mine ? "rounded-br-md bg-turf text-white" : "rounded-bl-md bg-white text-ink"}`}>
                  {!mine && !x.deleted && !x.blocked && !sameSender && (
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-[12px] font-semibold text-turf">{x.name ?? "Player"}</div>
                      <button type="button" onClick={() => setMenuFor(menuFor === x.id ? null : x.id)} aria-expanded={menuFor === x.id}
                        aria-label={`Options for ${x.name ?? "this player"}'s message`} className="-my-2 -me-2 flex h-9 w-10 shrink-0 items-center justify-center rounded-full text-base leading-none text-muted">⋯</button>
                    </div>
                  )}
                  {!mine && !x.deleted && !x.blocked && sameSender && (
                    <button type="button" onClick={() => setMenuFor(menuFor === x.id ? null : x.id)} aria-expanded={menuFor === x.id}
                      aria-label={`Options for ${x.name ?? "this player"}'s message`} className="float-right -my-1.5 -me-2 ms-1 flex h-8 w-9 items-center justify-center rounded-full text-base leading-none text-muted">⋯</button>
                  )}
                  {x.deleted ? <div className="text-[13px] italic">Message deleted</div> : x.blocked ? <div className="text-[13px] italic text-muted"><span>Message from a player you blocked</span> · <Link href={BLOCKED_PATH} className="not-italic underline">Blocked players</Link></div> : <div translate="no" className="whitespace-pre-wrap break-words leading-snug">{x.body}</div>}
                  {menuFor === x.id && canReport(x, meId) && (
                    <div className="mt-1.5 flex flex-col items-start gap-0.5 border-t border-grid pt-1.5" role="group" aria-label="Message options">
                      <button type="button" onClick={() => { setMenuFor(null); setReporting(x); }} className="min-h-9 text-sm font-medium text-ink">Report message</button>
                      <button type="button" onClick={() => { setMenuFor(null); setBlocking(x); }} className="min-h-9 text-sm font-medium text-danger">Block {x.name ?? "this player"}</button>
                    </div>
                  )}
                  <div className={`mt-0.5 flex items-center justify-end gap-2 text-[12px] ${mine && !x.deleted ? "text-white/75" : "text-muted"}`}>
                    {!x.deleted && mine && <button onClick={() => removeMessage(x.id)} className="underline underline-offset-2">Delete</button>}
                    <span>{formatInTimeZone(new Date(x.created_at), tz, "HH:mm")}</span>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
        <div ref={bottom} />
      </div>
      <div className="border-t border-grid bg-white px-3 py-3 lg:px-5">
        {rules && (
          <div className="mb-3 rounded-[14px] bg-turf-soft p-4 text-[14px]" role="dialog" aria-label={COMMUNITY_RULES_TITLE}>
            <p className="mb-2 font-semibold text-turf">{COMMUNITY_RULES_TITLE}</p>
            <ol className="mb-3 list-decimal space-y-1 ps-5">{COMMUNITY_RULES.map((r) => <li key={r}>{r}</li>)}</ol>
            <div className="flex gap-2">
              <button disabled={busy} onClick={acceptRules} className="rounded-[14px] bg-turf px-5 py-2.5 font-semibold text-white disabled:opacity-50">I agree</button>
              <button disabled={busy} onClick={() => setRules(false)} className="rounded-[14px] border border-[#c9cfcb] bg-white px-5 py-2.5 font-semibold">Not now</button>
            </div>
          </div>
        )}
        {blockedName && (
          <p role="status" className="mb-3 rounded-xl bg-paper px-3.5 py-2.5 text-sm">
            You blocked {blockedName}. You won&apos;t see their messages. <Link href={BLOCKED_PATH} className="font-semibold text-turf underline">Blocked players</Link>
          </p>
        )}
        {error && <p role="alert" className="mb-3 rounded-xl bg-[#fdf2f2] px-3.5 py-2.5 text-sm text-danger">{error}</p>}
        {hasName ? (
          <form onSubmit={send} className="flex items-center gap-2">
            <input aria-label="Message" className="h-12 min-w-0 flex-1 rounded-full border border-[#c9cfcb] bg-white px-4 text-base outline-none focus:border-turf focus-visible:outline-2 focus-visible:outline-turf" placeholder="Message" maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} />
            <button disabled={busy || !text.trim()} className="h-12 rounded-full bg-turf px-5 font-semibold text-white disabled:opacity-40">Send</button>
          </form>
        ) : (
          // the name rule covers chat too (Paul, 4 Dec): a member with no name adds it first, then comes back here
          <NameFirst next={`/matches/${matchId}`} action="chat" />
        )}
      </div>
      {reporting && (
        <ReportSheet name={reporting.name} onClose={() => setReporting(null)}
          onSend={(reason, note) => reportMessage((fn, args) => createClient().rpc(fn, args), reporting.id, reason, note)}
          onBlock={() => { setBlocking(reporting); setReporting(null); }} />
      )}
      {blocking && (
        <SafetyConfirm title={`Block ${blocking.name ?? "this player"}?`} text={BLOCK_EXPLAINED} action="Block" destructive linkBlocked
          onConfirm={() => block(blocking)} onClose={() => setBlocking(null)} />
      )}
    </section>
  );
}
