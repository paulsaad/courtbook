# Screen gallery and screenshot infrastructure (0.8.0, Aux, 7 Dec)

Two kinds of image, never confused:

| | Web previews (`shoot.mjs`) | Device captures (`maestro/store-scenes.yaml`) |
|---|---|---|
| Source | web build of the app (`build-web.sh`) on the LOCAL test API and journey dataset | staging test build on a simulator or phone |
| Use | review every scene and state at every size, quickly, any time | the only images that may go to the App Store or Google Play |
| Status | runs here: 15 scenes × 4 sizes = 60 previews | written, **not executed** (no simulator in this environment) |

Scenes, accounts and sizes: `scenes.mjs` (★ = store candidate). Naming: `<device>/<NN-scene>@<px-w>x<px-h>.png`. Sizes:
- App Store: iPhone 6.9" 1320×2868 and 6.5" 1284×2778. Verify the current rule in App Store Connect before uploading.
- Google Play phone: 1080×2160. Play requires the longest side to be at most twice the shortest.
- Small phone 640×1136 is for review only.

Run (from `mobile/`):
```
bash e2e/db/build.sh 0126 && for f in e2e/journeys/seed.sql e2e/journeys/seed-games.sql; do sudo -u postgres psql -q -d courtbook_api -f $f; done
bash e2e/screens/build-web.sh
CHROME=/usr/bin/google-chrome node e2e/screens/shoot.mjs        # out/index.html = contact sheet
```

The web previews are not representative in these ways:
- web fonts instead of the system fonts;
- no Dynamic Type;
- no native status bar or safe areas;
- no native photo picker.

The preview copy switches game actions and chat on, as the staging and live builds have them.

Guarantees:
- The app folder and its `node_modules` are never changed. The build runs in `/tmp/shots-app` and the tools live in `/tmp/rnw`.
- Every request goes to the local API, which is checked before any request is made.
- Tokens are minted per run from the local test secret.
- Nothing is uploaded.

Store selection is Paul's decision, after an independent visual review of the device captures.
