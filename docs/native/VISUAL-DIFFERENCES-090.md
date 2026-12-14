# Website vs phone: visual difference register (0.9.0, 15 Dec)

Compared: the app at `aux/090-final-day` and Main's website at `prep/090-final-5` `5c2a0523` (A+ #470 + polish #475).
Rows marked "as the shared A+ spec" were compared against the specification, not re-measured on the website today.
Rule (Paul, 15 Dec, WS10–WS11): Direction A+ is accepted; no redesign; shared tokens are changed only together;
platform-specific differences are allowed when they are optical, not semantic.

| Item | Website | Phone | Verdict |
|---|---|---|---|
| Page ground, ink, dark emerald | `#F0F3F2`, `#141E19`, `#002A19` | same values (`lib/theme.ts`) | same |
| Typeface | Inter (variable) | Inter (static weights) | same face |
| Interface icons | Phosphor shapes drawn inline (`src/components/Icons.tsx`) | `phosphor-react-native` 3.0.6 | same family |
| Sport marks | custom marks | custom marks | same |
| Logo and slogan | emblem 64 px **high** beside the wordmark | emblem 64 pt **wide** (54 high: the artwork's proportion), MatchSlot 24, FIND • BOOK • PLAY 12, fixed size at any text scale | **keep both** (Paul, WS11: optical consistency, original proportions; the compact phone header stays) |
| Booking ticket | emerald stub, notches 22 px | emerald stub, notches **14 pt** | **keep 14 pt** on the phone (Paul, WS11); the notch scales with the smaller stub |
| Date strip | as the shared A+ spec (not re-measured today) | day chips, "Today" with a red dot | same meaning |
| Availability | as the shared A+ spec | Free / Not free ("Not free" never says why to players) | same |
| Club cards | as the shared A+ spec | same | same |
| Coach cards | as the shared A+ spec | same; two-letter initials (Arabic names keep their own letters) | same |
| Player avatar | one avatar, initials fallback (uploads off server-side) | same; "Profile photos are not available yet." | same |
| Notifications | as the shared A+ spec | bell and messages icons in the Home corner, counts in red | same meaning |
| Staff workspace | as the shared A+ spec | dark emerald header (kept, WS10) | same |
| Closure in the calendar | "Remove block" on the closure | chevron on the closure → details screen → Reopen with confirmation (15 Dec, WS6) | phone needs the extra step on a small target; same server call |

Nothing in this register needs a token change or blocks the release.
