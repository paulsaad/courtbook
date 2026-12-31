# MatchSlot brand asset inventory (native app; shared with the website)

The approved package is kept unchanged in `brand/approved/MatchSlot_Approved_Brand_Complete/` (24 files, Paul, 3 Dec 2026).
This is the one copy in the repository. The website (#190, Main) should use it rather than add a second copy.
Native exports are made only by `brand/exports.py`, using technical operations:
- copy;
- crop;
- pad with the image's own background colour;
- Lanczos resize;
- extraction of the icon's own background gradient (artwork left out, carried across by normalised convolution);
- colour-to-alpha of the artwork against that gradient (artwork pixels unchanged).

CI runs `python3 brand/exports.py --check`, which fails if any committed export differs from what the script makes.

The two `.txt` files were recorded from the project's text copy of the package. Their checksums are of that text and may differ in whitespace from the delivered files.

| Original | Intended use | Size | Format | SHA-256 (original) | Repository destination, final size and format, SHA-256 (final) | Conversion |
|---|---|---|---|---|---|---|
| `00_Reference_Sheet.png` | Reference only (gate refuses it as a platform asset) | 1440×1480 | PNG RGB, no alpha | `f8d86b95ddb06094d4eab643d954075c15590e0128586a3d0bc492953b3aba45` | — | — |
| `01_Master/MatchSlot_Master.png` | Master logo; Main (website, social) | 1254×1254 | PNG RGB, no alpha | `8e601756e3a326fc1835836bcc537473db1f5c701bfaea66c85cb852540c1a8a` | — | — |
| `02_iOS/MatchSlot_iOS.png` | App icon (iOS + Expo base icon); source of both Android adaptive layers | 1024×1024 | PNG RGB, no alpha | `456958bc2dfc9d8bc27d98492993bca54405066271e57432b3d38dcb3314159c` | `mobile/assets/icon.png` 1024×1024, PNG RGB, no alpha, sha256 `456958bc2dfc9d8bc27d98492993bca54405066271e57432b3d38dcb3314159c`<br>`mobile/assets/android-icon-foreground.png` 1024×1024, PNG RGBA, alpha, sha256 `e7dc146419a67ab20a99aaf7c0bb2ff005df12c3909833baa6a413eb309a8465`<br>`mobile/assets/android-adaptive-background.png` 1024×1024, PNG RGB, sha256 `3b435cd946c16e0de902a6f30616e12cddc266506c840ad6164b4979279f5694` | copy; foreground: colour-to-alpha against the extracted gradient + resize 0.536 onto 1024 transparent canvas; background: the extracted gradient resized so the original square fills the 72 dp visible area (683 px), margins continued smoothly |
| `03_Google_Play/MatchSlot_Google_Play_Visual.png` | Google Play 512 icon | 1254×1254 | PNG RGB, no alpha | `7011127ec4c805b30ac1478a3692c05af9ebbd0dd63fae862fd445ad9ead9666` | `brand/exports/google-play-icon-512.png` 512×512, PNG RGB, no alpha, sha256 `7261627ab005964109c205cdc3a341b21677e149bc127c18dc3164642e3e28b4` | resize 1254→512 (Lanczos) |
| `04_Android/MatchSlot_Circle_Preview.png` | Reference only (launcher look) | 436×447 | PNG RGB, no alpha | `ba8574fc4d14de03c1f321663779e1d9b1e4f992bfd18248fde81c8d39590f5e` | — | — |
| `04_Android/MatchSlot_Rounded_Square_Preview.png` | Reference only (launcher look) | 447×447 | PNG RGB, no alpha | `454c8fe27e356334888963f356ee5b1b52e3eabb2a3f2d52fa5f2c15a017f6d7` | — | — |
| `04_Android/Original_Approval_Board.png` | Reference only | 1448×1086 | PNG RGB, no alpha | `39369a7bfa9bb62006b0ebc9cbfca55ce91d6b8a02218dd587cc2d64b46e5fe4` | — | — |
| `05_Splash/MatchSlot_Splash.png` | Native splash | 1080×2400 | PNG RGB, no alpha | `b1a0011a8823e7dbcd5ecfb74e2e7d0932d026dc6f2216d28a3db98a8d90ff80` | `mobile/assets/splash-matchslot.png` 955×939, PNG RGB, no alpha, sha256 `f906d6a41fe3cdb28d5ddc479e748b5e63bd18e57fbee134c768717881f7c839`<br>`mobile/assets/splash-matchslot-android.png` 1696×1696, PNG RGB, no alpha, sha256 `f114569c0a953ea28440f79dfc4c8724440e1a5bf0edef9afff996345a5d4de7` | crop around composition (+48 px margin); padded square at native scale with its own background #002A1A |
| `06_Website/MatchSlot_Website_A.png` | Home header logo (app); website (Main) | 1000×260 | PNG RGB, no alpha | `e901cd27476c0a9b11340cb2cf6358aad7129781e321a998eb12f0cfc6a62b74` | `mobile/assets/brand/website-logo.png` 1000×260, PNG RGB, no alpha, sha256 `e901cd27476c0a9b11340cb2cf6358aad7129781e321a998eb12f0cfc6a62b74` | copy |
| `07_Compact/MatchSlot_Emblem.png` | Website, small spaces (Main) | 256×256 | PNG RGB, no alpha | `970ad062c86eabf99f39c9b096c492368dc0cc9f62cd953eeff71b4ff36ead22` | — | — |
| `07_Compact/MatchSlot_Wordmark.png` | Website, small spaces (Main) | 650×90 | PNG RGB, no alpha | `5c1bf1e62deaa69efa2f024e0edd919516f736fae3fc269191b245ab284d3290` | — | — |
| `08_Favicon/MatchSlot_Favicon_A.ico` | Website favicon (Main) | 64×64 | ICO RGBA, alpha | `45c6fca5b1cec524152b10491c3d6a98d8b773f3d734bd39198dad4d658386ce` | — | — |
| `08_Favicon/MatchSlot_Favicon_A_16.png` | Website favicon (Main) | 16×16 | PNG RGBA, alpha | `819da3f2532439bc4211f2426bb25a017d353b8f2b437d58333db7690a14c104` | — | — |
| `08_Favicon/MatchSlot_Favicon_A_32.png` | Website favicon (Main) | 32×32 | PNG RGBA, alpha | `744b549fa5c9f3a4a4a388874aee84639a07e61cfef272ee067273827c37af72` | — | — |
| `08_Favicon/MatchSlot_Favicon_A_48.png` | App's web build favicon; website (Main) | 48×48 | PNG RGBA, alpha | `e6d18999575f2a2e4facf7025fd71dd92f18eca75b4b3c19fd68234ac528925f` | `mobile/assets/favicon.png` 48×48, PNG RGBA, alpha, sha256 `e6d18999575f2a2e4facf7025fd71dd92f18eca75b4b3c19fd68234ac528925f` | copy |
| `08_Favicon/MatchSlot_Favicon_A_64.png` | Website favicon (Main) | 64×64 | PNG RGBA, alpha | `c027d3ff5d8f6d90a7c53045ad00b87efc37c43636caad4943566081680e0e57` | — | — |
| `08_Favicon/MatchSlot_Favicon_A_Approved.png` | Favicon master; PWA icons (Main) | 512×512 | PNG RGBA, alpha | `778bbf7f71365db257e778bd13321a7044ac503754f6f7b35c21ebb4b69aa5ca` | — | — |
| `08_Favicon/MatchSlot_Favicon_A_Approved_Preview.png` | Reference only | 800×410 | PNG RGB, no alpha | `36814bdbed8c7ef2a6440ad257c389cb0014808182e27715b92feebffcc675b8` | — | — |
| `09_Transparent/MatchSlot_Emerald_B.png` | Light surfaces: app sign-in; website (Main); the standalone emblem on light surfaces | 1254×1254 | PNG RGBA, alpha | `6a8530aec6cc46c1016fd781553b28f277f8f38a2385958c3ea06171623f0df6` | `mobile/assets/brand/logo-light.png` 512×512, PNG RGBA, alpha, sha256 `45cf174d78ef3a002d434b73a6a46e9abe8f5481167f9b125efd9490fb60b9c0`; `brand/exports/emblem-on-light.png` 1069×906, sha256 `06235053edea4b369f4d01890391327adc4153c2ef5b6ee100458ef8c2b02b53`; `mobile/assets/brand/emblem-on-light.png` 512×434, sha256 `a3a089bb9288b4d3cf638cc39d92a82695b7e3d15dab3a282a236f70bc826b28` | resize 1254→512 with alpha (Lanczos); emblem: crop above the lettering at native scale (canonical, website and apps), app copy resized to 512 (Lanczos) |
| `09_Transparent/MatchSlot_White_A.png` | Dark surfaces (website, Main); the standalone emblem on dark surfaces | 1254×1254 | PNG RGBA, alpha | `3803863dc110419e247c767eead3431eab7d1bf1cf422fdfccb9395a941464c4` | `brand/exports/emblem-on-dark.png` 1068×906, sha256 `cca582e3502a4019b86c9ba8709d7be197b874bb6b08de0e061ae2817cf6053b`; `mobile/assets/brand/emblem-on-dark.png`, sha256 `44dbe22cad43104c8bbae3af9ecc3add0d4a9ddb3a7ee6ea1d21046206c962d5` | emblem: crop above the lettering at native scale; app copy resized to 512 (Lanczos) |
| `09_Transparent/User_Approved_B_Reference.webp` | Reference only (approval of B) | 353×361 | WEBP RGB, no alpha | `95634aaac5abf37956dd3fbe98ba924e13904b750098089c6410dee5edf8f2ff` | — | — |
| `11_Social/MatchSlot_Profile_Square.png` | Social profile (Main); derived export, not separately visually approved | 1024×1024 | PNG RGB, no alpha | `b81b7756dd23f0f1642fbd43760462b500e89aa9dfde9e75148e5bde3934b96b` | — | — |
| `README.txt` | Package notes | — | text | `2341b83988b6dc629e94dfa88780dd97a5985a8136a7d2b405d3679c5364c635` | — | — |
| `10_Brand_Guidelines.txt` | Colours and type | — | text | `640364323e4e15f132fb22b56bb92b3428ab9364a65e04961217eb052cf27a07` | `mobile/lib/theme.ts` —, text, sha256 `84037dfa842a7c9163e7aeab1aa8a49a00b6cc8660884e14690615441359ef96` | values applied |

## Colours used in the app's native configuration

| Value | Source | Where |
|---|---|---|
| `#003922` | Mean colour of the iOS icon's outer 20 px ring | Android adaptive-icon background colour: fallback only (the background layer is the icon's own gradient) |
| `#002A1A` | Median background pixel of the approved splash | Splash background, iOS and Android |

Guideline values in `mobile/lib/theme.ts`:
- `#063D30` primary emerald;
- `#002A19` dark emerald;
- `#FF0000` signature red, for marks and large bold text only;
- `#CC0000`, a darkened signature red for small text and badge fills, for accessibility (≥ 4.5:1).
