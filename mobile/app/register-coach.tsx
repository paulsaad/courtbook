import { trList } from "../lib/i18n";
import { KeyboardAware } from "../components/KeyboardAware";
import { useMemo, useState } from "react";
import { ScrollView, View } from "react-native";
import { router, Stack } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Text } from "../components/Text";
import { Button } from "../components/Button";
import { Chip } from "../components/Chip";
import { Field, Group } from "../components/desk/form";
import { Card, SectionTitle } from "../components/desk/ui";
import { Loading } from "../components/StateView";
import { SignInPrompt } from "../components/SignInPrompt";
import { useSession } from "../lib/session";
import { useLessonSports } from "../lib/sports";
import { supabase } from "../lib/supabase";
import { matchTowns } from "../lib/clubApplications";
import {
  DECLARATION_TEXT, MISSING_TEXT, STATUS_TEXT, emptyFields, missing, offeringProblem, readMyApplicationAndCoach, readOfferings, readQualifications, removeOffering,
  removeQualification, saveCoachProfile, saveOffering, saveQualification, submitApplication, usd, withdrawApplication,
  type CoachApplication, type CoachFields, type CoachRow, type Offering,
} from "../lib/coach/contract";
import { color, space } from "../lib/theme";
import { displaySportName as sportName } from "../lib/sportNames";

/**
 * Become a coach (WS8, Main's s12 contract 0159): one screen. Before approval it is the application MatchSlot reviews
 * (sports, levels, town, a few words, WhatsApp, a starting price, the declaration); the server checks every field again.
 * After approval the same screen is the coach's profile: those details, plus lesson types and qualifications, each saved
 * on its own. An existing club coach applies with their profile prefilled; they stay visible at their clubs meanwhile.
 */
const LEVELS = [{ code: "beginner", label: "Beginner" }, { code: "intermediate", label: "Intermediate" }, { code: "advanced", label: "Advanced" }];
export const appKey = (uid: string) => ["coach-application", uid] as const;

export default function RegisterCoach() {
  const session = useSession();
  const uid = session.status === "signed-in" ? session.session.user.id : null;
  const q = useQuery({ queryKey: appKey(uid ?? ""), enabled: !!uid, queryFn: async () => { const r = await readMyApplicationAndCoach(); if (!r.ok) throw new Error(r.text); return r.value; } });
  if (session.status === "loading") return <Loading label="Loading" />;
  if (!uid) return <><Stack.Screen options={{ title: "Become a coach" }} /><SignInPrompt title="Sign in to register as a coach" body="One account can be a player, a coach and a club owner." /></>;
  if (q.isPending) return <Loading label="Loading your application" />;
  if (q.isError) return <View style={{ padding: space.lg, gap: space.md }}><Text>Couldn&apos;t load your application. Check the connection.</Text><Button variant="secondary" label="Try again" onPress={() => void q.refetch()} /></View>;
  if (q.data.coach?.blocked) return (
    <View style={{ padding: space.lg, gap: space.md }} testID="coach-blocked">
      <Stack.Screen options={{ title: "Coach profile" }} />
      <Text variant="title">Your coach profile is blocked</Text>
      <Text variant="secondary">You can't apply or change it while it is blocked. Contact MatchSlot if you think this is a mistake.</Text>
      <Button variant="secondary" label="Help and contact" onPress={() => router.push("/help")} />
    </View>
  );
  return <Editor key={`${q.data.application?.id ?? "new"}:${q.data.application?.revision ?? 0}:${q.data.coach?.independent ?? false}`} uid={uid} start={q.data.application} coach={q.data.coach} />;
}

