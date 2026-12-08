import { deviceTimeZone, updatedPhrase } from "./timeLabels";

/**
 * What the availability screen may say about how fresh its times are.
 *
 * `lastSuccessAt` must be the time of the last SUCCESSFUL fetch (React Query's dataUpdatedAt,
 * which a failed refetch does not move). The words never claim more than that: a time shown as
 * free was free when it was read, and only the server decides at the moment of reserving.
 *
 * Offline nothing can be refreshed, so it never shows the green "Checked …": it says the phone is
 * offline and when the times were read, in the neutral tone.
 */
export type Freshness = { text: string; tone: "ok" | "stale" | "checking" | "failed" };

export function describeFreshness(o: {
  lastSuccessAt: number; // ms epoch, 0 = never loaded
  now: number;
  fetching: boolean;
  failedSinceSuccess: boolean;
  offline?: boolean;
  /** the phone's zone (lib/timeLabels deviceTimeZone); a clock is shown in Beirut time, labelled when it differs */
  deviceTz?: string;
}): Freshness {
  const when = updatedPhrase(o.lastSuccessAt, o.now, o.deviceTz ?? deviceTimeZone());
  if (o.offline) {
    return o.lastSuccessAt === 0
      ? { text: "Offline · times not loaded", tone: "failed" }
      : { text: `Offline · times updated ${when}`, tone: "stale" };
  }
  if (o.lastSuccessAt === 0) return { text: o.fetching ? "Checking times…" : "Times not loaded", tone: o.fetching ? "checking" : "failed" };
  const age = Math.max(0, o.now - o.lastSuccessAt);
  if (o.failedSinceSuccess) return { text: `Couldn't refresh · times updated ${when}`, tone: "failed" };
  if (o.fetching) return { text: "Checking for changes…", tone: "checking" };
  if (age < 15_000) return { text: "Checked just now", tone: "ok" };
  if (age < 60_000) return { text: `Checked ${Math.round(age / 1000)} s ago`, tone: "ok" };
  if (age < 5 * 60_000) return { text: `Checked ${Math.floor(age / 60_000)} min ago`, tone: "ok" };
  return { text: `Times updated ${when} · pull to refresh`, tone: "stale" };
}

