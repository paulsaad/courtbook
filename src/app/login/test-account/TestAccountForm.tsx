"use client";
import { useActionState } from "react";
import { testAccountSignIn, type TestLoginState } from "./actions";

export function TestAccountForm({ next }: { next: string }) {
  const [s, act, pending] = useActionState<TestLoginState, FormData>(testAccountSignIn, null);
  return (
    <form action={act} className="flex flex-col gap-3" aria-label="Sign in a staging test account">
      {s?.error && <p role="alert" className="rounded-xl bg-[#fdf2f2] px-3.5 py-2.5 text-sm text-danger">{s.error}</p>}
      <input type="hidden" name="next" value={next} />
      <label className="flex flex-col gap-1 text-sm font-semibold">Test account e-mail
        <input name="email" type="email" required autoComplete="username" placeholder="device.staff@courtbook.test" className="h-12 rounded-xl border border-grid px-3 text-base font-normal" />
      </label>
      <label className="flex flex-col gap-1 text-sm font-semibold">Password
        <input name="password" type="password" required minLength={8} autoComplete="current-password" className="h-12 rounded-xl border border-grid px-3 text-base font-normal" />
      </label>
      <button disabled={pending} className="h-12 rounded-xl bg-turf px-5 text-base font-semibold text-white disabled:opacity-50">{pending ? "Signing in…" : "Sign in"}</button>
    </form>
  );
}