function Editor({ uid, start, coach }: { uid: string; start: CoachApplication | null; coach: CoachRow | null }) {
  const qc = useQueryClient();
  const sports = useLessonSports();   // A12: only activities coaches can offer
  const approved = !!coach?.independent && !coach.blocked;
  const [a, setA] = useState(start);
  // an application starts from the last one that can be resent, or from the coach's current profile (existing coaches)
  const [f, setF] = useState<CoachFields>(approved || !start || start.status !== "changes_requested"
    ? (coach ? { sports: coach.sports, levels: coach.levels, town_id: coach.town_id, bio: coach.bio, whatsapp: coach.whatsapp, price_cents: coach.price_cents, declaration: false } : start?.fields ? { ...start.fields, declaration: false } : emptyFields())
    : { ...start.fields, declaration: false });
  const [busy, setBusy] = useState<"save" | "send" | "withdraw" | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [townQ, setTownQ] = useState("");
  const towns = useQuery({
    queryKey: ["towns-all"], staleTime: 24 * 3_600_000,
    queryFn: async () => { const { data, error } = await supabase.from("towns").select("id, name_en, name_ar").order("name_en"); if (error) throw error; return (data ?? []) as { id: string; name_en: string; name_ar: string | null }[]; },
  });
  const townName = useMemo(() => towns.data?.find((t) => t.id === f.town_id)?.name_en ?? null, [towns.data, f.town_id]);
  const open = a?.status === "submitted";
  const editable = approved || !open;
  const resend = a?.status === "changes_requested";
  const set = <K extends keyof CoachFields>(k: K, v: CoachFields[K]) => { setMsg(null); setF((x) => ({ ...x, [k]: v, ...(k !== "declaration" && !approved ? { declaration: false } : {}) })); };
  const toggle = (k: "sports" | "levels", code: string) => set(k, f[k].includes(code) ? f[k].filter((x) => x !== code) : [...f[k], code]);
  const gaps = missing(f);
  const done = async () => { await qc.invalidateQueries({ queryKey: appKey(uid) }); };

  const onSend = async () => {
    if (gaps.length) { setMsg({ ok: false, text: `Still needed: ${trList(gaps.map((g) => MISSING_TEXT[g]))}.` }); return; }
    setBusy("send");
    try {
      const r = await submitApplication(resend && a ? { id: a.id, revision: a.revision } : { id: null, revision: null }, f);
      if (!r.ok) { setMsg({ ok: false, text: r.text }); return; }
      setA({ id: r.value.id, revision: r.value.revision, status: r.value.status, reason: null, fields: f, updated_at: new Date().toISOString() });
      setMsg({ ok: true, text: "Sent. MatchSlot will review it; you'll get a notice." });
      await done();
    } finally { setBusy(null); }
  };
  const onSaveProfile = async () => {
    if (!coach) return;
    setBusy("save");
    try {
      const r = await saveCoachProfile(coach.id, f);
      setMsg(r.ok ? { ok: true, text: "Saved. Players see the change now." } : { ok: false, text: r.text });
      if (r.ok) await done();
    } finally { setBusy(null); }
  };
  const onWithdraw = async () => {
    if (!a) return; setBusy("withdraw");
    try {
      const r = await withdrawApplication({ id: a.id, revision: a.revision });
      setMsg(r.ok ? { ok: true, text: "Withdrawn." } : { ok: false, text: r.text });
      if (r.ok) { setA({ ...a, status: "withdrawn", revision: a.revision + 1 }); await done(); }
    } finally { setBusy(null); }
  };
  const status = approved ? STATUS_TEXT.approved : STATUS_TEXT[a?.status ?? "none"];

  return (
    <KeyboardAware>
    <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: space.xxxl }} keyboardShouldPersistTaps="handled" testID="register-coach">
      <Stack.Screen options={{ title: approved ? "My coach profile" : a ? "Your coach application" : "Become a coach" }} />
      {a || approved ? (
        <Card>
          <Text variant="label" testID="coach-app-status">{status.label}</Text>
          <Text variant="secondary">{status.body}</Text>
          {!approved && a?.reason && (a.status === "changes_requested" || a.status === "rejected") ? <Text testID="coach-app-reason">MatchSlot: {a.reason}</Text> : null}
          {approved ? <Button label="Open my coach workspace" onPress={() => router.replace("/coach-ws/today")} testID="coach-open-ws" /> : null}
        </Card>
      ) : <Text variant="secondary">Register as an independent coach. You don&apos;t need a club: players find you directly, and you can still be listed at clubs.</Text>}

      <SectionTitle>Sports and levels</SectionTitle>
      <Group>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
          {sports.map((x) => <Chip key={x.code} label={x.name} selected={f.sports.includes(x.code)} onPress={() => { if (editable) toggle("sports", x.code); }} testID={`coach-sport-${x.code}`} />)}
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
          {LEVELS.map((x) => <Chip key={x.code} label={x.label} selected={f.levels.includes(x.code)} onPress={() => { if (editable) toggle("levels", x.code); }} testID={`coach-level-${x.code}`} />)}
        </View>
      </Group>

      <SectionTitle>Where you coach</SectionTitle>
      <Group>
        {f.town_id ? <Text testID="coach-town">Town: {townName ?? "…"}</Text> : null}
        {editable && !approved ? <>
          <Field label="Search your town (English or Arabic)" value={townQ} onChangeText={setTownQ} autoCorrect={false} testID="coach-town-search" />
          {townQ.trim().length >= 2 ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
              {matchTowns(towns.data ?? [], townQ).slice(0, 12).map((t) => <Chip key={t.id} label={t.name_ar ? `${t.name_en} · ${t.name_ar}` : t.name_en} selected={f.town_id === t.id} onPress={() => { set("town_id", t.id); setTownQ(""); }} testID={`coach-town-${t.id}`} />)}
            </View>
          ) : null}
        </> : null}
      </Group>

      <SectionTitle>About you</SectionTitle>
      <Group>
        <Field label="About your coaching (optional)" value={f.bio} onChangeText={(t) => set("bio", t)} maxLength={1000} multiline editable={editable} testID="coach-bio" />
        <Field label="WhatsApp number" hint="With the country code, for example +961 70 123 456" value={f.whatsapp} onChangeText={(t) => set("whatsapp", t)} keyboardType="phone-pad" maxLength={20} editable={editable} testID="coach-whatsapp" />
        <Field label="Lessons from (USD, optional)" value={f.price_cents == null ? "" : String(f.price_cents / 100)} keyboardType="decimal-pad" maxLength={7} editable={editable} testID="coach-price"
          onChangeText={(t) => { const v = t.trim() === "" ? null : Math.round(Number(t.replace(",", ".")) * 100); set("price_cents", v != null && Number.isFinite(v) ? v : f.price_cents); }} />
      </Group>

      {approved && coach ? <CoachExtras coachId={coach.id} /> : null}

      {editable && !approved ? <>
        <SectionTitle>Declaration</SectionTitle>
        <Group>
          <Chip label={f.declaration ? "✓ I confirm" : "I confirm"} selected={f.declaration} onPress={() => setF((x) => ({ ...x, declaration: !x.declaration }))} testID="coach-declaration" />
          <Text variant="caption">{DECLARATION_TEXT}</Text>
        </Group>
        {gaps.length ? <Text variant="caption" testID="coach-missing">Still needed to send: {trList(gaps.map((g) => MISSING_TEXT[g]))}.</Text> : null}
      </> : null}

      {msg ? <Text accessibilityRole={msg.ok ? undefined : "alert"} style={{ color: msg.ok ? color.cedarDeep : color.danger }} testID="coach-msg">{msg.text}</Text> : null}
      {approved ? <Button label="Save my profile" busy={busy === "save"} onPress={() => void onSaveProfile()} testID="coach-save-profile" /> : null}
      {editable && !approved ? <Button label={resend ? "Send again" : "Send to MatchSlot"} busy={busy === "send"} disabled={busy !== null && busy !== "send"} onPress={() => void onSend()} testID="coach-send" /> : null}
      {!approved && a && (a.status === "submitted" || a.status === "changes_requested") ? <Button variant="secondary" label="Withdraw my application" busy={busy === "withdraw"} onPress={() => void onWithdraw()} testID="coach-withdraw" /> : null}
    </ScrollView>
    </KeyboardAware>
  );
}

