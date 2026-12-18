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
import { useSports } from "../lib/sports";
import { supabase } from "../lib/supabase";
import { matchTowns } from "../lib/clubApplications";
import {
  DECLARATION_TEXT, MISSING_TEXT, STATUS_TEXT, emptyFields, missing, newRequestId, offeringProblem, readMyApplication, saveApplication,
  saveProfile, submitApplication, usd, withdrawApplication, type CoachApplication, type CoachFields, type Offering,
} from "../lib/coach/api";
import { color, space } from "../lib/theme";

/**
 * Independent coach registration (Paul, 17–18 Dec): no club is needed to register or to work. One screen, in the order a
 * coach thinks of it; a draft is kept on the server; MatchSlot approves before the coach is listed. Changes requested:
 * the same screen, prefilled, with MatchSlot's reason at the top. Existing club-listed coaches start here too, prefilled
 * by the server from their current profile (they stay visible at their clubs meanwhile).
 */
const LEVELS = [{ code: "beginner", label: "Beginner" }, { code: "intermediate", label: "Intermediate" }, { code: "advanced", label: "Advanced" }];
export const appKey = (uid: string) => ["coach-application", uid] as const;

export default function RegisterCoach() {
  const session = useSession();
  const uid = session.status === "signed-in" ? session.session.user.id : null;
  const app = useQuery({ queryKey: appKey(uid ?? ""), enabled: !!uid, queryFn: async () => { const r = await readMyApplication(); if (!r.ok) throw new Error(r.text); return r.value; } });
  if (session.status === "loading") return <Loading label="Loading" />;
  if (!uid) return <><Stack.Screen options={{ title: "Become a coach" }} /><SignInPrompt title="Sign in to register as a coach" body="One account can be a player, a coach and a club owner." /></>;
  if (app.isPending) return <Loading label="Loading your application" />;
  if (app.isError) return <View style={{ padding: space.lg, gap: space.md }}><Text>Couldn&apos;t load your application. Check the connection.</Text><Button variant="secondary" label="Try again" onPress={() => void app.refetch()} /></View>;
  return <Editor key={app.data?.id ?? "new"} uid={uid} start={app.data ?? null} />;
}

