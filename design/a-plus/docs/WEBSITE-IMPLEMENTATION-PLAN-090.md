# Direction A+ on the website: implementation plan (after Paul's explicit approval only)

**Gate:** nothing starts before Paul approves the revision-2 screenshots and the limited amendment. Work goes on
`web/090-a-plus` from the then-current integrated tree, never on a preserved revision.

## Order (purely visual commits separate from the two functional ones)
1. **Tokens** (`src/app/globals.css` @theme): the values in SHARED-VISUAL-SPEC §1–3. One commit; the contrast tests
   (`src/app/contrast.test.ts`) updated to the new pairs.
2. **Icons:** `@phosphor-icons/react` (MIT, per-icon imports) replaces `src/components/Icons.tsx` drawings one meaning at
   a time; the sports set from the shared SVG source.
3. **Shell:** `TabBar.tsx` (filled emerald active icon, the red bar removed at lines 128/182, badge #D9252A 11 px), `Brand.tsx`
   (64/24/12 lockup), `WorkNav.tsx`, desktop top bar.
4. **Components:** `Ticket.tsx` (stub + notches), slots, date strip, pills, cards vs divider lists, empty/loading/error,
   avatars (initials default), club logos with monogram.
5. **Screens**, in this order: Home (signed in/out) → Courts → Club availability and information → Booking review and
   confirmation → My bookings → Games and game detail → Coaches → Profile → Notifications → Messages and chat →
   public pages → club administration (overview, reception/desk, staff calendar, courts and hours, coaches, money and
   closing, settings). No control is removed; administrative density kept.
6. **Functional, separate commits:** (a) club logos on the website's discovery, club page and bookings (parity with the
   app's P11, existing `club_media` read); (b) 7 files with text below 12 px raised to the floor.

## Tests
- Existing suites stay green (vitest, e2e journeys incl. `coach_contact`, stage-compat by design only).
- New: a token test (no text below 12 px class in `src/`, no `signature` on the tab bar), a lockup size test, a price
  wording test bound to `lib/fees.ts`.
- Screenshot pass at 360, 390, 414 and 768 wide and 1440 desktop; 135 % text; long names; no photo/no logo; empty;
  error; keyboard open (chat, sign-in code, booking notes).
- Contract checks: no change to any RPC call, argument or answer handling (diff review limited to classNames/markup).

## Estimate
About 4 working days for the website, in parallel with Aux's app work; then one joint screenshot review.
