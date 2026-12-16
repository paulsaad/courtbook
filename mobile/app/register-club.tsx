import { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Text, AlertText } from "../components/Text";
import { Button } from "../components/Button";
import { Chip } from "../components/Chip";
import { Icon } from "../components/Icon";
import { KeyboardAware } from "../components/KeyboardAware";
import { SignInPrompt } from "../components/SignInPrompt";
import { Empty, ErrorState, Loading } from "../components/StateView";
import { MapPointPicker, type Point } from "../components/MapPointPicker";
import { useSession } from "../lib/session";
import { useAccountKey } from "../lib/accountKey";
import { useSports } from "../lib/sports";
import { useAreaList } from "../lib/clubDirectory";
import { supabase } from "../lib/supabase";
import { ApplicationError, newRequestId, useApplicationMutations, useMyApplications, type ApplicantRole, type ApplicationFields, type ClubApplication } from "../lib/clubApplications";
import { color, font, MAX_FONT_SCALE, radius, space, TOUCH } from "../lib/theme";

/**
 * Register a club (16 Dec): one calm form, saved as a draft on the server, then reviewed before sending
 * (club-applications/[id]). Nothing here grants club access. Opened from the first-launch "Club Owner" choice and from
 * Profile; `?id=` continues an application that is still editable.
 */
export default function RegisterClub() {
  const session = useSession();
  const key = useAccountKey();
  if (session.status === "loading") return <Loading label="Checking sign-in" />;
  if (session.status !== "signed-in") {
    return <SignInPrompt title="Register your club" body="Sign in or create a free account first. Your application is kept on your account, so you can finish it later on any device." />;
  }
  return <Form key={key} userId={session.session.user.id} />;
}

function Form({ userId }: { userId: string }) {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const apps = useMyApplications(userId);
  if (apps.isPending) return <Loading label="Loading" />;
  if (apps.isError && !apps.data) return <ErrorState error={apps.error} onRetry={() => void apps.refetch()} />;
  if (apps.data?.kind === "unavailable") return <Empty title="Not available yet" body="Club registration isn't available on this server yet. Please try again later." />;
  const existing = id ? apps.data?.value.find((a) => a.id === id) ?? null : null;
  if (id && !existing) return <Empty title="Application not found" body="It may have been withdrawn on another device." action="Your applications" onAction={() => router.replace("/club-applications")} />;
  if (existing && !existing.editable) { router.replace(`/club-applications/${existing.id}`); return null; }
  return <Fields userId={userId} start={existing} />;
}

const ROLES: { code: ApplicantRole; label: string }[] = [
  { code: "owner", label: "I own the club" }, { code: "manager_authorized", label: "The owner authorised me" },
];

