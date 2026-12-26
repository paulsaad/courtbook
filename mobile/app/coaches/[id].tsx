import { tr } from "../../lib/i18n";
import { readHours, readOfferings, readQualifications, usd } from "../../lib/coach/contract";
import { useState, type ReactNode } from "react";
import { ReportFlagButton, ReportRow } from "../../components/ReportRow";
import { Linking, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Avatar } from "../../components/Avatar";
import { Stack, useLocalSearchParams } from "expo-router";
import { Text } from "../../components/Text";
import { Chip } from "../../components/Chip";
import { Button } from "../../components/Button";
import { Empty, ErrorState, Loading } from "../../components/StateView";
import { SignInPrompt } from "../../components/SignInPrompt";
import { useSession } from "../../lib/session";
import { useProfileName } from "../../lib/profile";
import { nameOf, useSports } from "../../lib/sports";
import { shortDate } from "../../lib/days";
import { todayIn } from "../../shared/time";
import { coachSearchKey, OFFLINE_BODY, levelsLine, pickClub, priceLine, sportsLine, useCoach, useCoachWeek, weekRows, whatsappLink } from "../../lib/coaches";
import { color, font, radius, space, TOUCH, elevation } from "../../lib/theme";
import { supabase } from "../../lib/supabase";
import { ReportSheet } from "../../components/game/SafetySheets";
import { reportArgs, reportContent } from "../../lib/safety";
import { pendingCount, useLessonRequests } from "../../lib/coach/requests";
import { RequestLessonSheet } from "../../components/coach/RequestLessonSheet";

export const AVAILABILITY_NOTE = "Times the coach says they are free. Agree the exact session with them; court booking is separate.";
export const OPEN_FAILED = "Couldn't open WhatsApp on this phone. Check that WhatsApp is installed, then try again.";
export const NO_NUMBER = "This coach has not shared a contact number yet.";

/**
 * A coach (M4), as on the website's /coaches/[id]: sports, levels, price, about, the next 7 days the coach says they are
 * free at the chosen club, and "Message on WhatsApp" with the same opening text. Booking a coach is not in the app;
 * the player agrees the session with the coach.
 */
