import { tr } from "../lib/i18n";
import { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { TextInput } from "../components/TextInput";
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
import { useCourtSports } from "../lib/sports";
import { useAreaList } from "../lib/clubDirectory";
import { supabase } from "../lib/supabase";
import { matchTowns, ApplicationError, DECLARATION_TEXT, fieldsFrom, METHOD_TEXT, newRequestId, RELATIONSHIP_TEXT, searchClubsToClaim, useApplicationMutations, useMyApplications, withEdit, type ApplicationFields, type ClubApplication, type Relationship, type VerificationMethod } from "../lib/clubApplications";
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
  const { id: param } = useLocalSearchParams<{ id?: string }>();
  const apps = useMyApplications(userId);
  // review (cross-device editing): a save refused as stale_revision reloads the server's version into the form, never
  // the stale one. `epoch` re-mounts the fields from the reloaded application; `current` follows a draft made here.
  const [current, setCurrent] = useState<string | null>(null);
  const [epoch, setEpoch] = useState(0);
  const [reloaded, setReloaded] = useState(false);
  const id = param ?? current ?? undefined;
  if (apps.isPending) return <Loading label="Loading" />;
  if (apps.isError && !apps.data) return <ErrorState error={apps.error} onRetry={() => void apps.refetch()} />;
  if (apps.data?.kind === "unavailable") return <Empty title="Not available yet" body="Club registration isn't available on this server yet. Please try again later." />;
  const existing = id ? apps.data?.value.find((a) => a.id === id) ?? null : null;
  if (id && !existing) return <Empty title="Application not found" body="It may have been withdrawn on another device." action="Your applications" onAction={() => router.replace("/club-applications")} />;
  if (existing && !existing.editable) { router.replace(`/club-applications/${existing.id}`); return null; }
  const onConflict = async (appId: string) => {
    setCurrent(appId);
    await apps.refetch();
    setReloaded(true);
    setEpoch((n) => n + 1);
  };
  return <Fields key={`${existing?.id ?? "new"}:${epoch}`} userId={userId} start={existing} reloaded={reloaded} onConflict={onConflict} onSaved={(a) => setCurrent(a.id)} />;
}

const RELATIONSHIPS: Relationship[] = ["owner", "co_owner", "authorized_manager"];
const METHODS: VerificationMethod[] = ["club_phone_callback", "official_page_code", "registration_number", "other"];

