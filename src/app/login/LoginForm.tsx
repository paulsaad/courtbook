"use client";

import { useEffect, useRef, useState } from "react";
import { sendCodeError, verifyCodeError } from "@/lib/authText";
import { useRouter, useSearchParams } from "next/navigation";
import { safeNextPath } from "@/lib/safeNext";
import { createClient } from "@/lib/supabase/client";
import Link from "next/link";
import { FullLogo } from "@/components/Brand";
import { reportAuthError } from "@/lib/report";
import { LegalLinks } from "@/components/legal";

const ERRORS: Record<string, string> = {
  link: "That sign-in link expired, was already used, or was opened in a different browser than the one you asked from. Request a new one below.",
};
const COOLDOWN_S = 30;

export default function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get("next") ?? "/";
  const safeNext = safeNextPath(next);
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(() => { const e = params.get("error"); return e ? ERRORS[e] ?? "Sign-in failed. Please request a new link." : null; });
  const [cooldown, setCooldown] = useState(0);
  const [code, setCode] = useState("");
  const [verifying, setVerifying] = useState(false);
  // H6: on the code step, focus goes to the code field (it was left on the page body, so keyboard and
  // screen-reader users had to find it)
  const codeField = useRef<HTMLInputElement>(null);
  useEffect(() => { if (state === "sent") codeField.current?.focus(); }, [state]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const [gBusy, setGBusy] = useState(false);
  async function google() {
    setGBusy(true); setError(null);
    const { error } = await createClient().auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(safeNext)}`, queryParams: { prompt: "select_account" } },
    });
    if (error) { void reportAuthError("authGoogleStart", error); setGBusy(false); setError("Google sign-in is not available right now. Use your email below."); }
  }

  async function send(e?: React.FormEvent) {
    e?.preventDefault();
    setState("sending"); setError(null);
    // Code only: the email carries a code and no sign-in link (live and staging templates), so no
    // emailRedirectTo. /auth/callback stays for Google.
    const { error } = await createClient().auth.signInWithOtp({ email: email.trim() });
    if (error) { void reportAuthError("authCodeSend", error); setState("idle"); setError(sendCodeError(error)); return; }
    setState("sent"); setCooldown(COOLDOWN_S); setCode("");
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setVerifying(true); setError(null);
    const { error } = await createClient().auth.verifyOtp({ email: email.trim(), token: code.trim(), type: "email" });
    setVerifying(false);
    if (error) { void reportAuthError("authCodeCheck", error); setError(verifyCodeError(error)); return; }
    router.replace(safeNext); router.refresh();
  }

  const input = "h-[52px] rounded-[14px] border border-[#c9cfcb] bg-white px-4 text-base outline-none focus:border-turf focus-visible:outline-2 focus-visible:outline-turf";
  const primary = "h-[52px] rounded-[14px] bg-turf px-5 text-base font-semibold text-white disabled:opacity-50";

  return (
    // Website visual design v1 (approved 4 Dec): split screen on desktop (the full approved logo on dark emerald, the
    // form on the page ground); on a phone the logo band sits above the form. One identity: the logo alone, no name beside it.
    <main className="flex min-h-screen flex-col lg:-mt-16 lg:grid lg:grid-cols-2">
      <section className="flex flex-col items-center justify-center gap-5 border-b-[3px] border-signature bg-night px-6 pb-7 pt-10 text-center text-white lg:border-b-0 lg:px-14 lg:py-16">
        <FullLogo size={420} tone="dark" className="w-[196px] lg:w-[420px]" />
        <p className="hidden max-w-[400px] text-[17px] leading-relaxed text-[#b9d6c7] lg:block">Discover courts, find players and connect with coaches across Lebanon.</p>
        <p className="hidden text-[13px] text-[#b9d6c7] lg:mt-12 lg:block">For players aged 18 and over</p>
      </section>
      <section className="flex flex-1 flex-col px-6 py-7 lg:justify-center lg:px-14">
        <div className="mx-auto flex w-full max-w-[400px] flex-col gap-5">
          <Link href="/" className="self-start text-sm font-semibold text-turf">‹ Back to home</Link>
          <div className="flex flex-col gap-2">
            <h1 className="text-[26px] font-bold tracking-[-0.02em] lg:text-[32px]">{state === "sent" ? "Check your email" : "Sign in or create an account"}</h1>
            {state !== "sent" && <p className="text-[15px] text-muted">No password needed. New to MatchSlot? Your account is created when you sign in.</p>}
          </div>
          {error && <p role="alert" className="rounded-xl bg-[#fdf2f2] px-3.5 py-2.5 text-sm text-danger">{error}</p>}
          {state !== "sent" && (
            <>
              <button type="button" onClick={google} disabled={gBusy} className="flex h-[52px] w-full items-center justify-center gap-3 rounded-[14px] border border-[#c9cfcb] bg-white px-4 text-base font-semibold disabled:opacity-50">
                <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.5l6.7-6.7C35.6 2.6 30.2 0 24 0 14.6 0 6.5 5.4 2.6 13.3l7.8 6C12.3 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z"/><path fill="#FBBC05" d="M10.4 28.7A14.6 14.6 0 0 1 9.5 24c0-1.6.3-3.2.8-4.7l-7.8-6A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.7l7.8-6z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.9 2.3-8.4 2.3-6.3 0-11.7-4.1-13.6-9.9l-7.8 6C6.5 42.6 14.6 48 24 48z"/></svg>
                {gBusy ? "Opening Google…" : "Continue with Google"}
              </button>
              <div className="flex items-center gap-3 text-[13px] text-muted"><span className="h-px flex-1 bg-grid" />or with your email<span className="h-px flex-1 bg-grid" /></div>
            </>
          )}

          {state === "sent" ? (
            <div className="flex flex-col gap-4">
              <div className="card p-4 text-[15px]">
                <p className="font-semibold">Email sent to {email.trim()}</p>
                <p className="mt-1 text-muted">Type the code from the email here.</p>
              </div>
              <form onSubmit={verify} className="flex gap-2">
                <input ref={codeField} aria-label="Sign-in code" className={`${input} min-w-0 flex-1 tracking-widest`} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6,10}" placeholder="12345678" value={code} onChange={(e) => setCode(e.target.value)} />
                <button disabled={verifying || !/^[0-9]{6,10}$/.test(code.trim())} className={primary}>{verifying ? "…" : "Continue"}</button>
              </form>
              <div className="flex items-center justify-between text-sm">
                <button onClick={() => send()} disabled={cooldown > 0 || state !== "sent"} className="min-h-11 font-semibold text-turf underline disabled:font-normal disabled:text-muted disabled:no-underline">{cooldown > 0 ? `Resend in ${cooldown}s` : "Resend email"}</button>
                <button onClick={() => { setState("idle"); setError(null); }} className="min-h-11 text-muted underline">Change email</button>
              </div>
            </div>
          ) : (
            <form onSubmit={send} className="flex flex-col gap-3">
              <label className="flex flex-col gap-1.5 text-sm font-medium">Email
                <input type="email" aria-label="Email" required autoComplete="email" inputMode="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} className={input} />
              </label>
              <button type="submit" disabled={state === "sending"} className={primary}>{state === "sending" ? "Sending…" : "Email me a sign-in code"}</button>
              <p className="text-center text-[13px] text-muted">We email you a code. Once per device: you stay signed in.</p>
            </form>
          )}
          <LegalLinks className="justify-center" />
        </div>
      </section>
    </main>
  );
}