export default function Coach() {
  const { id, club: clubParam } = useLocalSearchParams<{ id: string; club?: string }>();
  const session = useSession();
  const signedIn = session.status === "signed-in";
  const userId = signedIn ? session.session.user.id : null;
  const sports = useSports();
  const q = useCoach(id, { signedIn });
  // Paul 26 Dec (A8): the coach's photo, when the directory already loaded it (no extra read; initials otherwise)
  const listed = (useQueryClient().getQueryData(coachSearchKey) as { coach_id: string; profile_id?: string | null; photo_version?: number | null }[] | undefined)?.find((c) => c.coach_id === id);
  const me = useProfileName(userId);
  const [chosen, setChosen] = useState<string | undefined>(clubParam);
  const [openFailed, setOpenFailed] = useState(false);
  // 13 Dec (Paul item 4): the scroll area ends above the WhatsApp footer at its real height (large text, the error line), so
  // "Report this coach" and the last week rows are never left under it. The footer already stops above the phone's
  // navigation bar or home indicator: the root layout pads every stacked screen (lib/insets.ts).
  const [footerH, setFooterH] = useState(120);
  const [reporting, setReporting] = useState(false);
  const [reportFor, setReportFor] = useState(userId);   // the sheet belongs to the account that opened it
  if (reportFor !== userId) { setReportFor(userId); setReporting(false); }
  const myCoach = useQuery({ queryKey: ["my-coach-id", userId], enabled: !!userId, staleTime: 5 * 60_000,
    queryFn: async () => { const { data, error } = await supabase.rpc("my_coach_id"); if (error) throw error; return (data as string | null) ?? null; } });
  const club = pickClub(q.data, chosen);
  const week = useCoachWeek(id, club, { signedIn });
  // Lesson requests (isolated development): offered only when the server has them, the coach has lessons, and it is not me
  const requests = useLessonRequests(signedIn);
  const offers = useQuery({ queryKey: ["coach-offerings", id], enabled: signedIn && !!id, queryFn: async () => { const r = await readOfferings(id); if (!r.ok) throw new Error(r.text); return r.value; } });
  const [requesting, setRequesting] = useState(false);
  const page = (title: string, body: ReactNode) => (
    <View style={styles.page}><Stack.Screen options={{ title }} />{body}</View>
  );

  if (session.status === "signed-out") return page("Coach", <SignInPrompt title="Find a coach" body="Coaches and their prices are shown to signed-in players." />);
  if (q.isPending && q.fetchStatus === "paused") return page("Coach", <Empty title="You're offline" body={OFFLINE_BODY} />);   // see coaches/index
  if (q.isPending) return page("Coach", <Loading label="Loading coach" />);
  if (q.isError && !q.data) return page("Coach", <ErrorState error={q.error} onRetry={() => void q.refetch()} />);
  const card = q.data;
  if (!card) return page("Coach", <Empty title="Coach not found" body="This coach is no longer listed." />);

  const name = card.name ?? "Coach";
  // The message is signed with the player's name: wait while it is being read (a tap would otherwise send an unsigned
  // message); if it cannot be read (offline, error) or the profile has no name, the message goes without a signature.
  const nameLoading = !!userId && me.isPending && me.fetchStatus === "fetching";
  const link = whatsappLink(card, club?.name ?? null, me.data ?? null);
  const contact = async () => {
    if (!link) return;
    setOpenFailed(false);
    try { await Linking.openURL(link); } catch { setOpenFailed(true); }
  };
  const sportsText = sportsLine(card.sports, (s) => nameOf(s, sports));
  const canRequest = requests.data?.available === true && myCoach.data !== id && !!club && (offers.data ?? []).some((o) => o.id && o.kind === "individual");
  return page(name,
    <View style={{ flex: 1 }}>
      {/* A+ (Paul, 13 Dec): Report is a flag button in the header as well as the full row; never on one's own coach page */}
      {myCoach.data !== id ? <Stack.Screen options={{ headerRight: () => <ReportFlagButton label="Report this coach" onPress={() => setReporting(true)} testID="report-coach-flag" /> }} /> : null}
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: footerH + space.lg }]} testID="coach-page">
        {/* Paul 26 Dec (A8): who and what first — photo or initials, name, price, sports and levels — in one card */}
        <View style={styles.headCard} testID="coach-head">
          <Avatar id={listed?.profile_id ?? ""} name={name} version={listed?.profile_id ? listed.photo_version ?? null : null} size={64} />
          <View style={{ flex: 1, gap: 4 }}>
            <View style={styles.head}>
              <Text variant="title" accessibilityRole="header" style={{ flexShrink: 1 }}>{name}</Text>
              <Text style={styles.price}>{priceLine(card.price_usd)}</Text>
            </View>
            <Text variant="secondary">{[sportsText, levelsLine(card.levels)].filter(Boolean).join(" · ")}</Text>
          </View>
        </View>
        {card.bio ? <Text noTranslate>{card.bio}</Text> : null}

        {card.clubs.length > 1 ? (
          <View style={styles.clubs} accessibilityLabel={tr("Club")}>
            {card.clubs.map((c) => <Chip key={c.id} label={c.name} selected={c.id === club?.id} onPress={() => setChosen(c.id)} testID={`coach-club-${c.id}`} />)}
          </View>
        ) : null}

        {club ? (
          <View style={styles.card}>
            <Text variant="heading">{`Next 7 days at ${club.name}`}</Text>
            {week.isPending && week.fetchStatus === "paused" ? <Text variant="secondary" testID="coach-week-offline">Times load when you are back online.</Text>
              : week.isPending ? <Loading label="Loading times" />
              : week.isError && !week.data ? <ErrorState error={week.error} onRetry={() => void week.refetch()} />
                : weekRows(todayIn(club.timezone), week.data ?? []).map((d) => (
                  <View key={d.day} style={styles.dayRow} accessible accessibilityLabel={`${shortDate(d.day)}: ${d.times.length ? d.times.join(", ") : "no times"}`}>
                    <Text variant="secondary" style={styles.day}>{shortDate(d.day)}</Text>
                    <View style={styles.times}>
                      {d.times.length === 0 ? <Text variant="secondary">No times</Text>
                        : d.times.map((t) => <View key={t} style={styles.time}><Text style={styles.timeText}>{t}</Text></View>)}
                    </View>
                  </View>
                ))}
            <Text variant="caption">{AVAILABILITY_NOTE}</Text>
          </View>
        ) : null}
        <CoachDetails id={id} />
        {/* #267 (0116): any signed-in player may report a coach; never on one's own coach page. Admins are told at once. */}
        {myCoach.data !== id ? (
          <ReportRow label="Report this coach" onPress={() => setReporting(true)} testID="report-coach" />
        ) : null}
      </ScrollView>
      <ReportSheet key={`report-coach-${userId}`} visible={reporting} what={name} onClose={() => setReporting(false)}
                   onSend={async (choice, n) => { const a = reportArgs(choice, n); return (await reportContent("coach", id, a.reason, a.note))?.message ?? null; }} />
      {canRequest ? (
        <RequestLessonSheet visible={requesting} onClose={() => setRequesting(false)} coachId={id} coachName={name} club={club}
          offerings={(offers.data ?? []).filter((o) => o.id && o.kind === "individual")}
          pending={requests.data?.available ? pendingCount(requests.data.mine) : 0}
          pendingWithCoach={requests.data?.available ? pendingCount(requests.data.mine, Date.now(), id) : 0}
          sportName={(x) => nameOf(x, sports)} />
      ) : null}
      <View style={[styles.footer, { paddingBottom: space.md }]} onLayout={(e) => setFooterH(Math.ceil(e.nativeEvent.layout.height))} testID="coach-footer">
        {canRequest ? <Button label="Request a lesson" onPress={() => setRequesting(true)} testID="coach-request" /> : null}
        {openFailed ? <Text variant="secondary" style={styles.noNumber} accessibilityRole="alert" testID="coach-whatsapp-failed">{OPEN_FAILED}</Text> : null}
        {link ? <Button label="Message on WhatsApp" variant={canRequest ? "secondary" : "primary"} busy={nameLoading} onPress={() => void contact()} testID="coach-whatsapp" />
          : <Text variant="secondary" style={styles.noNumber} testID="coach-no-number">{NO_NUMBER}</Text>}
      </View>
    </View>,
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.ground },
  content: { padding: space.lg, gap: space.md },
  headCard: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.md, backgroundColor: color.card, borderRadius: radius.lg, borderWidth: 1, borderColor: color.line, ...elevation.card },
  head: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: space.md, flexWrap: "wrap" },
  price: { fontFamily: font.semibold, fontSize: 18, color: color.ink },
  clubs: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  reportLink: { alignSelf: "flex-start", minHeight: TOUCH, justifyContent: "center" },
  card: { gap: space.sm, padding: space.md, backgroundColor: color.card, borderRadius: radius.lg, borderWidth: 1, borderColor: color.line, ...elevation.card },
  dayRow: { flexDirection: "row", alignItems: "flex-start", gap: space.md, paddingVertical: space.xs, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
  day: { width: 96 },
  times: { flex: 1, flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: space.xs },
  time: { paddingHorizontal: space.sm, paddingVertical: 2, borderRadius: radius.sm, backgroundColor: color.cedarSoft },
  timeText: { fontFamily: font.semibold, fontSize: 14, color: color.cedarDeep },
  footer: { position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: space.lg, paddingTop: space.md, backgroundColor: color.ground, borderTopWidth: 1, borderTopColor: color.line },
  noNumber: { textAlign: "center" },
});

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
/**
 * 18 Dec (WS1, s12): what an independent coach offers, as the coach entered it: lesson types and prices, qualifications,
 * usual hours. Read through the database's rules (0159: visible coaches only); nothing shows while there is none.
 */
