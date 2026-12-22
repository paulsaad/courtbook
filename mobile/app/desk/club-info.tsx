import { KeyboardAware } from "../../components/KeyboardAware";
import { useEffect, useRef, useState } from "react";
import { ScrollView, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { requireClub } from "../../components/desk/RequireClub";
import { NotYet, Row, SampleBanner, SectionTitle, Card } from "../../components/desk/ui";
import { Field, Group, Outcome } from "../../components/desk/form";
import { Button } from "../../components/Button";
import { Chip } from "../../components/Chip";
import { Text } from "../../components/Text";
import { Loading } from "../../components/StateView";
import { MapPointPicker } from "../../components/MapPointPicker";
import { deskKey, useDesk } from "../../lib/desk/context";
import { cutoffProblem, readClubProfile, saveContact, saveLocation, saveSettings, saveVenue, type ClubProfile, type Done, type Venue } from "../../lib/desk/manage";
import type { RpcClient } from "../../lib/desk/source";
import { supabase } from "../../lib/supabase";
import { space } from "../../lib/theme";

/**
 * Club information from the phone (16 Dec, Paul's decision 3): description and arrival, address, facilities, the phone
 * number and e-mail for players, the exact map point, and the booking rules, through the website's calls
 * (set_club_venue, set_club_contact, update_club_settings). The club's name is the one MatchSlot verified; it is
 * changed by MatchSlot. Arabic names and addresses are kept exactly as typed.
 */
const client = supabase as unknown as RpcClient;
const FACILITIES: { k: keyof Venue; label: string }[] = [
  { k: "parking", label: "Parking" }, { k: "changing", label: "Changing rooms" }, { k: "showers", label: "Showers" }, { k: "rental", label: "Equipment rental" },
  { k: "cafe", label: "Café" }, { k: "floodlights", label: "Floodlights" }, { k: "water", label: "Drinking water" },
];

function ClubInfo() {
  const d = useDesk();
  const club = d.club!;
  const qc = useQueryClient();
  const prof = useQuery({ queryKey: deskKey(d, "manage-profile"), enabled: !d.useSample, queryFn: () => readClubProfile(client, club.club_id) });
  if (d.useSample) return <View style={{ padding: space.lg }}><SampleBanner /><NotYet title="Not in the sample club" body="Club information is changed on a real club only." /></View>;
  if (prof.isLoading) return <Loading label="Loading the club" />;
  if (!prof.data?.ok) return <View style={{ padding: space.lg }}><NotYet title="Couldn't read the club" body={prof.data?.text ?? "Check the connection and try again."} /><Button variant="secondary" label="Try again" onPress={() => void prof.refetch()} /></View>;
  const saved = async () => {
    await Promise.all([prof.refetch(), qc.invalidateQueries({ queryKey: deskKey(d, "info") }), qc.invalidateQueries({ queryKey: deskKey(d, "onboarding") })]);
  };
  // 18 Dec: no remount on new data (a key on the update time threw away every other section's unsaved edits after any
  // save); the editor takes the server's values into the sections that have no pending edits
  return <Editor p={prof.data.value} onSaved={saved} />;
}

const venueOf = (p: ClubProfile): Venue => ({ description: p.description, arrival: p.arrival, address: p.address, parking: p.parking, changing: p.changing,
  showers: p.showers, rental: p.rental, cafe: p.cafe, floodlights: p.floodlights, water: p.water });
const rulesOf = (p: ClubProfile) => ({ slot: p.slot_minutes, min: String(p.min_booking_minutes), max: String(p.max_booking_minutes), cutoff: String(p.cancel_cutoff_hours) });

function Editor({ p, onSaved }: { p: ClubProfile; onSaved: () => Promise<void> }) {
  const club = useDesk().club!;
  const [venue, setVenue] = useState<Venue>(() => venueOf(p));
  const [contact, setContact] = useState({ phone: p.contact_phone, email: p.contact_email });
  const [rules, setRules] = useState(() => rulesOf(p));
  const [picking, setPicking] = useState(false);
  // 18 Dec (the website's settings-save defect, checked here): every section keeps its OWN result, and no two saves
  // overlap. Booking rules and the map point both write through update_club_settings, which re-reads the club's values
  // and sends them all back: two at once could write one section's stale value over the other's new one.
  const [outs, setOuts] = useState<Record<string, Done>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const setOut = (part: string, done: Done | null) => setOuts((o) => { const n = { ...o }; if (done) n[part] = done; else delete n[part]; return n; });
  const run = async (part: string, f: () => Promise<Done>) => {
    if (busy) return;                                   // one save at a time, whichever section
    setBusy(part);
    try { const r = await f(); setOut(part, r); if (r.ok) await onSaved(); } finally { setBusy(null); }
  };
  const result = (part: string) => (outs[part] ? <Outcome done={outs[part]} testID={`info-outcome-${part}`} /> : null);
  // a section with edits not saved yet says so (compared with the club's saved values); editing clears its old result
  const venueDirty = (Object.keys(venue) as (keyof Venue)[]).some((k) => venue[k] !== p[k]);
  const contactDirty = contact.phone !== p.contact_phone || contact.email !== p.contact_email;
  const rulesDirty = rules.slot !== p.slot_minutes || rules.min !== String(p.min_booking_minutes) || rules.max !== String(p.max_booking_minutes) || rules.cutoff !== String(p.cancel_cutoff_hours);
  const unsaved = (dirty: boolean, part: string) => (dirty && busy !== part ? <Text variant="caption" testID={`info-unsaved-${part}`}>Unsaved changes in this section.</Text> : null);
  const editVenue = (v: Venue) => { setVenue(v); setOut("venue", null); };
  const editContact = (c: { phone: string; email: string }) => { setContact(c); setOut("contact", null); };
  const editRules = (r: typeof rules) => { setRules(r); setOut("rules", null); };
  // new values from the server (after a save, a refresh, or another phone's change): a section whose fields still equal
  // the previous saved values follows the new ones; a section with pending edits keeps them
  const prev = useRef(p);
  useEffect(() => {
    const was = prev.current; prev.current = p;
    if (was === p) return;
    const keys = Object.keys(venueOf(p)) as (keyof Venue)[];
    setVenue((v) => (keys.every((k) => v[k] === was[k]) ? venueOf(p) : v));
    setContact((c) => (c.phone === was.contact_phone && c.email === was.contact_email ? { phone: p.contact_phone, email: p.contact_email } : c));
    setRules((r) => (r.slot === was.slot_minutes && r.min === String(was.min_booking_minutes) && r.max === String(was.max_booking_minutes) && r.cutoff === String(was.cancel_cutoff_hours) ? rulesOf(p) : r));
  }, [p]);
  const whole = (t: string) => (/^\d{1,4}$/.test(t) ? Number(t) : NaN);
  return (
    <KeyboardAware>
    <ScrollView automaticallyAdjustKeyboardInsets contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: space.xxxl }} keyboardShouldPersistTaps="handled" testID="desk-club-info">
      <Card><Row label={p.name} detail="Club name, as verified by MatchSlot. To change it, contact MatchSlot." last /></Card>

      <SectionTitle>About the club</SectionTitle>
      <Group>
        <Field label="Description" value={venue.description} onChangeText={(t) => editVenue({ ...venue, description: t })} maxLength={600} multiline testID="info-description" />
        <Field label="Address" value={venue.address} onChangeText={(t) => editVenue({ ...venue, address: t })} maxLength={200} multiline testID="info-address" />
        <Field label="How to find the club (optional)" value={venue.arrival} onChangeText={(t) => editVenue({ ...venue, arrival: t })} maxLength={300} multiline testID="info-arrival" />
        <Text variant="label">Facilities</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
          {FACILITIES.map((x) => <Chip key={x.k} label={x.label} selected={!!venue[x.k]} onPress={() => editVenue({ ...venue, [x.k]: !venue[x.k] })} testID={`info-fac-${x.k}`} />)}
        </View>
        {unsaved(venueDirty, "venue")}
        {result("venue")}
        <Button label="Save description and facilities" busy={busy === "venue"} disabled={busy !== null && busy !== "venue"} onPress={() => run("venue", () => saveVenue(client, club.club_id, venue))} testID="info-save-venue" />
      </Group>

      <SectionTitle>Contact for players</SectionTitle>
      <Group>
        <Field label="Phone" value={contact.phone} onChangeText={(t) => editContact({ ...contact, phone: t })} keyboardType="phone-pad" maxLength={25} testID="info-phone" />
        <Field label="E-mail (optional)" value={contact.email} onChangeText={(t) => editContact({ ...contact, email: t })} keyboardType="email-address" autoCapitalize="none" maxLength={120} testID="info-email" />
        {unsaved(contactDirty, "contact")}
        {result("contact")}
        <Button label="Save contact" busy={busy === "contact"} disabled={busy !== null && busy !== "contact"} onPress={() => run("contact", () => saveContact(client, club.club_id, contact.phone.trim(), contact.email.trim()))} testID="info-save-contact" />
      </Group>

      <SectionTitle>Map point</SectionTitle>
      <Group>
        {picking ? (
          <MapPointPicker value={p.lat != null && p.lng != null ? { lat: p.lat, lng: p.lng } : null} onClose={() => setPicking(false)}
            onPick={(pt) => { setPicking(false); void run("point", () => saveLocation(client, club.club_id, pt)); }} />
        ) : (
          <>
            <Text testID="info-point">{p.lat != null && p.lng != null ? `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}` : "Not set. Players need it to find the club, and the club can't be published without it."}</Text>
            <Button variant="secondary" label={p.lat != null ? "Change the map point" : "Set the map point"} busy={busy === "point"} disabled={busy !== null && busy !== "point"} onPress={() => setPicking(true)} testID="info-set-point" />
          </>
        )}
        {result("point")}
      </Group>

      <SectionTitle>Booking rules</SectionTitle>
      <Group>
        <Text variant="label">Time grid</Text>
        <View style={{ flexDirection: "row", gap: space.sm }}>
          {[30, 60, 90].map((m) => <Chip key={m} role="radio" label={`${m} min`} selected={rules.slot === m} onPress={() => editRules({ ...rules, slot: m })} testID={`info-slot-${m}`} />)}
        </View>
        <Field label="Shortest booking (minutes)" value={rules.min} onChangeText={(t) => editRules({ ...rules, min: t })} keyboardType="number-pad" maxLength={4} testID="info-min" />
        <Field label="Longest booking (minutes)" value={rules.max} onChangeText={(t) => editRules({ ...rules, max: t })} keyboardType="number-pad" maxLength={4} testID="info-max" />
        <Field label="Players can cancel up to (hours before)" value={rules.cutoff} onChangeText={(t) => editRules({ ...rules, cutoff: t })} keyboardType="number-pad" maxLength={3} testID="info-cutoff" />
        <Text variant="caption">Cancellation notice: 0 to 168 hours (7 days); new clubs start at 6. Lengths are multiples of the time grid. Bookings already made keep their times and their notice. Opening hours are in Hours & closures.</Text>
        {unsaved(rulesDirty, "rules")}
        {result("rules")}
        <Button label="Save booking rules" busy={busy === "rules"} disabled={busy !== null && busy !== "rules"} testID="info-save-rules"
          onPress={() => {
            const v = { min: whole(rules.min), max: whole(rules.max), cutoff: whole(rules.cutoff) };
            if ([v.min, v.max, v.cutoff].some(Number.isNaN)) { setOut("rules", { ok: false, code: "local", text: "Enter whole numbers." }); return; }
            const late = cutoffProblem(v.cutoff);
            if (late) { setOut("rules", { ok: false, code: "bad_cutoff", text: late }); return; }
            void run("rules", () => saveSettings(client, club.club_id, { slot_minutes: rules.slot, min_booking_minutes: v.min, max_booking_minutes: v.max, cancel_cutoff_hours: v.cutoff }));
          }} />
      </Group>
    </ScrollView>
    </KeyboardAware>
  );
}

export default requireClub(ClubInfo, "settings_edit");
