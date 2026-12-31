/**
 * Lesson requests in lists (isolated development; COACH-BOOKING-PLAN.md).
 * PlayerRequests: My lessons → "Requests" (status, Withdraw while waiting).
 * CoachRequests: coach workspace Today → "Requests" (Accept, Decline with a reason). Nothing shows while the server has
 * no request functions (`available: false`) or when there is nothing to show.
 */
import { tr, DISPLAY_LOCALE } from "../../lib/i18n";
import { useState } from "react";
import { View } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { Text } from "../Text";
import { Button } from "../Button";
import { Chip } from "../Chip";
import { Card, SectionTitle } from "../desk/ui";
import { usd } from "../../lib/coach/contract";
import { DECLINE_REASONS, decideRequest, effectiveStatus, lessonRequestsKey, STATUS_LABEL, withdrawRequest, type LessonRequest, type Requests } from "../../lib/coach/requests";
import { hhmm } from "@shared/time";
import { color, space } from "../../lib/theme";

const TZ = "Asia/Beirut";
const when = (r: LessonRequest) => `${new Date(r.starts_at).toLocaleDateString(DISPLAY_LOCALE, { timeZone: TZ, weekday: "short", day: "numeric", month: "short" })} ${hhmm(r.starts_at, TZ)}`;
const until = (r: LessonRequest) => `${new Date(r.expires_at).toLocaleDateString(DISPLAY_LOCALE, { timeZone: TZ, weekday: "short", day: "numeric", month: "short" })} ${hhmm(r.expires_at, TZ)}`;
const what = (r: LessonRequest, sportName: (s: string) => string) => `${sportName(r.sport)} · ${r.minutes} min · ${usd(r.price_cents)}${r.place ? ` · ${r.place}` : ""}`;

function useReload() {
  const qc = useQueryClient();
  return () => Promise.all([qc.invalidateQueries({ queryKey: lessonRequestsKey }), qc.invalidateQueries({ queryKey: ["my-lessons"] }), qc.invalidateQueries({ queryKey: ["coach-lessons"] })]);
}

export function PlayerRequests({ data, sportName }: { data: Requests | undefined; sportName: (s: string) => string }) {
  const reload = useReload();
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  if (!data?.available) return null;
  const now = Date.now();
  const shown = data.mine.filter((r) => effectiveStatus(r, now) === "pending" || Date.parse(r.starts_at) > now);
  if (!shown.length) return null;
  const withdraw = async (r: LessonRequest) => {
    setBusy(r.id); setProblem(null);
    const out = await withdrawRequest(r.id);
    setBusy(null);
    if (!out.ok) setProblem(out.text);
    await reload();
  };
  return <>
    <SectionTitle>Requests</SectionTitle>
    {shown.map((r) => (
      <Card key={r.id}>
        <View testID={`request-${r.id}`} style={{ gap: space.xs }}>
          <Text variant="label">{`${when(r)} · ${r.coach_name}`}</Text>
          <Text variant="secondary">{what(r, sportName)}</Text>
          <Text testID={`request-status-${r.id}`}>{STATUS_LABEL[effectiveStatus(r, now)]}{r.status === "declined" && r.decline_reason ? `: ${r.decline_reason}` : ""}</Text>
          {effectiveStatus(r, now) === "pending" ? <Text variant="caption" testID={`request-until-${r.id}`}>{`Expires ${until(r)} if not answered`}</Text> : null}
          {effectiveStatus(r, now) === "pending" ? <Button label="Withdraw request" variant="quiet" busy={busy === r.id} disabled={!!busy} onPress={() => void withdraw(r)} testID={`request-withdraw-${r.id}`} /> : null}
        </View>
      </Card>
    ))}
    {problem ? <Text style={{ color: color.danger }} accessibilityRole="alert" testID="requests-problem">{problem}</Text> : null}
  </>;
}

export function CoachRequests({ data, sportName }: { data: Requests | undefined; sportName: (s: string) => string }) {
  const reload = useReload();
  const [busy, setBusy] = useState<string | null>(null);
  const [declining, setDeclining] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  if (!data?.available) return null;
  const now = Date.now();
  const waiting = data.toMe.filter((r) => effectiveStatus(r, now) === "pending");
  if (!waiting.length) return null;
  const decide = async (r: LessonRequest, accept: boolean, reason: string | null) => {
    setBusy(r.id); setProblem(null);
    const out = await decideRequest(r, accept, reason);
    setBusy(null); setDeclining(null);
    if (!out.ok) setProblem(out.text);
    await reload();
  };
  return <>
    <SectionTitle>{`Requests (${waiting.length})`}</SectionTitle>
    {waiting.map((r) => (
      <Card key={r.id}>
        <View testID={`coach-request-${r.id}`} style={{ gap: space.xs }}>
          <Text variant="label">{`${when(r)} · ${r.player_name}`}</Text>
          <Text variant="secondary">{what(r, sportName)}</Text>
          {r.note ? <Text>{`“${r.note}”`}</Text> : null}
          <Text variant="caption" testID={`coach-request-until-${r.id}`}>{`Answer by ${until(r)}, or it expires`}</Text>
          {declining === r.id ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }} accessibilityLabel={tr("Reason")}>
              {DECLINE_REASONS.map((x) => <Chip key={x} label={x} onPress={() => void decide(r, false, x)} disabled={!!busy} testID={`decline-reason-${x}`} />)}
              <Chip label="Back" onPress={() => setDeclining(null)} disabled={!!busy} />
            </View>
          ) : (
            <View style={{ flexDirection: "row", gap: space.sm }}>
              <View style={{ flex: 1 }}><Button label="Accept" busy={busy === r.id} disabled={!!busy} onPress={() => void decide(r, true, null)} testID={`request-accept-${r.id}`} /></View>
              <View style={{ flex: 1 }}><Button label="Decline" variant="secondary" disabled={!!busy} onPress={() => setDeclining(r.id)} testID={`request-decline-${r.id}`} /></View>
            </View>
          )}
        </View>
      </Card>
    ))}
    {problem ? <Text style={{ color: color.danger }} accessibilityRole="alert" testID="coach-requests-problem">{problem}</Text> : null}
  </>;
}