function CoachDetails({ id }: { id: string }) {
  const sports = useSports();
  const offers = useQuery({ queryKey: ["coach-offerings", id], queryFn: async () => { const r = await readOfferings(id); if (!r.ok) throw new Error(r.text); return r.value; } });
  const quals = useQuery({ queryKey: ["coach-quals", id], queryFn: async () => { const r = await readQualifications(id); if (!r.ok) throw new Error(r.text); return r.value; } });
  const hours = useQuery({ queryKey: ["coach-hours", id], queryFn: async () => { const r = await readHours(id); if (!r.ok) throw new Error(r.text); return r.value; } });
  return <>
    {offers.data?.length ? (
      <View style={styles.card} testID="coach-offerings">
        <Text variant="heading">Lessons</Text>
        {offers.data.map((o) => (
          <View key={o.id} style={styles.dayRow}>
            <Text style={{ flex: 1 }}>{o.kind === "group" ? `Group (up to ${o.capacity})` : "Individual"} · {nameOf(o.sport, sports)} · {`${o.minutes} min`}</Text>
            <Text style={styles.price}>{usd(o.price_cents)}</Text>
          </View>
        ))}
      </View>
    ) : null}
    {quals.data?.length ? (
      <View style={styles.card} testID="coach-qualifications">
        <Text variant="heading">Qualifications</Text>
        {quals.data.map((x) => <Text key={x.id}>{x.title}{x.issuer ? ` · ${x.issuer}` : ""}{x.year ? ` · ${x.year}` : ""}</Text>)}
      </View>
    ) : null}
    {hours.data?.length ? (
      <View style={styles.card} testID="coach-hours">
        <Text variant="heading">Usual hours</Text>
        {WEEKDAYS.map((d, i) => {
          const day = hours.data.filter((r) => r.weekday === i);
          return day.length ? <View key={d} style={styles.dayRow}><Text variant="secondary" style={styles.day}>{d}</Text><Text>{day.map((r) => `${r.start}–${r.end}`).join(", ")}</Text></View> : null;
        })}
      </View>
    ) : null}
  </>;
}