function Editor({ uid, start }: { uid: string; start: CoachApplication | null }) {
  const qc = useQueryClient();
  const sports = useSports();
  const [a, setA] = useState(start);
  const [f, setF] = useState<CoachFields>(start?.fields ?? emptyFields());
  const [request] = useState(newRequestId);
  const [busy, setBusy] = useState<"save" | "send" | "withdraw" | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [townQ, setTownQ] = useState("");
  const [offer, setOffer] = useState<{ kind: "individual" | "group"; sport: string; minutes: string; price: string; capacity: string }>({ kind: "individual", sport: "", minutes: "60", price: "", capacity: "4" });
  const [qual, setQual] = useState({ title: "", issuer: "", year: "" });
  const towns = useQuery({
    queryKey: ["towns-all"], staleTime: 24 * 3_600_000,
    queryFn: async () => { const { data, error } = await supabase.from("towns").select("id, name_en, name_ar").order("name_en"); if (error) throw error; return (data ?? []) as { id: string; name_en: string; name_ar: string | null }[]; },
  });
  const townName = useMemo(() => towns.data?.find((t) => t.id === f.town_id)?.name_en ?? null, [towns.data, f.town_id]);
  const approved = a?.status === "approved";
  const editable = !a || approved || a.status === "draft" || a.status === "changes_requested" || a.status === "withdrawn" || a.status === "rejected";
  // any edit of a not-yet-approved application unticks the declaration: changed details are declared again
  const set = <K extends keyof CoachFields>(k: K, v: CoachFields[K]) => { setMsg(null); setF((x) => ({ ...x, [k]: v, ...(k !== "declaration" && !approved ? { declaration: false } : {}) })); };
  const toggle = (k: "sports" | "levels", code: string) => set(k, f[k].includes(code) ? f[k].filter((x) => x !== code) : [...f[k], code]);
  const gaps = missing(f);

  const save = async (): Promise<{ id: string; revision: number } | null> => {
    const r = await saveApplication({ id: a?.id ?? null, revision: a?.revision ?? null, request }, f);
    if (!r.ok) { setMsg({ ok: false, text: r.text }); return null; }
    setA((x) => ({ ...(x ?? { status: "draft", reason: null, updated_at: new Date().toISOString(), fields: f }), id: r.value.id, revision: r.value.revision, fields: f } as CoachApplication));
    return r.value;
  };
  const onSave = async () => { setBusy("save"); try { if (await save()) { setMsg({ ok: true, text: "Saved. You can finish later." }); await qc.invalidateQueries({ queryKey: appKey(uid) }); } } finally { setBusy(null); } };
  const onSend = async () => {
    if (gaps.length) { setMsg({ ok: false, text: `Still needed: ${gaps.map((g) => MISSING_TEXT[g]).join("; ")}.` }); return; }
    setBusy("send");
    try {
      const saved = await save(); if (!saved) return;
      const r = await submitApplication(saved);
      if (!r.ok) { setMsg({ ok: false, text: r.text }); return; }
      await qc.invalidateQueries({ queryKey: appKey(uid) });
      setA((x) => (x ? { ...x, status: "submitted", revision: saved.revision } : x));
      setMsg({ ok: true, text: "Sent. MatchSlot will review it; you'll get a notice." });
    } finally { setBusy(null); }
  };
  const onSaveProfile = async () => {
    setBusy("save");
    try {
      const r = await saveProfile(f);
      if (!r.ok) { setMsg({ ok: false, text: r.text }); return; }
      setMsg({ ok: true, text: r.value === "review" ? "Saved. MatchSlot will review the changed qualifications or sports; your listing stays as it was meanwhile." : "Saved. Players see the change now." });
      await qc.invalidateQueries({ queryKey: appKey(uid) });
    } finally { setBusy(null); }
  };
  const onWithdraw = async () => {
    if (!a) return; setBusy("withdraw");
    try { const r = await withdrawApplication(a.id); setMsg(r.ok ? { ok: true, text: "Withdrawn." } : { ok: false, text: r.text }); if (r.ok) { setA({ ...a, status: "withdrawn" }); await qc.invalidateQueries({ queryKey: appKey(uid) }); } } finally { setBusy(null); }
  };
  const addOffer = () => {
    const o: Offering = { kind: offer.kind, sport: offer.sport, minutes: Number(offer.minutes), price_cents: Math.round(Number(offer.price) * 100), capacity: offer.kind === "group" ? Number(offer.capacity) : null };
    const p = Number.isNaN(o.price_cents) || offer.price.trim() === "" ? "Enter a price, for example 30." : offeringProblem(o);
    if (p) { setMsg({ ok: false, text: p }); return; }
    set("offerings", [...f.offerings, o]); setOffer({ ...offer, price: "" });
  };
  const addQual = () => {
    if (!qual.title.trim()) { setMsg({ ok: false, text: "Write the qualification's name." }); return; }
    const y = qual.year.trim() ? Number(qual.year) : null;
    if (y !== null && (!Number.isInteger(y) || y < 1950 || y > new Date().getFullYear())) { setMsg({ ok: false, text: "Check the year." }); return; }
    set("qualifications", [...f.qualifications, { title: qual.title.trim(), issuer: qual.issuer.trim(), year: y }]); setQual({ title: "", issuer: "", year: "" });
  };
  const sportName = (code: string) => sports.find((x) => x.code === code)?.name ?? code;

  return (
    <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: space.xxxl }} keyboardShouldPersistTaps="handled" testID="register-coach">
      <Stack.Screen options={{ title: a ? "Your coach application" : "Become a coach" }} />
      {a ? (
        <Card>
          <Text variant="label" testID="coach-app-status">{STATUS_TEXT[a.status].label}</Text>
          <Text variant="secondary">{STATUS_TEXT[a.status].body}</Text>
          {a.reason && (a.status === "changes_requested" || a.status === "rejected") ? <Text testID="coach-app-reason">MatchSlot: {a.reason}</Text> : null}
          {a.status === "approved" ? <Button label="Open my coach workspace" onPress={() => router.replace("/coach-ws/today")} testID="coach-open-ws" /> : null}
        </Card>
      ) : <Text variant="secondary">Register as an independent coach. You don&apos;t need a club: players find you directly, and you can still link clubs later.</Text>}

      <SectionTitle>About you</SectionTitle>
      <Group>
        <Field label="Name players will see" value={f.display_name} onChangeText={(t) => set("display_name", t)} maxLength={80} editable={editable} testID="coach-name" />
        <Field label="About your coaching (optional)" value={f.bio} onChangeText={(t) => set("bio", t)} maxLength={600} multiline editable={editable} testID="coach-bio" />
      </Group>

      <SectionTitle>Sports and levels</SectionTitle>
      <Group>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
          {sports.map((x) => <Chip key={x.code} label={x.name} selected={f.sports.includes(x.code)} onPress={() => { if (editable) toggle("sports", x.code); }} testID={`coach-sport-${x.code}`} />)}
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
          {LEVELS.map((x) => <Chip key={x.code} label={x.label} selected={f.levels.includes(x.code)} onPress={() => { if (editable) toggle("levels", x.code); }} testID={`coach-level-${x.code}`} />)}
        </View>
      </Group>

      <SectionTitle>Where you work</SectionTitle>
      <Group>
        {f.town_id ? <Text testID="coach-town">Town: {townName ?? "…"}</Text> : null}
        {editable ? <>
          <Field label="Search your town (English or Arabic)" value={townQ} onChangeText={setTownQ} autoCorrect={false} testID="coach-town-search" />
          {townQ.trim().length >= 2 ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
              {matchTowns(towns.data ?? [], townQ).slice(0, 12).map((t) => <Chip key={t.id} label={t.name_ar ? `${t.name_en} · ${t.name_ar}` : t.name_en} selected={f.town_id === t.id} onPress={() => { set("town_id", t.id); setTownQ(""); }} testID={`coach-town-${t.id}`} />)}
            </View>
          ) : null}
        </> : null}
        <Field label="Areas and places you coach (optional)" hint="For example: Tripoli and Koura, at clubs or public courts" value={f.areas} onChangeText={(t) => set("areas", t)} maxLength={200} editable={editable} testID="coach-areas" />
      </Group>

      <SectionTitle>Lessons and prices</SectionTitle>
      <Group>
        {f.offerings.map((o, i) => (
          <View key={i} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }} testID={`coach-offer-${i}`}>
            <Text style={{ flex: 1 }}>{o.kind === "group" ? `Group (up to ${o.capacity})` : "Individual"} · {sportName(o.sport)} · {o.minutes} min · {usd(o.price_cents)}{o.kind === "group" ? " per person" : ""}</Text>
            {editable ? <Chip label="Remove" onPress={() => set("offerings", f.offerings.filter((_, j) => j !== i))} /> : null}
          </View>
        ))}
        {editable ? <>
          <View style={{ flexDirection: "row", gap: space.sm }}>
            <Chip role="radio" label="Individual" selected={offer.kind === "individual"} onPress={() => setOffer({ ...offer, kind: "individual" })} testID="offer-individual" />
            <Chip role="radio" label="Group" selected={offer.kind === "group"} onPress={() => setOffer({ ...offer, kind: "group" })} testID="offer-group" />
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
            {(f.sports.length ? f.sports : sports.map((x) => x.code)).map((c) => <Chip key={c} role="radio" label={sportName(c)} selected={offer.sport === c} onPress={() => setOffer({ ...offer, sport: c })} testID={`offer-sport-${c}`} />)}
          </View>
          <Field label="Length (minutes)" value={offer.minutes} onChangeText={(t) => setOffer({ ...offer, minutes: t })} keyboardType="number-pad" maxLength={3} testID="offer-minutes" />
          <Field label={offer.kind === "group" ? "Price per person (US$)" : "Price (US$)"} value={offer.price} onChangeText={(t) => setOffer({ ...offer, price: t })} keyboardType="decimal-pad" maxLength={7} testID="offer-price" />
          {offer.kind === "group" ? <Field label="Largest group" value={offer.capacity} onChangeText={(t) => setOffer({ ...offer, capacity: t })} keyboardType="number-pad" maxLength={2} testID="offer-capacity" /> : null}
          <Button variant="secondary" label="Add this lesson type" onPress={addOffer} testID="offer-add" />
        </> : null}
        <Text variant="caption">Players pay you directly, as agreed with you. MatchSlot charges nothing and takes no payments.</Text>
      </Group>

      <SectionTitle>Qualifications (optional)</SectionTitle>
      <Group>
        {f.qualifications.map((q, i) => (
          <View key={i} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }} testID={`coach-qual-${i}`}>
            <Text style={{ flex: 1 }}>{q.title}{q.issuer ? ` · ${q.issuer}` : ""}{q.year ? ` · ${q.year}` : ""}</Text>
            {editable ? <Chip label="Remove" onPress={() => set("qualifications", f.qualifications.filter((_, j) => j !== i))} /> : null}
          </View>
        ))}
        {editable ? <>
          <Field label="Qualification" value={qual.title} onChangeText={(t) => setQual({ ...qual, title: t })} maxLength={120} testID="qual-title" />
          <Field label="Issued by (optional)" value={qual.issuer} onChangeText={(t) => setQual({ ...qual, issuer: t })} maxLength={120} testID="qual-issuer" />
          <Field label="Year (optional)" value={qual.year} onChangeText={(t) => setQual({ ...qual, year: t })} keyboardType="number-pad" maxLength={4} testID="qual-year" />
          <Button variant="secondary" label="Add qualification" onPress={addQual} testID="qual-add" />
        </> : null}
      </Group>

      <SectionTitle>How players contact you</SectionTitle>
      <Group>
        <Field label="Phone" value={f.phone} onChangeText={(t) => set("phone", t)} keyboardType="phone-pad" maxLength={20} editable={editable} testID="coach-phone" />
        <View style={{ flexDirection: "row", gap: space.sm }}>
          <Chip role="radio" label="WhatsApp" selected={f.contact_via === "whatsapp"} onPress={() => { if (editable) set("contact_via", "whatsapp"); }} testID="contact-whatsapp" />
          <Chip role="radio" label="Phone call" selected={f.contact_via === "phone"} onPress={() => { if (editable) set("contact_via", "phone"); }} testID="contact-phone" />
        </View>
      </Group>

      {editable && !approved ? <>
        <SectionTitle>Declaration</SectionTitle>
        <Group>
          <Chip label={f.declaration ? "✓ I confirm" : "I confirm"} selected={f.declaration} onPress={() => setF((x) => ({ ...x, declaration: !x.declaration }))} testID="coach-declaration" />
          <Text variant="caption">{DECLARATION_TEXT}</Text>
        </Group>
        {gaps.length && a?.status !== "submitted" ? <Text variant="caption" testID="coach-missing">Still needed to send: {gaps.map((g) => MISSING_TEXT[g]).join("; ")}.</Text> : null}
      </> : null}

      {msg ? <Text accessibilityRole={msg.ok ? undefined : "alert"} style={{ color: msg.ok ? color.cedarDeep : color.danger }} testID="coach-msg">{msg.text}</Text> : null}
      {approved ? <Button label="Save my profile" busy={busy === "save"} onPress={() => void onSaveProfile()} testID="coach-save-profile" /> : null}
      {editable && !approved ? <>
        <Button label={a?.status === "changes_requested" ? "Send again" : "Send to MatchSlot"} busy={busy === "send"} disabled={busy !== null && busy !== "send"} onPress={() => void onSend()} testID="coach-send" />
        <Button variant="secondary" label="Save and finish later" busy={busy === "save"} disabled={busy !== null && busy !== "save"} onPress={() => void onSave()} testID="coach-save" />
      </> : null}
      {a && a.status === "submitted" ? <Button variant="secondary" label="Withdraw my application" busy={busy === "withdraw"} onPress={() => void onWithdraw()} testID="coach-withdraw" /> : null}
    </ScrollView>
  );
}
