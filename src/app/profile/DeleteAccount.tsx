"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ACCOUNT_CHANGED, ACCOUNT_CHANGED_AFTER, SESSION_UNKNOWN, SIGNOUT_FAILED, NO_OWN_SESSION, CLOSE_UNKNOWN, CONFIRM_TITLE, CONFIRM_TEXT, REAUTH_TEXT, RELAY_TEXT, GRACE_BUTTON, GRACE_CONFIRM_TITLE, GRACE_CONFIRM_TEXT, GRACE_CONFIRM_BUTTON, graceRequestText, legacyRequestText, PENDING_CHECKING, PENDING_UNREAD } from "@/lib/deletion/copy";
import { isAppleRelay } from "@/lib/deletion/appleRelay";

/**
 * M2 (0086): "Delete my account" on the profile page. One confirmation, no undo (D1). Confirming calls
 * /api/account/close, which closes the account, signs the person out everywhere and starts the deletion; this browser
 * then clears its own session and shows /account-closed. Nothing here ever says the data IS deleted (D5).
 *
 * Review 23 Nov:
 *  - closing needs a recent sign-in. If this session is older than 10 minutes, the server answers reauth_required:
 *    we email a sign-in code to the account's address, the person types it, and the same confirmation goes through.
 *    No second confirmation; only the code.
 *  - someone who asked to delete in an older app version (request-and-wait) sees that request with "Keep my
 *    account", as that app promised, and can also delete now.
 * If this browser is somehow still signed in to an account that is already closed, it signs out and shows the same page.
 * 26 Dec: an Apple Hide My Email address may not receive the code. Such an account is offered the choice of a code or
 * the 24-hour request (request_account_deletion: locked at once, deleted after 24 hours, can be kept until then), so
 * deletion never depends on an e-mail reaching Apple's relay, and never on owning an iPhone.
 * Before 0086 exists the section shows nothing.
 */
type State = { status: string; requested_at?: string; closed?: boolean } | null;
const MESSAGES: Record<string, string> = {
  // 0151: staff can delete their accounts (a sole owner's is held for a hand-over). staff_role now only answers a club
  // role that changed while the account was being closed (Paul, 16 Dec night: N-1); nothing was changed, so try again.
  staff_role: "Your club role changed while we were closing your account, so nothing was changed. Please try again.",
  admin_role: "Admin accounts can't be deleted here. Contact MatchSlot support.",
  not_authenticated: "Your session has ended. Sign in again, then try again.",
};
const GENERIC = "That did not work, and nothing was changed. Please try again.";
/**
 * 26 Dec (Main, M5 review): the 24-hour route (request_account_deletion, 0079/0086) still refuses any club staff member
 * (staff_role) and admins; only the immediate route was opened to staff in 0151. The close-path text above would be
 * wrong here, so this route has its own: nothing was requested; the sign-in code (or support) is the way.
 */
const GRACE_UNKNOWN = "We couldn't confirm your request. Check your connection, then open this page again to see whether your account is locked.";
const GRACE_MESSAGES: Record<string, string> = {
  staff_role: "Club team members can't use the 24-hour request, so nothing was requested. Send yourself a sign-in code instead, or contact MatchSlot support.",
  admin_role: MESSAGES.admin_role,
  not_authenticated: MESSAGES.not_authenticated,
};

/**
 * 0112: an account that used Sign in with Apple is shown how to remove MatchSlot from the Apple ID unless the server
 * confirmed the revocation (`appleRevoked`). Unknown (an error, or an already-closed account) counts as unconfirmed.
 */
/** Whether `subject` signed in with Apple, asked with subject's own token (28 Dec: never another account's identities).
 *  null: unknown (the caller then can't vouch for the account; it does not sign out). */
async function usedApple(supabase: ReturnType<typeof createClient>, subject: string, token: string): Promise<boolean | null> {
  try {
    const { data, error } = await supabase.auth.getUser(token);
    if (error || data.user?.id !== subject) return null;
    return (data.user?.identities ?? []).some((i) => i.provider === "apple");
  } catch { return null; }
}

