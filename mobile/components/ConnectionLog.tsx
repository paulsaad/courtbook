import { useEffect, useState } from "react";
import { Text } from "./Text";
import { View } from "react-native";
import { connectivity } from "../lib/connectivityLive";
import type { ConnDiagnostics, ConnEvent } from "../lib/connectivity";

/**
 * Test builds only (Profile → Test tools): the connection log, to read on the phone or screenshot when "You're offline"
 * or slow loading comes back (iPhone 11, 5 Dec). Times and yes/no answers only; nothing about the account or requests.
 */
export function describeEvent(e: ConnEvent, now: number): string {
  const ago = `${Math.max(0, Math.round((now - e.at) / 1000))} s ago`;
  const yn = (v: boolean | null | undefined) => (v === true ? "yes" : v === false ? "no" : "unknown");
  switch (e.ev) {
    case "foreground": return `${ago}: app came to the front`;
    case "report": return `${ago}: phone says connected ${yn(e.connected)}, server reachable ${yn(e.reachable)}`;
    case "shown": return `${ago}: shown ${e.online ? "online" : "OFFLINE"}`;
    case "server-recovered": return `${ago}: our server answered, so shown online again`;
    case "server-failed": return `${ago}: a request got no answer`;
  }
}

export function ConnectionLog({ read = () => connectivity.diagnostics(), now = () => Date.now() }: { read?: () => ConnDiagnostics; now?: () => number }) {
  const [d, setD] = useState(read);
  const [t, setT] = useState(now);
  useEffect(() => { const id = setInterval(() => { setD(read()); setT(now()); }, 2000); return () => clearInterval(id); }, [read, now]);
  const last = d.lastServerAnswerAt == null ? "never" : `${Math.round((t - d.lastServerAnswerAt) / 1000)} s ago`;
  return (
    <View testID="connection-log" style={{ gap: 2 }}>
      <Text variant="label">Connection log</Text>
      <Text variant="caption">{`Shown ${d.shownOnline ? "online" : "OFFLINE"} · safeguards ${d.strictOnline ? "online" : "offline"} · server answers ${d.serverAnswers} (last ${last}) · no answer ${d.serverFailures}`}</Text>
      {[...d.events].reverse().slice(0, 15).map((e, i) => <Text key={`${e.at}-${i}`} variant="caption">{describeEvent(e, t)}</Text>)}
    </View>
  );
}
