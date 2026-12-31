"use client";

import { useEffect } from "react";
import { reportBoundary } from "@/lib/report";

/** Last resort when even the page frame could not load (W1, audit B2). Plain markup: the app's styles may be missing. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => reportBoundary(error), [error]);
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", margin: 0, padding: "64px 24px", textAlign: "center", color: "#0f1512", background: "#f7f8f5" }}>
        <h1 style={{ fontSize: 20 }}>Couldn&apos;t load MatchSlot</h1>
        <p style={{ color: "#6b7270" }}>Check your connection and try again.</p>
        <button type="button" onClick={() => reset()}
          style={{ minHeight: 44, padding: "12px 20px", borderRadius: 12, border: 0, background: "#063d30", color: "#fff", fontSize: 16 }}>Try again</button>
      </body>
    </html>
  );
}
