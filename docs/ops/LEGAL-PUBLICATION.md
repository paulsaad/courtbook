# Publishing the legal texts (prepared; the wording is approved by Paul, 30 Dec)

| Text | Where | When | GO |
|---|---|---|---|
| Privacy policy with L-101 (waiting lesson requests close when deletion is asked for; "24 hours") | matchslot.app today, branch `legal-web` ← `prep/141-legal-l101-final` | any time | `GO AUTH-LEGAL-WEB L-101` |
| The same, plus the deletion page's paragraph on the 24-hour process | the new website, in the launch commit | with it, LAUNCH-DAY B10 and B19 | the launch's own |

The deletion page's new paragraph describes what the 1.0.0 app and new website do, so it appears with them, not before.
Before publishing: `LEGAL_UPDATED` in `src/lib/legal.ts` is that day's date, on both. Set to 30 December 2026.
After: open /privacy, /terms, /delete-account and the Arabic pages; the date is right; no "Draft".
Back: the previous deployment of `matchslot-legal` (Vercel → Deployments → Instant Rollback).
