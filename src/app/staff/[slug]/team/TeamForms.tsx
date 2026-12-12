"use client";
import { useActionState, useState } from "react";
import { changeMember, decide, invite, type TeamState } from "./actions";

const Said = ({ s }: { s: TeamState }) => (
  <>{s?.ok && <p role="status" className="w-full text-sm text-turf">{s.ok}</p>}{s?.error && <p role="alert" className="w-full text-sm text-danger">{s.error}</p>}</>
);

export function InviteForm({ slug, club, roles }: { slug: string; club: string; roles: { value: string; label: string }[] }) {
  const [s, act, pending] = useActionState<TeamState, FormData>(invite, null);
  const [copied, setCopied] = useState(false);
  return (
    <form action={act} className="space-y-3" aria-label="Invite someone">
      <input type="hidden" name="slug" value={slug} /><input type="hidden" name="club" value={club} />
      <div className="flex flex-wrap gap-2">
        <label className="flex min-w-[12rem] flex-1 flex-col text-sm">Who is it for
          <input name="note" maxLength={80} placeholder="e.g. evening reception (who it is for; no customer details)" className="mt-1 h-11 rounded-lg border border-grid px-3" />
        </label>
        <label className="flex flex-col text-sm">Responsibility
          <select name="role" className="mt-1 h-11 rounded-lg border border-grid bg-white px-3">{roles.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}</select>
        </label>
      </div>
      <button disabled={pending} className="h-11 rounded-lg bg-turf px-4 text-sm font-semibold text-white disabled:opacity-60">{pending ? "Making the link…" : "Make an invitation link"}</button>
      <Said s={s} />
      {s?.link && (
        <div className="rounded-lg border border-turf bg-turf/5 p-3 text-sm">
          <p className="font-semibold">Shown once</p>
          <p className="mt-1 break-all font-mono text-xs" data-testid="invite-link">{s.link}</p>
          <button type="button" onClick={() => { void navigator.clipboard?.writeText(s.link!).then(() => setCopied(true)); }} className="mt-2 h-9 rounded-lg border border-turf px-3 text-sm font-semibold text-turf">{copied ? "Copied" : "Copy the link"}</button>
        </div>
      )}
    </form>
  );
}

export function InviteDecision({ slug, id, actions }: { slug: string; id: string; actions: ("confirm" | "refuse" | "revoke")[] }) {
  const [s, act, pending] = useActionState<TeamState, FormData>(decide, null);
  const label = { confirm: "Confirm it is them", refuse: "Not them", revoke: "Revoke" };
  return (
    <form action={act} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="slug" value={slug} /><input type="hidden" name="id" value={id} />
      {actions.map((a) => (
        <button key={a} name="what" value={a} disabled={pending}
          className={`h-9 rounded-lg px-3 text-sm font-semibold ${a === "confirm" ? "bg-turf text-white" : "border border-grid bg-white"}`}>{label[a]}</button>
      ))}
      <Said s={s} />
    </form>
  );
}

export function MemberControls({ slug, club, who, name, roleNow, canRole, canRemove }: { slug: string; club: string; who: string; name: string; roleNow: string; canRole: boolean; canRemove: boolean }) {
  const [s, act, pending] = useActionState<TeamState, FormData>(changeMember, null);
  const [armed, setArmed] = useState(false);   // removing is two steps: their access ends at once
  if (!canRole && !canRemove) return null;
  return (
    <form action={act} className="flex flex-wrap items-center gap-2" aria-label={`Change ${name}`}>
      <input type="hidden" name="slug" value={slug} /><input type="hidden" name="club" value={club} /><input type="hidden" name="who" value={who} />
      {canRole && (roleNow === "receptionist"
        ? <button name="what" value="manager" disabled={pending} className="h-9 rounded-lg border border-grid bg-white px-3 text-sm">Make manager</button>
        : <button name="what" value="receptionist" disabled={pending} className="h-9 rounded-lg border border-grid bg-white px-3 text-sm">Make reception</button>)}
      {canRemove && (armed
        ? <><button name="what" value="remove" disabled={pending} className="h-9 rounded-lg bg-danger px-3 text-sm font-semibold text-white">Remove {name} now</button>
            <button type="button" onClick={() => setArmed(false)} className="h-9 rounded-lg border border-grid bg-white px-3 text-sm">Keep</button></>
        : <button type="button" onClick={() => setArmed(true)} className="h-9 rounded-lg border border-danger/40 bg-white px-3 text-sm text-danger">Remove…</button>)}
      <Said s={s} />
    </form>
  );
}