/** An approved coach's lesson types and qualifications, each saved on its own (0159 save_coach_offering / _qualification). */
function CoachExtras({ coachId }: { coachId: string }) {
  const qc = useQueryClient();
  const sports = useLessonSports();   // A12: only activities coaches can offer
  const offers = useQuery({ queryKey: ["coach-offerings", coachId], queryFn: async () => { const r = await readOfferings(coachId); if (!r.ok) throw new Error(r.text); return r.value; } });
  const quals = useQuery({ queryKey: ["coach-quals", coachId], queryFn: async () => { const r = await readQualifications(coachId); if (!r.ok) throw new Error(r.text); return r.value; } });
  const [o, setO] = useState<{ kind: "individual" | "group"; sport: string; minutes: string; price: string; capacity: string }>({ kind: "individual", sport: "", minutes: "60", price: "", capacity: "4" });
  const [qual, setQual] = useState({ title: "", issuer: "", year: "" });
  const [msg, setMsg] = useState<string | null>(null);
  const refresh = async () => { await qc.invalidateQueries({ queryKey: ["coach-offerings", coachId] }); await qc.invalidateQueries({ queryKey: ["coach-quals", coachId] }); await qc.invalidateQueries({ queryKey: ["coach-offerings"] }); };
  const addOffer = async () => {
    const x: Offering = { id: null, kind: o.kind, sport: o.sport, minutes: Number(o.minutes), price_cents: Math.round(Number(o.price) * 100), capacity: o.kind === "group" ? Number(o.capacity) : null };
    const p = offeringProblem(x); if (p) { setMsg(p); return; }
    const r = await saveOffering(x); setMsg(r.ok ? null : r.text); if (r.ok) { setO({ ...o, price: "" }); await refresh(); }
  };
  const addQual = async () => {
    if (qual.title.trim().length < 2) { setMsg("Name the qualification."); return; }
    const y = qual.year.trim() ? Number(qual.year) : null;
    const r = await saveQualification({ id: null, title: qual.title, issuer: qual.issuer, year: y != null && Number.isInteger(y) ? y : null });
    setMsg(r.ok ? null : r.text); if (r.ok) { setQual({ title: "", issuer: "", year: "" }); await refresh(); }
  };
  return <>
    <SectionTitle>Lesson types</SectionTitle>
    <Group>
      {(offers.data ?? []).map((x) => (
        <View key={x.id} style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }} testID={`coach-offer-${x.id}`}>
          <Text>{x.kind === "group" ? `Group of up to ${x.capacity}` : "Individual"} · {sportName(x.sport)} · {`${x.minutes} min`} · {usd(x.price_cents)}</Text>
          <Button variant="secondary" label="Remove" onPress={async () => { const r = await removeOffering(x.id!); setMsg(r.ok ? null : r.text); await refresh(); }} />
        </View>
      ))}
      <View style={{ flexDirection: "row", gap: space.sm }}>
        <Chip role="radio" label="Individual" selected={o.kind === "individual"} onPress={() => setO({ ...o, kind: "individual" })} testID="offer-individual" />
        <Chip role="radio" label="Group" selected={o.kind === "group"} onPress={() => setO({ ...o, kind: "group" })} testID="offer-group" />
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
        {sports.map((x) => <Chip key={x.code} role="radio" label={x.name} selected={o.sport === x.code} onPress={() => setO({ ...o, sport: x.code })} testID={`offer-sport-${x.code}`} />)}
      </View>
      <Field label="Minutes" value={o.minutes} onChangeText={(t) => setO({ ...o, minutes: t })} keyboardType="number-pad" maxLength={3} testID="offer-minutes" />
      <Field label="Price (USD)" value={o.price} onChangeText={(t) => setO({ ...o, price: t })} keyboardType="decimal-pad" maxLength={7} testID="offer-price" />
      {o.kind === "group" ? <Field label="Group size" value={o.capacity} onChangeText={(t) => setO({ ...o, capacity: t })} keyboardType="number-pad" maxLength={2} testID="offer-capacity" /> : null}
      <Button variant="secondary" label="Add lesson type" onPress={() => void addOffer()} testID="offer-add" />
    </Group>
    <SectionTitle>Qualifications</SectionTitle>
    <Group>
      {(quals.data ?? []).map((x) => (
        <View key={x.id} style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }} testID={`coach-qual-${x.id}`}>
          <Text>{x.title}{x.issuer ? ` · ${x.issuer}` : ""}{x.year ? ` · ${x.year}` : ""}</Text>
          <Button variant="secondary" label="Remove" onPress={async () => { const r = await removeQualification(x.id!); setMsg(r.ok ? null : r.text); await refresh(); }} />
        </View>
      ))}
      <Field label="Qualification" value={qual.title} onChangeText={(t) => setQual({ ...qual, title: t })} maxLength={120} testID="qual-title" />
      <Field label="Issued by (optional)" value={qual.issuer} onChangeText={(t) => setQual({ ...qual, issuer: t })} maxLength={120} testID="qual-issuer" />
      <Field label="Year (optional)" value={qual.year} onChangeText={(t) => setQual({ ...qual, year: t })} keyboardType="number-pad" maxLength={4} testID="qual-year" />
      <Button variant="secondary" label="Add qualification" onPress={() => void addQual()} testID="qual-add" />
    </Group>
    {msg ? <Text accessibilityRole="alert" style={{ color: color.danger }} testID="coach-extras-msg">{msg}</Text> : null}
  </>;
}
