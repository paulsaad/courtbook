# Native dependency audit (I35; 7 Dec 2026, Aux)

**Source:** `npm audit --json` in `mobile/` on candidate 4. Nothing was changed: no `npm audit fix` and no forced upgrades.

**Totals:** 24 moderate, 0 high, 0 critical, out of 1,233 packages. The count was 22 overnight. The 2 added findings are `jest-expo` and `@react-native/jest-preset`, the same glob/minimatch chain through a newer advisory range.

## Root advisories (5); every other finding is a package that depends on one of these

| Advisory | Package and range | Problem | Who loads it here | When it runs | Reachable by untrusted input? |
|---|---|---|---|---|---|
| GHSA-3g3m-2fjr-6pw4 | glob ≥9 <13.0.7 | an AbortSignal timeout does not stop the traversal | jest (`@jest/core`, `test-exclude`), `jest-expo` | tests on the developer machine and in CI | No: patterns come from our own config |
| GHSA-qxr8-q827-836c | glob 13.0.5–14.0.5 | `ignore` patterns skip the brace-expansion limit (DoS) | `@sentry/bundler-plugins` (source maps at build) | EAS build or local export | No: patterns are fixed in Sentry's plugin |
| GHSA-c6wh-w8c3-cv3g | glob ≤14.0.5 | an absolute `ignore` is bypassed when the root contains braces | same as above | build | No: our paths have no braces (checked: `mobile/` tree) |
| GHSA-g3hv-75wg-m249 | minimatch 7–11.0.0 | DoS through globpart amplification | `@expo/fingerprint`, jest's glob | fingerprint (CI and EAS), tests | No: fingerprint patterns are Expo's and ours |
| GHSA-c859-jr93-m5j4 | minimatch 7.4–11.0.7 | `escape()` output can match more or less than the literal | same | same | No: we never call `escape()` on user text |

**Runtime:**
- None of these packages is in the app bundle (`check-release-excludes` inspects the exported bundles).
- None of them runs on a player's phone or on the server.

**Build-tool risk is not zero.**
- A crafted pattern or path could slow or mislead a build, but only if an attacker can already change our repository or CI configuration. At that point they could do far worse.
- The impact is limited to build or test time. The output cannot be poisoned through these advisories: none of them is a code-execution or path-write issue.

## Remediation options

| Option | What | Risk | Recommendation |
|---|---|---|---|
| A. What `npm audit` suggests | expo 52, @sentry/react-native 8.20, jest-expo 56 | **downgrades** across majors. That would break the SDK 58 app | **Reject** |
| B. `overrides` to glob 14.0.8 and minimatch 11.0.10 | forces the fixed versions on every consumer | consumers written for glob 10 and 13 (jest's `test-exclude`, Sentry) cross a major version; behaviour risk in coverage and source-map upload just before release | **Defer** to after 0.8.0, then trial on a branch with the full suite, `check-release-excludes` and one EAS staging build |
| C. Wait for the upstream bumps | Expo SDK patch, Sentry 11.x, jest 30.5 / jest-expo 58.x within SDK 58 | none | **Accept now**, and re-audit at each SDK patch |

**Decision proposed:**
- **Accept for 0.8.0.** The advisories are moderate, limited to build and test, and not reachable by untrusted input.
- Re-audit monthly and at every Expo patch.
- Plan option B after launch.
- Never run an unreviewed forced upgrade on the release line.

## Other dependency notes
- `expo-dev-client`, `expo-dev-menu` and `react-native-flipper` are absent from the dependencies. The release doctor checks this.
- The app embeds no service-role key or other privileged credential (security review, `docs/native/SECURITY.md`).
