import { useState } from "react";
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
  return <Editor key={prof.dataUpdatedAt} p={prof.data.value} onSaved={saved} />;
}

function Editor({ p, onSaved }: { p: ClubProfile; onSaved: () => Promise<void> }) {
  const club = useDesk().club!;
  const [venue, setVenue] = useState<Venue>({ description: p.description, arrival: p.arrival, address: p.address, parking: p.parking, changing: p.changing,
    showers: p.showers, rental: p.rental, cafe: p.cafe, floodlights: p.floodlights, water: p.water });
  const [contact, setContact] = useState({ phone: p.contact_phone, email: p.contact_email });
  const [rules, setRules] = useState({ slot: p.slot_minutes, min: String(p.min_booking_minutes), max: String(p.max_booking_minutes), cutoff: String(p.cancel_cutoff_hours) });
  const [picking, setPicking] = useState(false);
  const [out, setOut] = useState<{ part: string; done: Done } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (part: string, f: () => Promise<Done>) => {
    setBusy(part);
    try { const r = await f(); setOut({ part, done: r }); if (r.ok) await onSaved(); } finally { setBusy(null); }
  };
  const result = (part: string) => (out?.part === part ? <Outcome done={out.done} testID={`info-outcome-${part}`} /> : null);
  const whole = (t: string) => (/^\d{1,4}$/.test(t) ? Number(t) : NaN);
  return (
    <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: space.xxxl }} keyboardShouldPersistTaps="handled" testID="desk-club-info">
      <Card><Row label={p.name} detail="Club name, as verified by MatchSlot. To change it, contact MatchSlot." last /></Card>

      <SectionTitle>About the club</SectionTitle>
      <Group>
        <Field label="Description" value={venue.description} onChangeText={(t) => setVenue({ ...venue, description: t })} maxLength={600} multiline testID="info-description" />
        <Field label="Address" value={venue.address} onChangeText={(t) => setVenue({ ...venue, address: t })} maxLength={200} multiline testID="info-address" />
        <Field label="How to find the club (optional)" value={venue.arrival} onChangeText={(t) => setVenue({ ...venue, arrival: t })} maxLength={300} multiline testID="info-arrival" />
        <Text variant="label">Facilities</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
          {FACILITIES.map((x) => <Chip key={x.k} label={x.label} selected={!!venue[x.k]} onPress={() => setVenue({ ...venue, [x.k]: !venue[x.k] })} testID={`info-fac-${x.k}`} />)}
        </View>
        {result("venue")}
        <Button label="Save" busy={busy === "venue"} onPress={() => run("venue", () => saveVenue(client, club.club_id, venue))} testID="info-save-venue" />
      </Group>

      <SectionTitle>Contact for players</SectionTitle>
      <Group>
        <Field label="Phone" value={contact.phone} onChangeText={(t) => setContact({ ...contact, phone: t })} keyboardType="phone-pad" maxLength={25} testID="info-phone" />
        <Field label="E-mail (optional)" value={contact.email} onChangeText={(t) => setContact({ ...contact, email: t })} keyboardType="email-address" autoCapitalize="none" maxLength={120} testID="info-email" />
        {result("contact")}
        <Button label="Save" busy={busy === "contact"} onPress={() => run("contact", () => saveContact(client, club.club_id, contact.phone.trim(), contact.email.trim()))} testID="info-save-contact" />
      </Group>

      <SectionTitle>Map point</SectionTitle>
      <Group>
        {picking ? (
          <MapPointPicker value={p.lat != null && p.lng != null ? { lat: p.lat, lng: p.lng } : null} onClose={() => setPicking(false)}
            onPick={(pt) => { setPicking(false); void run("point", () => saveLocation(client, club.club_id, pt)); }} />
        ) : (
          <>
            <Text testID="info-point">{p.lat != null && p.lng != null ? `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}` : "Not set. Players need it to find the club, and the club can't be published without it."}</Text>
            <Button variant="secondary" label={p.lat != null ? "Change the map point" : "Set the map point"} busy={busy === "point"} onPress={() => setPicking(true)} testID="info-set-point" />
          </>
        )}
        {result("point")}
      </Group>

      <SectionTitle>Booking rules</SectionTitle>
      <Group>
        <Text variant="label">Time grid</Text>
        <View style={{ flexDirection: "row", gap: space.sm }}>
          {[30, 60, 90].map((m) => <Chip key={m} role="radio" label={`${m} min`} selected={rules.slot === m} onPress={() => setRules({ ...rules, slot: m })} testID={`info-slot-${m}`} />)}
        </View>
        <Field label="Shortest booking (minutes)" value={rules.min} onChangeText={(t) => setRules({ ...rules, min: t })} keyboardType="number-pad" maxLength={4} testID="info-min" />
        <Field label="Longest booking (minutes)" value={rules.max} onChangeText={(t) => setRules({ ...rules, max: t })} keyboardType="number-pad" maxLength={4} testID="info-max" />
        <Field label="Players can cancel up to (hours before)" value={rules.cutoff} onChangeText={(t) => setRules({ ...rules, cutoff: t })} keyboardType="number-pad" maxLength={3} testID="info-cutoff" />
        <Text variant="caption">Cancellation notice: 0 to 168 hours (7 days); new clubs start at 6. Lengths are multiples of the time grid. Bookings already made keep their times and their notice. Opening hours are in Hours & closures.</Text>
        {result("rules")}
        <Button label="Save" busy={busy === "rules"} testID="info-save-rules"
          onPress={() => {
            const v = { min: whole(rules.min), max: whole(rules.max), cutoff: whole(rules.cutoff) };
            if ([v.min, v.max, v.cutoff].some(Number.isNaN)) { setOut({ part: "rules", done: { ok: false, code: "local", text: "Enter whole numbers." } }); return; }
            const late = cutoffProblem(v.cutoff);
            if (late) { setOut({ part: "rules", done: { ok: false, code: "bad_cutoff", text: late } }); return; }
            void run("rules", () => saveSettings(client, club.club_id, { slot_minutes: rules.slot, min_booking_minutes: v.min, max_booking_minutes: v.max, cancel_cutoff_hours: v.cutoff }));
          }} />
      </Group>
    </ScrollView>
  );
}

export default requireClub(ClubInfo, "settings_edit");