function Fields({ userId, start, reloaded, onConflict, onSaved }: {
  userId: string; start: ClubApplication | null; reloaded: boolean; onConflict: (id: string) => Promise<void>; onSaved: (a: { id: string }) => void;
}) {
  const sports = useCourtSports();   // A13: only activities played on courts
  const govs = useAreaList();
  const { save } = useApplicationMutations(userId);
  const [request] = useState(newRequestId);                   // one id per new application: a retried first save never makes two
  const [saved, setSaved] = useState<{ id: string; revision: number } | null>(start ? { id: start.id, revision: start.revision } : null);
  const [f, setF] = useState<ApplicationFields>(() => fieldsFrom(start));
  const [claimName, setClaimName] = useState<string | null>(start?.kind === "claim" ? start.club_name : null);
  const [claimQuery, setClaimQuery] = useState("");
  const [gov, setGov] = useState<string | null>(null);
  const [district, setDistrict] = useState<string | null>(null);
  const [townName, setTownName] = useState<string | null>(start?.town_name ?? null);
  // 0154 (Main, 17 Dec): a town missing from the list is written in the address ("Town and street"); MatchSlot adds it
  const [townQuery, setTownQuery] = useState("");   // 17 Dec: 0154 lists every locality (up to ~260 per district): search them
  const [typing, setTyping] = useState(!!start && !start.town_id && !!start.address);
  const [picking, setPicking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const towns = useQuery({
    queryKey: ["towns", district ?? ""], enabled: !!district, staleTime: 24 * 3_600_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("towns").select("id, name_en, name_ar").eq("district_code", district!).order("name_en");
      if (error) throw error;
      return (data ?? []) as { id: string; name_en: string; name_ar: string | null }[];
    },
  });
  const set = <K extends keyof ApplicationFields>(k: K, v: ApplicationFields[K]) => setF((x) => withEdit(x, { [k]: v } as Partial<ApplicationFields>));
  const g = useMemo(() => govs.data?.find((x) => x.code === gov), [govs.data, gov]);
  const claiming = f.kind === "claim";
  const claimable = useQuery({
    queryKey: ["claimable-clubs", claimQuery.trim().toLowerCase()], enabled: claiming && !f.target_club_slug && claimQuery.trim().length >= 2,
    queryFn: () => searchClubsToClaim(claimQuery),
  });

  const persist = async (): Promise<{ id: string } | null> => {
    setProblem(null);
    try {
      const out = await save.mutateAsync({ a: { id: saved?.id ?? null, revision: saved?.revision ?? null, request }, fields: f });
      setSaved({ id: out.id, revision: out.revision });
      onSaved(out);
      return out;
    } catch (e) {
      if (e instanceof ApplicationError && e.code === "stale_revision" && saved) { await onConflict(saved.id); return null; }
      setProblem(e instanceof ApplicationError ? e.message : "Couldn't save. Check your connection and try again.");
      return null;
    }
  };
  const method = f.verification_method;
  const hasTown = !!f.town_id;

  return (
    <KeyboardAware>
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" testID="register-club">
        {reloaded ? (
          <AlertText maxFontSizeMultiplier={MAX_FONT_SCALE} style={s.notice} accessibilityRole="alert" testID="reg-reloaded">
            This application was changed on another device. The latest version is shown below: check it and save again.
          </AlertText>
        ) : null}
        <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={s.lead}>Tell us about your club. MatchSlot reviews every application and confirms it independently before your club goes live.</Text>

        {!saved ? (
          <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: claiming }} style={s.check} testID="reg-claim"
            onPress={() => { setF((x) => withEdit(x, { kind: claiming ? "new_club" : "claim", target_club_slug: undefined })); setClaimName(null); }}>
            <View style={[s.box, claiming && s.boxOn]}>{claiming ? <Icon name="check" size={18} color={color.onDark} /> : null}</View>
            <Text style={{ flex: 1 }}>My club is already on MatchSlot (claim it)</Text>
          </Pressable>
        ) : null}

        {claiming ? (
          <Section title="Club to claim">
            {f.target_club_slug && claimName ? (
              saved ? <Text testID="reg-claim-current">{claimName}</Text>
                : <Row text={claimName} hint="Change" onPress={() => { setF((x) => withEdit(x, { target_club_slug: undefined })); setClaimName(null); }} testID="reg-claim-current" />
            ) : (
              <>
                <Input value={claimQuery} onChangeText={setClaimQuery} label="Search by club name" maxLength={60} testID="reg-claim-search" />
                {claimable.isError ? <Text style={{ color: color.danger }}>Couldn't search. Check your connection.</Text> : null}
                <View style={s.chips}>{(claimable.data ?? []).map((c) => (
                  <Chip key={c.slug} label={c.town ? `${c.name} · ${c.town}` : c.name} testID={`reg-claim-${c.slug}`}
                    onPress={() => { set("target_club_slug", c.slug); setClaimName(c.name); }} />))}</View>
                {claimable.data && claimable.data.length === 0 ? <Text variant="caption">No club to claim with that name. Untick the box above to register a new club.</Text> : null}
              </>
            )}
            <Text variant="caption">MatchSlot confirms who owns an existing club before giving anyone access to it.</Text>
          </Section>
        ) : (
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
            <Label text="Description (optional)" />
            <Input value={f.description ?? ""} onChangeText={(t) => set("description", t)} label="Description, optional" maxLength={600} multiline testID="reg-description" />
          </Section>
        )}

        <Section title="Location and contact">
          <Label text="Town" />
          {/* 17 Dec (acceptance): governorate → district → town, each step can go back, and a town missing from the list
              is typed instead ("My town isn't listed"); MatchSlot adds it when reviewing. The street is then optional. */}
          {f.town_id && townName ? (
            <Row text={townName} hint="Change" onPress={() => { setGov(null); setDistrict(null); setTownName(null); set("town_id", null); }} testID="reg-town-current" />
          ) : typing ? (
            <Link text="Choose the town from the list instead" onPress={() => setTyping(false)} testID="reg-town-list" />
          ) : (
            <>
              {gov ? <Row text={district ? `${g?.name_en ?? ""} · ${g?.districts.find((d) => d.code === district)?.name_en ?? ""}` : g?.name_en ?? ""} hint="Back"
                onPress={() => { setTownQuery(""); if (district) setDistrict(null); else setGov(null); }} testID="reg-area-back" /> : null}
              {!gov ? (
                govs.isError ? <Text style={{ color: color.danger }}>Couldn't load the areas. Check your connection.</Text>
                  : <View style={s.chips}>{(govs.data ?? []).map((x) => <Chip key={x.code} label={x.name_en} onPress={() => setGov(x.code)} testID={`reg-gov-${x.code}`} />)}</View>
              ) : !district ? (
                <View style={s.chips}>{(g?.districts ?? []).map((d) => <Chip key={d.code} label={d.name_en} onPress={() => setDistrict(d.code)} testID={`reg-district-${d.code}`} />)}</View>
              ) : towns.isPending ? <Loading label="Loading towns" /> : towns.isError ? <Text style={{ color: color.danger }}>Couldn't load the towns.</Text>
                : (towns.data ?? []).length === 0 ? <Text variant="caption" testID="reg-towns-empty">No towns listed for this district yet.</Text>
                : <>
                  <Input value={townQuery} onChangeText={setTownQuery} label="Search towns" placeholder={tr("Search towns")} autoCorrect={false} testID="reg-town-search" />
                  {matchTowns(towns.data ?? [], townQuery).length === 0 ? <Text variant="caption" testID="reg-towns-nomatch">No town matches. Check the spelling, or choose "My town isn't listed".</Text> : null}
                  <View style={s.chips}>{matchTowns(towns.data ?? [], townQuery).map((t) => (
                    <Chip key={t.id} label={t.name_en} selected={f.town_id === t.id} testID={`reg-town-${t.id}`}
                      onPress={() => { set("town_id", t.id); setTownName(t.name_en); setGov(null); setDistrict(null); setTownQuery(""); }} />))}</View>
                </>}
              <Link text="My town isn't listed" onPress={() => { setTyping(true); setGov(null); setDistrict(null); set("town_id", null); setTownName(null); }} testID="reg-town-missing" />
            </>
          )}
          {/* the same words as the website's form (src/app/for-clubs/apply/ApplyForm.tsx, 0154) */}
          <Label text={typing ? "Town and street" : hasTown || claiming ? "Street address (optional: the town is enough)" : "Street address"} />
          {typing ? <Text variant="caption">Write the town's name (and the street, if you like). MatchSlot adds the town to the list.</Text>
            : !hasTown && !claiming ? <Text variant="caption">Choose the town above, or write the address here</Text> : null}
          <Input value={f.address ?? ""} onChangeText={(t) => set("address", t)} label={typing ? "Town and street" : hasTown || claiming ? "Street address, optional" : "Street address"}
            maxLength={200} multiline placeholder={typing ? "e.g. Tourza, main road" : undefined} testID="reg-address" />
          <Label text="Map point (optional)" />
          {picking ? (
            <MapPointPicker value={f.lat != null && f.lng != null ? { lat: f.lat, lng: f.lng } : null}
              onPick={(p: Point) => { set("lat", p.lat); set("lng", p.lng); setPicking(false); }} onClose={() => setPicking(false)} />
          ) : (
            <Row text={f.lat != null ? `${f.lat.toFixed(5)}, ${f.lng!.toFixed(5)}` : "Not set"} hint={f.lat != null ? "Change" : "Set on the map"}
              onPress={() => setPicking(true)} testID="reg-point" />
          )}
          <Label text={claiming ? "Club phone (optional)" : "Club phone"} />
          <Input value={f.phone ?? ""} onChangeText={(t) => set("phone", t)} label="Club phone" keyboardType="phone-pad" autoComplete="tel" maxLength={25} testID="reg-phone" />
          <Label text="E-mail (optional)" />
          <Input value={f.email ?? ""} onChangeText={(t) => set("email", t)} label="E-mail, optional" keyboardType="email-address" autoCapitalize="none" autoComplete="email" maxLength={120} testID="reg-email" />
          <Label text="Website (optional)" />
          <Input value={f.website ?? ""} onChangeText={(t) => set("website", t)} label="Website, optional" keyboardType="url" autoCapitalize="none" maxLength={200} placeholder={tr("https://")} testID="reg-website" />
          <Label text="Instagram or Facebook page (optional)" />
          <Input value={f.social ?? ""} onChangeText={(t) => set("social", t)} label="Instagram or Facebook page, optional" autoCapitalize="none" maxLength={200} testID="reg-social" />
        </Section>

        <Section title="You and the club">
          <Label text="Your name" />
          <Input value={f.applicant_name ?? ""} onChangeText={(t) => set("applicant_name", t)} label="Your name" maxLength={80} autoComplete="name" testID="reg-applicant-name" />
          <Label text="Your phone" />
          <Input value={f.applicant_phone ?? ""} onChangeText={(t) => set("applicant_phone", t)} label="Your phone" keyboardType="phone-pad" maxLength={25} testID="reg-applicant-phone" />
          <Label text="Your role" />
          <View style={s.chips}>
            {RELATIONSHIPS.map((r) => <Chip key={r} role="radio" label={RELATIONSHIP_TEXT[r]} selected={f.relationship === r} onPress={() => set("relationship", r)} testID={`reg-role-${r}`} />)}
          </View>
          {f.relationship === "authorized_manager" ? <Text variant="caption">MatchSlot confirms with the owner directly before giving access. The owner becomes the club's owner; you join as its manager.</Text> : null}
          <Label text="How MatchSlot can verify (optional)" />
          <Text variant="caption">Optional: MatchSlot verifies anyway, usually by calling the club's public number.</Text>
          <View style={s.chips}>
            {METHODS.map((m) => <Chip key={m} role="radio" label={METHOD_TEXT[m].label} selected={method === m}
              onPress={() => { if (method === m) { set("verification_method", undefined); set("evidence", ""); } else set("verification_method", m); }} testID={`reg-method-${m}`} />)}
          </View>
          {method ? (
            <>
              <Label text={`${METHOD_TEXT[method].evidence} (optional)`} />
              <Input value={f.evidence ?? ""} onChangeText={(t) => set("evidence", t)} label={`${METHOD_TEXT[method].evidence}, optional`} maxLength={600} multiline testID="reg-evidence" />
              {method === "official_page_code" ? <Text variant="caption">After saving, you get a code to post on that page.</Text> : null}
            </>
          ) : null}
          <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: f.declaration === true }} accessibilityLabel={DECLARATION_TEXT}
            style={[s.check, s.declaration]} onPress={() => set("declaration", !f.declaration)} testID="reg-declaration">
            <View style={[s.box, f.declaration && s.boxOn]}>{f.declaration ? <Icon name="check" size={18} color={color.onDark} /> : null}</View>
            <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={{ flex: 1 }}>{DECLARATION_TEXT}</Text>
          </Pressable>
          <Text variant="caption">Required to send the application. Changing any detail asks you to confirm again.</Text>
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
function Link({ text, onPress, testID }: { text: string; onPress: () => void; testID: string }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={s.link} testID={testID} hitSlop={8}>
      <Text style={{ color: color.cedar, fontFamily: font.semibold }}>{text}</Text>
    </Pressable>
  );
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
  notice: { color: color.danger, fontFamily: font.medium, fontSize: 15, lineHeight: 21 },
  section: { gap: space.sm, padding: space.lg, borderRadius: radius.card, backgroundColor: color.card },
  h: { fontFamily: font.semibold, fontSize: 18, color: color.ink, marginBottom: space.xs },
  label: { fontFamily: font.semibold, fontSize: 14, color: color.ink, marginTop: space.sm },
  input: { borderWidth: 1, borderColor: color.line2, backgroundColor: color.card, borderRadius: radius.md, paddingHorizontal: 16, minHeight: TOUCH + 4, fontFamily: font.regular, fontSize: 16, color: color.ink },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: TOUCH, paddingHorizontal: space.md, borderRadius: radius.md, borderWidth: 1, borderColor: color.line2 },
  check: { flexDirection: "row", gap: space.md, alignItems: "flex-start", minHeight: TOUCH, paddingVertical: space.sm, marginTop: space.sm },
  declaration: { borderWidth: 1, borderColor: color.line2, borderRadius: radius.md, padding: space.md, marginTop: space.md },
  actions: { gap: space.md },
  link: { minHeight: TOUCH, justifyContent: "center", alignSelf: "flex-start" },
  box: { width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: color.cedar, alignItems: "center", justifyContent: "center", marginTop: 1 },
  boxOn: { backgroundColor: color.cedar },
});