/**
 * M5 (overnight 26-27 Dec) + M3 (27 Dec, identity): after a lost or failed answer, what actually happened TO THE ACCOUNT
 * THAT ASKED. Three outcomes, never a guess:
 *   closed      the state read as that account shows closed ('held' = a sole owner's club waits for a hand-over);
 *   not_closed  read as that account and Auth confirms that same account (the close is one transaction: nothing changed);
 *   unknown     anything else: the read failed or was malformed; this browser no longer holds that account's session, or
 *               holds another account's (signed in from another tab); Auth confirms nobody or someone else. Nothing about
 *               the asking account is then shown, and nobody is signed out.
 * The read runs with this browser's current session, so the session is checked to be the asking account's before and
 * after it. my_account_deletion answers null both for "no request" and for a signed-out caller, and a committed close
 * revokes the sessions, so "not closed" also needs Auth's own confirmation of that account.
 */
type Outcome = { kind: "closed"; handover: boolean } | { kind: "not_closed" } | { kind: "unknown" } | { kind: "switched" };
type Client = ReturnType<typeof createClient>;
/** 28 Dec (Paul): whose session this browser holds, in three answers. A failed or malformed read is "unknown", never
 *  "none": nothing is ever signed out, closed or shown on an unknown session. */
type SessionRead = { kind: "user"; id: string } | { kind: "none" } | { kind: "unknown" };
async function sessionRead(supabase: Client): Promise<SessionRead> {
  try {
    const r = await supabase.auth.getSession();
    if (r.error) return { kind: "unknown" };
    const ses = r.data.session;
    if (!ses) return { kind: "none" };
    return typeof ses.user?.id === "string" && ses.user.id ? { kind: "user", id: ses.user.id } : { kind: "unknown" };
  } catch { return { kind: "unknown" }; }
}
/** The signed-in account's id, or null when there is none OR it can't be read (callers that act must use sessionRead). */
const sessionUser = async (supabase: Client) => { const r = await sessionRead(supabase); return r.kind === "user" ? r.id : null; };
/**
 * M2 (27-28 Dec, independent review): every call about the asking account carries THAT account's own access token
 * (the app's release_hold / session.tsx rule), taken while the browser's session is still that account's. A request
 * prepared for A can then never act as, read, or sign out another account signed in meanwhile. No token (no session,
 * or another account's session): nothing is sent.
 */
type Bound = { id: string; token: string };
async function boundTo(supabase: Client, subject: string | null): Promise<Bound | null> {
  if (!subject) return null;
  try {
    const s = (await supabase.auth.getSession()).data.session;
    return s?.user?.id === subject && s.access_token ? { id: s.user.id, token: s.access_token } : null;
  } catch { return null; }
}
type Answer = PromiseLike<{ data: unknown; error: { message?: string; code?: string } | null }>;
/** The calls of one account, each sent with that account's own token. Used as `const asSubject = boundRpc(supabase, b)`
 *  then a call of asSubject with the function name and its argument object written out, so the database stage checker
 *  reads every function name and its keys at the call
 *  (website-stage-compat manual.json: wrapper "asSubject"). */
function boundRpc(supabase: Client, b: Bound) {
  return (fn: string, args: Record<string, unknown>): Answer => {
    const call = supabase.rpc(fn, args) as unknown as Answer & { setHeader?: (k: string, v: string) => Answer };
    // fail closed: never send an unbound request (it would carry whatever session the client holds)
    if (typeof call.setHeader !== "function") return Promise.resolve({ data: null, error: { message: "account_token_unbound" } });
    return call.setHeader("Authorization", `Bearer ${b.token}`);
  };
}
async function ownDeletion(supabase: Client, subject: string | null): Promise<{ ok: true; data: State } | { ok: false; switched?: true }> {
  const b = await boundTo(supabase, subject);
  if (!b) { const now = await sessionRead(supabase); return subject && now.kind === "user" ? { ok: false, switched: true } : { ok: false }; }
  try {
    const asSubject = boundRpc(supabase, b);
    const s = await asSubject("my_account_deletion", {});   // answered as b.id, whoever is signed in by now
    // the answer is about b.id; it is shown only while this browser is still b.id's (never to an account signed in since)
    const now = await sessionRead(supabase);
    if (now.kind !== "user") return { ok: false };                      // unknown (or gone): the outcome stays unknown
    if (now.id !== subject) return { ok: false, switched: true };
    if (s.error) return { ok: false };
    const d = s.data ?? null;
    if (d !== null && (typeof d !== "object" || typeof (d as { status?: unknown }).status !== "string")) return { ok: false };   // malformed
    return { ok: true, data: d as State };
  } catch { return { ok: false }; }
}
async function authConfirms(supabase: Client, subject: string): Promise<boolean> {
  const b = await boundTo(supabase, subject);
  if (!b) return false;
  try { const u = await supabase.auth.getUser(b.token); return !u.error && u.data.user?.id === subject; } catch { return false; }
}
async function closeOutcome(supabase: Client, subject: string | null): Promise<Outcome> {
  const r = await ownDeletion(supabase, subject);
  if (!r.ok) return r.switched ? { kind: "switched" } : { kind: "unknown" };
  if (r.data?.closed) return { kind: "closed", handover: r.data.status === "held" };
  return (await authConfirms(supabase, subject!)) ? { kind: "not_closed" } : { kind: "unknown" };
}

