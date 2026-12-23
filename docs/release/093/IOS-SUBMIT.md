# iOS upload to TestFlight: the working method (Paul's decision, 23 Dec 2026)

**Use this for every iOS release.** The interactive Apple-ID login in `eas submit` failed twice on 23 Dec (eas-cli:
"The first argument must be of type string or an instance of Buffer… Received undefined"). The non-interactive upload
with an App Store Connect API key worked first time.

| Fact | Value |
|---|---|
| App | MatchSlot: Book Courts & Play, bundle `app.matchslot.mobile`, team 28GH75WDR6 |
| Apple app ID (`ascAppId`) | **6849520164** (App Store Connect → App Information → Apple ID) |
| Key | the existing App Store Connect API key, **Developer** role (upload only). Its `.p8` stays on Paul's PC, outside any repository; Key ID and Issuer ID are typed per session |
| First success | c6 iOS build `54b9f3e0-fd5e-4cdf-b68d-1035dd5c0c0a` → EAS submission `137f17d1-7f5f-4ec5-a522-7a78a2a89790`, 23 Dec 2026 |

## Rules
- Only a build that Aux has verified and Paul has given an upload GO for, named by its EAS build id (`--id`). Never "pick from a list".
- `--non-interactive` always: EAS stops instead of asking for an Apple login or creating keys, certificates or profiles.
- The submit profile is added locally for the session and removed afterwards; nothing is committed. (A committed
  submit profile with `ascAppId` 6849520164 can be proposed for a future candidate; it changes no binary.)
- New keys, key revocation, certificates, profiles: never in this flow; each needs Paul's approval.
- TestFlight internal first; external testers and App Review are separate GOs.

## Steps (Windows PowerShell)
```powershell
cd $HOME\CourtBook-iOS-signing\mobile
git fetch
git checkout <verified release commit>
git status --short                          # prints nothing
npx eas-cli@latest whoami                   # paulsaad

$env:ASC_APP_ID    = "6849520164"
$env:ASC_KEY_ID    = "<Key ID>"
$env:ASC_ISSUER_ID = "<Issuer ID>"
$env:ASC_KEY_PATH  = "<full path to AuthKey_<Key ID>.p8, outside the repository>"
$env:EAS_BUILD_PROFILE = "closedtest"       # or the release's profile

node "$HOME\matchslot-submit-profile.js"    # helper from the 23 Dec instructions; adds submit.closedtest.ios locally
git diff --stat                             # only eas.json

npx eas-cli@latest submit --platform ios --profile closedtest --id <verified EAS build id> --non-interactive
# expect: "Submitted your app to Apple App Store Connect!"

git checkout -- eas.json
git status --short                          # prints nothing
Remove-Item Env:ASC_KEY_PATH, Env:ASC_KEY_ID, Env:ASC_ISSUER_ID, Env:ASC_APP_ID
npx eas-cli@latest logout
```
Then App Store Connect → TestFlight: the build appears after processing (10–15 min); internal group `Owner`.

## The helper (create once, outside the repository)
It checks the app ID (9–10 digits), Key ID (10 characters), Issuer ID (UUID) and that the key file exists, writes the
local submit profile, and never prints the key path.
```powershell
@'
const fs = require("fs");
const id = process.env.ASC_APP_ID || "";
if (!/^\d{9,10}$/.test(id)) { console.error("ASC_APP_ID must be the 9-10 digit Apple ID"); process.exit(1); }
const ios = { ascAppId: id };
const p = process.env.ASC_KEY_PATH;
if (p) {
  if (!fs.existsSync(p)) { console.error("Key file not found: " + p); process.exit(1); }
  if (!/^[A-Z0-9]{10}$/.test(process.env.ASC_KEY_ID || "")) { console.error("ASC_KEY_ID must be 10 characters"); process.exit(1); }
  if (!/^[0-9a-f-]{36}$/i.test(process.env.ASC_ISSUER_ID || "")) { console.error("ASC_ISSUER_ID must be the issuer UUID"); process.exit(1); }
  Object.assign(ios, { ascApiKeyPath: p, ascApiKeyId: process.env.ASC_KEY_ID, ascApiKeyIssuerId: process.env.ASC_ISSUER_ID });
}
const j = JSON.parse(fs.readFileSync("eas.json", "utf8"));
j.submit = j.submit || {};
j.submit.closedtest = { ios };
fs.writeFileSync("eas.json", JSON.stringify(j, null, 2) + "\n");
console.log("submit.closedtest.ios =", JSON.stringify({ ...ios, ascApiKeyPath: p ? "(set)" : undefined }));
'@ | Set-Content -Encoding UTF8 "$HOME\matchslot-submit-profile.js"
```
