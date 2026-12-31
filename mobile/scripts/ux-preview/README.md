# UX preview harness (local only, not CI)

Renders real app screens with react-native-web into jsdom (fixtures in `fixtures.ts`, no network), then screenshots
them in Chrome at phone sizes. Used for the UX simplification evidence (before/after, English/Arabic).

    npm install --no-save react-native-web@^0.21     # never saved: package.json and the lock stay unchanged
    UX_LANG=en UX_TAG=after npx jest --config scripts/ux-preview/jest.config.js
    python3 scripts/ux-preview/shot.py /tmp/ux/home-after-en.html /tmp/ux/home-after-en.png 384 854 [full]

Limits: web layout, not the phone's. Fonts and artwork are the app's own; native-only parts (map, camera, haptics)
are stubbed. In Arabic, row order follows `dir="rtl"`, but absolute left/right offsets are not mirrored as on the phone.
