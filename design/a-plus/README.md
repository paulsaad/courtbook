# MatchSlot 0.9.0 — Direction A+ (visual proposal, 13 Dec 2026)

**Not integrated.** Browser-rendered HTML prototypes and the shared visual specification, for Paul's approval of the
screenshots. Nothing here is imported by the website or the app.

- `kit.py` design tokens, icons (Phosphor 2.1, MIT, read from `@phosphor-icons/core`), the in-house sports set, components
- `screens.py` player screens (EN and AR), `web.py` website and club administration, `ds.py` design-system and icon boards
- `build.py` → `out/html`, `render.mjs` → `out/png` (Chrome via playwright-core), `pdf.py` + `topdf.mjs` → the PDF and ZIP
- `docs/MATCHI-STUDY-A-PLUS.md` WS1 study (MATCHi as a quality reference, not a template)
- `assets/emblem-light.png` = `public/brand/matchslot-emblem-light.png` (sha256 06235053…, unaltered); `logo-emerald.png`
  = the approved transparent logo B
- `fonts/` Inter and Noto Sans Arabic (SIL Open Font License 1.1, from @fontsource-variable)

Needs: `npm i @phosphor-icons/core` in /tmp/icons, playwright-core in /tmp/pwdeps, Chrome. All data synthetic.
