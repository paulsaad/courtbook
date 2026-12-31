import { useEffect, useState } from "react";
import { askForPushAtMoment, dismissPushExplainer, pushExplainerDue } from "../lib/push/prompt";
import { PushExplainerCard } from "./PushExplainerCard";

/**
 * 13 Dec: the one card before the system's notification question, at a meaningful moment (lib/push/prompt.ts). Renders
 * nothing unless push is on and the phone has not answered yet; after either button it goes away.
 */
export function PushExplainer({ when }: { when: boolean }) {
  const [due, setDue] = useState(false);
  useEffect(() => {
    let live = true;
    if (when) void pushExplainerDue().then((d) => { if (live) setDue(d); });
    return () => { live = false; };
  }, [when]);
  if (!when || !due) return null;
  return <PushExplainerCard onEnable={() => { setDue(false); void askForPushAtMoment(); }} onLater={() => { setDue(false); void dismissPushExplainer(); }} />;
}