function Fields({ userId, start }: { userId: string; start: ClubApplication | null }) {
  const sports = useSports();
  const govs = useAreaList();
  const { save } = useApplicationMutations(userId);
  const [request] = useState(newRequestId);                   // one id per new application: a retried first save never makes two
  const [saved, setSaved] = useState<ClubApplication | null>(start);
  const [f, setF] = useState<ApplicationFields>(() => (start ? {
    club_name: start.club_name ?? "", sports: start.sports, town_id: start.town_id, address: start.address ?? "", lat: start.lat, lng: start.lng,
    contact_phone: start.contact_phone ?? "", contact_email: start.contact_email ?? "", applicant_role: start.applicant_role ?? undefined,
    verification_ref: start.verification_ref ?? "", declared: start.declared, courts_count: start.courts_count, note: start.note ?? "",
  } : { sports: [], declared: false }));
  const [gov, setGov] = useState<string | null>(null);
  const [district, setDistrict] = useState<string | null>(start?.town?.district_code ?? null);
  const [townName, setTownName] = useState<string | null>(start?.town?.name_en ?? null);
  const [picking, setPicking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const towns = useQuery({
    queryKey: ["towns", district ?? ""], enabled: !!district, staleTime: 24 * 3_600_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("towns").select("id, name_en").eq("district_code", district!).order("name_en");
      if (error) throw error;
      return (data ?? []) as { id: string; name_en: string }[];
    },
  });
  const set = <K extends keyof ApplicationFields>(k: K, v: ApplicationFields[K]) => setF((x) => ({ ...x, [k]: v }));
  const g = useMemo(() => govs.data?.find((x) => x.code === gov), [govs.data, gov]);

  const persist = async (): Promise<ClubApplication | null> => {
    setProblem(null);
    try {
      const out = await save.mutateAsync({ a: { id: saved?.id ?? null, version: saved?.version ?? null, request }, fields: f });
      setSaved(out);
      return out;
    } catch (e) {
      setProblem(e instanceof ApplicationError ? e.message : "Couldn't save. Check your connection and try again.");
      return null;
    }
  };

  return (
    <KeyboardAware>
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" testID="register-club">
        <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={s.lead}>Tell us about your club. MatchSlot reviews every application and may call you to confirm it.</Text>

        <Section title="Club">
          <Label text="Club name" />
          <Input value={f.club_name ?? ""} onChangeText={(t) => set("club_name", t)} label="Club name" maxLength={80} testID="reg-name" />
          <Label text="Sports" />
          <View style={s.chips}>
            {sports.map((sp) => (
              <Chip key={sp.code} label={sp.name} selected={!!f.sports?.includes(sp.code)} testID={`reg-sport-${sp.code}`}
                onPress={() => set("sports", f.sports?.includes(sp.code) ? f.sports.filter((c) => c !== sp.code) : [...(f.sports ?? []), sp.code])} />
            ))}
          </View>
          <Label text="Number of courts (optional)" />
          <Input value={f.courts_count ? String(f.courts_count) : ""} keyboardType="number-pad" label="Number of courts, optional" maxLength={2}
            onChangeText={(t) => set("courts_count", /^\d+$/.test(t) ? Number(t) : null)} testID="reg-courts" />
        </Section>

        <Section title="Location">
          <Label text="Town" />
          {townName && !gov ? (
            <Row text={townName} hint="Change" onPress={() => { setGov(null); setDistrict(null); setTownName(null); set("town_id", null); }} testID="reg-town-current" />
          ) : !gov ? (
            govs.isError ? <Text style={{ color: color.danger }}>Couldn't load the areas. Check your connection.</Text>
              : <View style={s.chips}>{(govs.data ?? []).map((x) => <Chip key={x.code} label={x.name_en} onPress={() => setGov(x.code)} testID={`reg-gov-${x.code}`} />)}</View>
          ) : !district ? (
            <View style={s.chips}>{(g?.districts ?? []).map((d) => <Chip key={d.code} label={d.name_en} onPress={() => setDistrict(d.code)} testID={`reg-district-${d.code}`} />)}</View>
          ) : (
            towns.isPending ? <Loading label="Loading towns" /> : towns.isError ? <Text style={{ color: color.danger }}>Couldn't load the towns.</Text>
              : <View style={s.chips}>{(towns.data ?? []).map((t) => (
                  <Chip key={t.id} label={t.name_en} selected={f.town_id === t.id} testID={`reg-town-${t.id}`}
                    onPress={() => { set("town_id", t.id); setTownName(t.name_en); setGov(null); }} />))}</View>
          )}
          <Label text="Address" />
          <Input value={f.address ?? ""} onChangeText={(t) => set("address", t)} label="Address" maxLength={200} multiline testID="reg-address" />
          <Label text="Map point (optional)" />
          {picking ? (
            <MapPointPicker value={f.lat != null && f.lng != null ? { lat: f.lat, lng: f.lng } : null}
              onPick={(p: Point) => { set("lat", p.lat); set("lng", p.lng); setPicking(false); }} onClose={() => setPicking(false)} />
          ) : (
            <Row text={f.lat != null ? `${f.lat.toFixed(5)}, ${f.lng!.toFixed(5)}` : "Not set"} hint={f.lat != null ? "Change" : "Set on the map"}
              onPress={() => setPicking(true)} testID="reg-point" />
          )}
        </Section>

        <Section title="Contact">
          <Label text="Club phone" />
          <Input value={f.contact_phone ?? ""} onChangeText={(t) => set("contact_phone", t)} label="Club phone" keyboardType="phone-pad" autoComplete="tel" maxLength={25} testID="reg-phone" />
          <Label text="E-mail (optional)" />
          <Input value={f.contact_email ?? ""} onChangeText={(t) => set("contact_email", t)} label="E-mail, optional" keyboardType="email-address" autoCapitalize="none" autoComplete="email" maxLength={120} testID="reg-email" />
        </Section>

        <Section title="Ownership">
          <View style={s.chips}>
            {ROLES.map((r) => <Chip key={r.code} role="radio" label={r.label} selected={f.applicant_role === r.code} onPress={() => set("applicant_role", r.code)} testID={`reg-role-${r.code}`} />)}
          </View>
          <Label text="Commercial registration or municipal licence number" />
          <Input value={f.verification_ref ?? ""} onChangeText={(t) => set("verification_ref", t)} label="Commercial registration or municipal licence number" maxLength={60} autoCapitalize="characters" testID="reg-ref" />
          <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: !!f.declared }} onPress={() => set("declared", !f.declared)} style={s.check} testID="reg-declare">
            <View style={[s.box, f.declared && s.boxOn]}>{f.declared ? <Icon name="check" size={18} color={color.onDark} /> : null}</View>
            <Text style={{ flex: 1 }}>I own this club or the owner has authorised me to register it, and these details are true.</Text>
          </Pressable>
          <Label text="Anything else (optional)" />
          <Input value={f.note ?? ""} onChangeText={(t) => set("note", t)} label="Anything else, optional" maxLength={500} multiline testID="reg-note" />
        </Section>

        {problem ? <AlertText maxFontSizeMultiplier={MAX_FONT_SCALE} style={{ color: color.danger }} accessibilityRole="alert">{problem}</AlertText> : null}
        <View style={s.actions}>
          <Button label="Review application" busy={save.isPending} onPress={async () => { const a = await persist(); if (a) router.replace(`/club-applications/${a.id}`); }} testID="reg-review" />
          <Button label="Save draft" variant="secondary" disabled={save.isPending} onPress={() => void persist()} testID="reg-save" />
        </View>
        {saved ? <Text variant="caption" testID="reg-saved">Draft saved. You can finish it later from Profile.</Text> : null}
      </ScrollView>
    </KeyboardAware>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <View style={s.section}><Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={s.h} accessibilityRole="header">{title}</Text>{children}</View>;
}
function Label({ text }: { text: string }) { return <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={s.label}>{text}</Text>; }
function Input(p: React.ComponentProps<typeof TextInput> & { label: string }) {
  const { label, style, ...rest } = p;
  return <TextInput accessibilityLabel={label} placeholderTextColor={color.booked} style={[s.input, rest.multiline && { minHeight: 80, textAlignVertical: "top", paddingTop: 12 }, style]} {...rest} />;
}
function Row({ text, hint, onPress, testID }: { text: string; hint: string; onPress: () => void; testID: string }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${text}. ${hint}`} onPress={onPress} style={s.row} testID={testID}>
      <Text style={{ flex: 1 }}>{text}</Text><Text style={{ color: color.cedar, fontFamily: font.semibold }}>{hint}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  content: { padding: space.xl, gap: space.lg, paddingBottom: space.xxxl * 2 },
  lead: { fontFamily: font.regular, fontSize: 15, lineHeight: 21, color: color.muted },
  section: { gap: space.sm, padding: space.lg, borderRadius: radius.card, backgroundColor: color.card },
  h: { fontFamily: font.semibold, fontSize: 18, color: color.ink, marginBottom: space.xs },
  label: { fontFamily: font.semibold, fontSize: 14, color: color.ink, marginTop: space.sm },
  input: { borderWidth: 1, borderColor: color.line2, backgroundColor: color.card, borderRadius: radius.md, paddingHorizontal: 16, minHeight: TOUCH + 4, fontFamily: font.regular, fontSize: 16, color: color.ink },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: TOUCH, paddingHorizontal: space.md, borderRadius: radius.md, borderWidth: 1, borderColor: color.line2 },
  check: { flexDirection: "row", gap: space.md, alignItems: "flex-start", minHeight: TOUCH, paddingVertical: space.sm, marginTop: space.sm },
  actions: { gap: space.md },
  box: { width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: color.cedar, alignItems: "center", justifyContent: "center", marginTop: 1 },
  boxOn: { backgroundColor: color.cedar },
});