type Left = "left" | "changed" | "unknown" | "signout_failed";
/** What this browser holds now, measured against the closed account: ok (still subject's), gone (no session at all),
 *  changed (another account), or unknown (unreadable). */
async function stillSubject(supabase: Client, subject: string): Promise<"ok" | "gone" | "changed" | "unknown"> {
  const now = await sessionRead(supabase);
  return now.kind === "none" ? "gone" : now.kind === "unknown" ? "unknown" : now.id === subject ? "ok" : "changed";
}
const closedPage = (apple: boolean, handovers: number) => {
  const q = [apple ? "apple=1" : "", handovers > 0 ? "handover=1" : ""].filter(Boolean).join("&");
  // a full page load, not router.push: nothing the browser held for this person survives into the next page
  window.location.assign(q ? `/account-closed?${q}` : "/account-closed");
};
/** Leaves for the closed page, signing THIS browser out, only while its session is still the closed account's (M2).
 *  28 Dec (Paul): an unknown session is never "no session"; the account is checked again IMMEDIATELY before the sign-out
 *  (nothing awaited in between), after the Apple check; and the closed page is shown only once the sign-out is confirmed. */
async function leave(supabase: ReturnType<typeof createClient>, subject: string | null, appleRevoked = false, handovers = 0): Promise<Left> {
  if (!subject) return "unknown";
  const b = await boundTo(supabase, subject);           // the closed account's session and token, or nothing
  if (!b) {
    const s = await stillSubject(supabase, subject);
    // no session left in this browser (= the app's "done"): nobody to sign out; the closed page, without Apple's steps
    // (they can't be checked without the account's token)
    if (s === "gone") { closedPage(false, handovers); return "left"; }
    return s === "changed" ? "changed" : "unknown";
  }
  let apple = false;
  if (!appleRevoked) {
    const a = await usedApple(supabase, subject, b.token);   // asked as subject, with subject's token
    apple = a === true;                                   // unknown (e.g. the close already revoked the token): as before, not shown
  }
  // the final check, directly before the sign-out: a switch during the Apple check is caught here
  const last = await stillSubject(supabase, subject);
  if (last === "gone") { closedPage(apple, handovers); return "left"; }
  if (last !== "ok") return last;
  let failed = false;
  try { const r = await supabase.auth.signOut({ scope: "local" }); failed = !!r?.error; } catch { failed = true; }
  // success only when the browser now holds no session at all
  if (failed || (await sessionRead(supabase)).kind !== "none") return "signout_failed";
  closedPage(apple, handovers);
  return "left";
}
const afterLeave = (r: Left) => (r === "changed" ? ACCOUNT_CHANGED_AFTER : r === "unknown" ? SESSION_UNKNOWN : r === "signout_failed" ? SIGNOUT_FAILED : null);

/** keptHref (draft 128, /account-pending): where to go once "Keep my account" succeeded — the account reads again there.
 *  account (/account-pending): the account the page was opened for. That page has nothing else on it, so there a failed
 *  read, another account signed in meanwhile, or a sign-out that failed is SAID (on the profile the section stays hidden). */
