# Android notification icon: three alternatives (WS10, overnight 7→8 Dec). Not approved; nothing activated

These are **notification-only** small icons: white on transparent, 96×96 (xxxhdpi of the 24 dp small icon). Android draws only their alpha, tinted by the system. The app icon, the approved logo, the athletes and the clock geometry are unchanged. `mobile/assets/notification-icon.png` is still A (#302) until Paul decides.

| Option | Source | At 24 px (real status-bar size) |
|---|---|---|
| A `A_302_96.png` | #302: the whole emblem (athletes, clock, flame, arc) | The athletes and ticks merge into a grey blob; not recognisable |
| B `B_flame_96.png` | The flame, extracted from `01_Master/MatchSlot_Master.png` (warm pixels of the flame only); its cut base closed in its own width; smoothed | Recognisable as a flame; but a flame is a common "hot/trending" symbol, weak as MatchSlot's own |
| C `C_clock_96.png` | The clock ring and its red time-slot wedge (±38° around 12 o'clock, as in the approved emblem), as two solid shapes; ticks and hub dropped (at 24 px they vanish, or read as a face) | Clear on light and dark: a ring with a slot. It carries the product's idea ("a slot of time") |

**Recommendation: C.**
- Two solid shapes with 2.5 px strokes at 24 px survive the system tint, small sizes and both themes.
- It is derived from the approved clock element, not a new mark.
- It is unlikely to be confused with another app's flame.

**Decision needed (Paul):** A, B or C. Activation copies the chosen file to `mobile/assets/notification-icon.png`. It ships only with a native build (notification icons are native resources; an OTA update cannot change it).

**Previews:** `notification-icon-alternatives-ABC.png`, made with `render_sheet.py`. It shows the status bar (dark, light) at 24 px and 72 px, and the notification drawer (light, dark) with the app's accent tint.