export default function DeleteAccount({ keptHref, account }: { keptHref?: string; account?: string } = {}) {
  const supabase = createClient();
  const [state, setState] = useState<State | undefined>(undefined);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [codeFor, setCodeFor] = useState<string | null>(null);   // the address a sign-in code was sent to
  const [code, setCode] = useState("");
  const [relayFor, setRelayFor] = useState<string | null>(null);   // a Hide My Email address: code or 24-hour request
  const [requestedHere, setRequestedHere] = useState(false);
  const [graceAsk, setGraceAsk] = useState(false);   // the 24-hour request's own confirmation (Paul, 26 Dec)
  // M3 (27 Dec): the account this page was opened for. Every close or request names it, and every recovery read must be
  // made as it; a different account signed in meanwhile (another tab) is never closed, read or signed out by this page.
  const pageAccount = useRef<string | null>(account ?? null);
  const [opening, setOpening] = useState<string | null>(PENDING_CHECKING);   // /account-pending only: what the first read found
  const [attempt, setAttempt] = useState(0);
  const subjectNow = async () => pageAccount.current ?? (pageAccount.current = await sessionUser(supabase));

  useEffect(() => {
    // 28 Dec: the opening read is bound to the page's account too (one session read, then the read with its token);
    // an unreadable session or a failed read keeps the section hidden, and only that account is ever signed out
    void (async () => {
      const id = pageAccount.current ?? (await sessionUser(supabase));
      pageAccount.current ??= id;
      if (!id) { setState(undefined); return; }
      const r = await ownDeletion(supabase, id);
      // before 0079/0086, a failed read or another account: hidden
      if (!r.ok) { setState(undefined); setOpening(r.switched ? ACCOUNT_CHANGED_AFTER : PENDING_UNREAD); return; }
      const s = (r.data as State) ?? null;
      if (s?.closed) { const m = afterLeave(await leave(supabase, id)); if (m) setOpening(m); return; }
      if (s === null && keptHref) { window.location.assign(keptHref); return; }   // no request any more (kept elsewhere)
      setState(s);
    })();
  }, [attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  if (account && (state === undefined || state?.closed)) return (
    <div className="flex flex-col gap-3" role="status">
      <p className="text-sm">{opening}</p>
      {opening === PENDING_UNREAD && <button type="button" className="btn btn-secondary" onClick={() => { setOpening(PENDING_CHECKING); setAttempt((n) => n + 1); }}>Try again</button>}
    </div>
  );
  if (state === undefined || state?.closed) return null;

  async function sendCode(): Promise<boolean> {
    const { data } = await supabase.auth.getUser();
    const email = data.user?.email;
    if (!email) { setError("We couldn't send you a sign-in code. Contact MatchSlot support to delete your account."); return false; }
    const { error } = await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
    if (error) { setError("We couldn't send the code just now. Please try again in a minute."); return false; }
    setCodeFor(email); setCode("");
    return true;
  }

  async function confirm() {
    setBusy(true); setError(null);
    const subject = await subjectNow();   // M3: the account this page is closing; the server refuses any other
    let res: Response | null = null;
    try {
      res = await fetch("/api/account/close", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ confirm: true, ...(subject ? { subject } : {}) }) });
    } catch { /* offline: unknown whether it reached us; the check below decides */ }
    if (res?.ok) {
      const body = (await res.json().catch(() => ({}))) as { closed?: unknown; appleRevoked?: unknown; handovers?: unknown };
      // a 200 is only sent after the close committed; an unreadable body must not hide a pending club hand-over
      let handovers = Number(body.handovers) || 0;
      if (body.closed !== true) { const o = await closeOutcome(supabase, subject); if (o.kind === "closed" && o.handover) handovers = 1; }
      { const m = afterLeave(await leave(supabase, subject, body.appleRevoked === true, handovers)); if (m) { setBusy(false); setError(m); } }
      return;
    }
    const errCode = res ? ((await res.json().catch(() => ({}))) as { error?: string }).error : undefined;
    if (errCode === "reauth_required") {
      const { data } = await supabase.auth.getUser();
      if (isAppleRelay(data.user?.email)) { setRelayFor(data.user?.email ?? null); setBusy(false); return; }
      await sendCode(); setBusy(false); return;
    }
    if (!res || res.status >= 500) {
      // the close may have committed before the error: read what happened, as this account
      const o = await closeOutcome(supabase, subject);
      if (o.kind === "closed") { const m = afterLeave(await leave(supabase, subject, false, o.handover ? 1 : 0)); if (m) { setBusy(false); setError(m); } return; }
      if (o.kind === "unknown") { setBusy(false); setError(CLOSE_UNKNOWN); return; }
      if (o.kind === "switched") { setBusy(false); setError(ACCOUNT_CHANGED_AFTER); return; }
    }
    if (errCode === "account_changed") { setBusy(false); setError(ACCOUNT_CHANGED); return; }
    setBusy(false);
    setError(MESSAGES[errCode ?? ""] ?? GENERIC);   // refused, or read back as not closed: nothing was changed
  }

  async function verifyAndConfirm() {
    if (!codeFor) return;
    setBusy(true); setError(null);
    const { error } = await supabase.auth.verifyOtp({ email: codeFor, token: code.trim(), type: "email" });
    if (error) { setBusy(false); setError("That code didn't work. Check it, or send a new one."); return; }
    setCodeFor(null);
    await confirm();   // a fresh sign-in: the same confirmation now goes through
  }

  async function requestGrace() {
    setBusy(true); setError(null);
    const subject = await subjectNow();   // M3: the account that asks
    const b = await boundTo(supabase, subject);   // M2: sent only as that account, with its own token
    if (!b) { const now = await sessionRead(supabase); setBusy(false); setError(now.kind === "user" ? ACCOUNT_CHANGED : now.kind === "none" ? NO_OWN_SESSION : SESSION_UNKNOWN); return; }
    let data: unknown = null, error: { message?: string } | null = null;
    const asSubject = boundRpc(supabase, b);
    try { ({ data, error } = await asSubject("request_account_deletion", { p_via: "web" })); } catch { error = { message: "network" }; }
    if (error) {
      const refused = GRACE_MESSAGES[error.message ?? ""];
      if (refused) { setBusy(false); setError(refused); return; }
      // Same rule as the app (Aux 46588f26, 26 Dec): never suggest a request that wasn't made, nor deny one that was. The
      // answer may have been lost after the request committed: read the account's state; only a recorded request counts.
      // M3: only a read made as the asking account, before and after, counts; "nothing" also needs Auth's confirmation
      const r = await ownDeletion(supabase, subject);
      setBusy(false);
      if (r.ok && r.data?.status === "requested") {
        setRelayFor(null); setGraceAsk(false); setConfirming(false); setRequestedHere(true);
        setState({ status: "requested", requested_at: r.data.requested_at }); return;
      }
      if (!r.ok && r.switched) { setError(ACCOUNT_CHANGED_AFTER); return; }
      if (r.ok && r.data === null && subject && (await authConfirms(supabase, subject))) { setError(GENERIC); return; }   // nothing was changed
      setError(GRACE_UNKNOWN); return;   // can't tell (or a closed state the page will pick up on reload): say so, and how to check
    }
    setBusy(false);
    const d = (data ?? {}) as { status?: string; requested_at?: string };
    setRelayFor(null); setGraceAsk(false); setConfirming(false); setRequestedHere(true);
    if (d.status && d.status !== "requested") { const m = afterLeave(await leave(supabase, subject)); if (m) setError(m); return; }   // already closed in one step
    setState({ status: "requested", requested_at: d.requested_at });
  }

  async function keep() {
    setBusy(true); setError(null);
    const b = await boundTo(supabase, await subjectNow());   // M2: only the account whose request this page shows
    if (!b) { const now = await sessionRead(supabase); setBusy(false); setError(now.kind === "user" ? ACCOUNT_CHANGED : now.kind === "none" ? NO_OWN_SESSION : SESSION_UNKNOWN); return; }
    let error: { message?: string } | null = null;
    const asSubject = boundRpc(supabase, b);
    try { ({ error } = await asSubject("cancel_account_deletion", {})); } catch { error = { message: "network" }; }
    if (error) {
      // the answer may be lost after the request was cancelled: read it back as that account; only a read decides
      const r = await ownDeletion(supabase, b.id);
      setBusy(false);
      if (r.ok && r.data === null) { setState(null); if (keptHref) window.location.assign(keptHref); return; }   // kept: no request any more
      setError(r.ok ? GENERIC : r.switched ? ACCOUNT_CHANGED_AFTER : GRACE_UNKNOWN); return;
    }
    setBusy(false);
    setState(null);
    if (keptHref) window.location.assign(keptHref);
  }

  // 29 Dec (Paul's deletion test): while a 24-hour request runs, "Keep my account" is only ever the button that cancels it.
  // These buttons just close a step, so there they say "Go back"; with no request, closing the step does keep the account.
  const closeLabel = state?.status === "requested" ? "Go back" : "Keep my account";

  return (
    <section className="flex scroll-mt-28 flex-col gap-3 rounded-[16px] border border-[#f3c9c5] bg-[#fdf2f2] p-4 lg:rounded-[20px] lg:p-5" aria-labelledby="delete-account">
      {/* destructive (standards v1.2): error red on its tint, always with an icon and words */}
      <div className="flex items-center gap-2"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#b42318" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /></svg><h3 id="delete-account" className="text-[15px] font-semibold text-danger">Delete account</h3><span className="ms-auto rounded-full bg-white px-2 py-0.5 text-[12px] font-semibold text-danger">Permanent</span></div>
      {relayFor && !codeFor && graceAsk ? (
        <div role="alertdialog" aria-labelledby="grace-title" aria-describedby="grace-text" className="flex flex-col gap-3">
          <h4 id="grace-title" className="font-bold">{GRACE_CONFIRM_TITLE}</h4>
          <p id="grace-text" className="text-sm">{GRACE_CONFIRM_TEXT}</p>
          <button type="button" disabled={busy} onClick={() => void requestGrace()} className="btn bg-danger text-white disabled:opacity-50">{busy ? "Sending your request…" : GRACE_CONFIRM_BUTTON}</button>
          <button type="button" disabled={busy} onClick={() => { setGraceAsk(false); setRelayFor(null); setConfirming(false); setError(null); }} className="btn btn-secondary">{closeLabel}</button>
        </div>
      ) : relayFor && !codeFor ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm">{RELAY_TEXT}</p>
          <button type="button" disabled={busy} onClick={() => { setRelayFor(null); void sendCode(); }} className="btn btn-secondary">Send a sign-in code</button>
          <button type="button" disabled={busy} onClick={() => setGraceAsk(true)} className="btn btn-danger">{GRACE_BUTTON}</button>
          <button type="button" disabled={busy} onClick={() => { setRelayFor(null); setConfirming(false); setError(null); }} className="btn btn-secondary">{closeLabel}</button>
        </div>
      ) : codeFor ? (
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void verifyAndConfirm(); }}>
          <p className="text-sm">{REAUTH_TEXT} <b>{codeFor}</b></p>
          <label className="flex flex-col gap-1 text-sm">Sign-in code
            <input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" maxLength={10}
              className="min-h-11 rounded-xl border border-grid bg-white px-3 py-2.5 text-base tracking-widest" />
          </label>
          <button type="submit" disabled={busy || code.trim().length < 6} className="btn bg-danger text-white disabled:opacity-50">{busy ? "Closing your account…" : "Confirm and delete my account"}</button>
          <button type="button" disabled={busy} onClick={() => void sendCode()} className="btn btn-secondary">Send a new code</button>
          <button type="button" disabled={busy} onClick={() => { setCodeFor(null); setConfirming(false); setError(null); }} className="btn btn-secondary">{closeLabel}</button>
        </form>
      ) : state?.status === "requested" && !confirming ? (
        <>
          <p className="text-sm">{requestedHere || account ? graceRequestText(state.requested_at) : legacyRequestText(state.requested_at)}</p>
          <button type="button" onClick={keep} disabled={busy} className="btn btn-secondary">Keep my account</button>
          <button type="button" onClick={() => setConfirming(true)} disabled={busy} className="btn btn-danger">Delete my account now…</button>
        </>
      ) : confirming ? (
        <div role="alertdialog" aria-labelledby="delete-account-title" aria-describedby="delete-account-text" className="flex flex-col gap-3">
          <h4 id="delete-account-title" className="font-bold">{CONFIRM_TITLE}</h4>
          <p id="delete-account-text" className="text-sm">{CONFIRM_TEXT}</p>
          <button type="button" onClick={confirm} disabled={busy} className="btn bg-danger text-white disabled:opacity-50">{busy ? "Closing your account…" : "Delete my account"}</button>
          <button type="button" onClick={() => { setConfirming(false); setError(null); }} disabled={busy} className="btn btn-secondary">{closeLabel}</button>
        </div>
      ) : (
        <>
          <p className="text-sm text-ink">Permanently delete your MatchSlot account. <Link href="/delete-account" className="font-semibold text-turf">What is deleted</Link></p>
          <button type="button" onClick={() => setConfirming(true)} className="btn btn-danger">Delete my account…</button>
        </>
      )}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </section>
  );
}
