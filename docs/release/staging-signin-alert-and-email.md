# Staging: sign-in alert (Sentry N1) and MatchSlot sign-in emails

**Status (4 Dec, done by Paul on staging):**
- **N1** is created and enabled; a test notification was received.
- **Both MatchSlot Staging templates** are installed and tested; the originals are backed up.

The configuration as recorded is in "Recorded 4 Dec" in each part. Still to do: the synthetic positive and negative check of N1 (Part 1), which does not touch sign-in. Production (R5) is unchanged.

**Editorial rule (Paul, 4 Dec):** no em dashes in customer-facing text, emails included.

---

## Part 1: the staging sign-in alert (Sentry rule N1)

**What it catches.** Sometimes the website asks Supabase to send a sign-in code and Supabase answers with a server error (5xx). That happens when the email provider refuses the message: an SMTP failure, or the Resend daily cap. The website then reports one event:
- message `auth: sign-in code could not be sent`;
- tags `area=auth`, `code`, `status`;
- no address, no name.

A rate limit (429) is not reported: it is the normal "wait before asking again". A bounce after Resend has accepted the message is not visible here either.

**Recorded 4 Dec (Paul):**
- `NEXT_PUBLIC_SENTRY_DSN` exists on courtbook-staging;
- rule `N1 Sign-in code not sent (staging)` created and enabled;
- exact message filter;
- direct notification to Paul as member;
- 30-minute action interval;
- test notification received.

The steps below are kept as the record of what was configured.

**Before creating it (read only, 2 minutes)**
1. Vercel → project **courtbook-staging** → Settings → Environment Variables. Confirm that a variable named `NEXT_PUBLIC_SENTRY_DSN` exists for Preview. Look at the name only; don't open the value. Without it, staging sends nothing and N1 can never fire. Tell me if it's missing.
2. Supabase → project `pwznauyioqykdwodwpvx` → Authentication → Rate Limits. Note "emails sent per hour" (with custom SMTP Supabase uses its own default; tell me the number).
3. Resend → Settings → Billing or Usage. Note the plan's daily email limit.

**The exact rule**

| Field | Value |
|---|---|
| Type | Issue alert ("Issues"), project **courtbook-web** |
| Environment | **staging** |
| When (trigger) | **A new event is captured** |
| If (filter) | **The event's message value equals** `auth: sign-in code could not be sent` (exactly, no quotes) |
| Then (action) | **Send a notification to** Member → Paul (email) |
| Action interval | **30 minutes** |
| Name | `N1 Sign-in code not sent (staging)` |

**Step by step (Paul, after GO)**
1. sentry.io → your organisation → **Alerts** (left menu) → **Create Alert**.
2. Choose **Issues** (an issue alert, not a metric alert) → **Set Conditions**.
3. **Project:** courtbook-web. **Environment:** staging.
4. Under **WHEN**, pick "A new event is captured".
5. Under **IF**, add the filter "The event's message value…". Choose **equals** and paste: `auth: sign-in code could not be sent`
6. Under **THEN**, add "Send a notification to…", choose **Member**, then **Paul**.
7. **Action interval:** 30 minutes.
8. **Rule name:** `N1 Sign-in code not sent (staging)`. Then **Save Rule**.
9. On the saved rule, click **Send Test Notification**. You should get one email, "… Test Issue", which proves delivery.
   - Leave that test issue as it is. I resolve the test issue only with your permission, as on 30 Nov.

If your Sentry shows a different screen (Sentry sometimes renames these menus), stop at step 2 and send me a screenshot.

**Synthetic verification (prepared 4 Dec; run when Paul chooses): `docs/release/sentry-n1-synthetic.sh`**

It sends events **straight to Sentry's ingest endpoint** with the project's public client key (DSN). It never calls the website, Supabase or the email service, so **sign-in is not touched and no code email is sent**.
- Every event carries `test=synthetic`, `code=test`, `area=auth`, and no user, address or name.
- The DSN goes in only through the Terminal environment; the script never prints it.

Steps:
1. Sentry → Settings → Projects → courtbook-web → **Client Keys** → copy the DSN.
2. In Terminal, in the repository folder, run `export SENTRY_DSN='<paste>'`. The key is public, but don't paste it into chat.
3. **Negative:** run `bash docs/release/sentry-n1-synthetic.sh negative`. It sends two events:
   - another auth message (`…could not be checked`), environment staging;
   - the exact N1 message, environment `synthetic-negative` (not staging).
   Expect `HTTP 200` twice, then **no N1 email** within 5 minutes. Both events appear in Sentry → Issues (all environments).
4. **Positive** (at least 5 minutes later): run `bash docs/release/sentry-n1-synthetic.sh positive`. It sends the exact N1 message, environment staging. Expect **one** N1 email within about 5 minutes.
5. **Throttle (optional):** run `positive` again within 30 minutes. Expect **no second email**.
6. Leave the synthetic issues as they are; they are resolved only with Paul's permission.

The script was tested here against a stand-in for Sentry: it builds valid envelopes and refuses a missing or non-sentry.io DSN. It was not sent to the real Sentry (no DSN here).

**Run on 4 Dec (authorized by Paul).**
- **How:** sent from the staging website's own page in the Claude desktop app's browser pane. The page's Sentry client supplied the public DSN (project 4512475885011024, ingest host `o4512435376160768.ingest.de.sentry.io`, environment staging), so the key was never copied anywhere. Same envelopes as the script.
- **Untouched:** no Supabase or website endpoint was called, no sign-in or email code was triggered, and no issue was resolved.

| Event | Sent (UTC) | Event id | Sentry answer | Expected | Observed |
|---|---|---|---|---|---|
| Negative 1: "auth: sign-in code could not be checked", env staging | 11:45:30 | `bf5c458c…` | 200 | no N1 email | **none** (inbox checked at 11:51, 6 min later) |
| Negative 2: the N1 message, env `synthetic-negative` | 11:45:31 | `49e4e133…` | 200 | no N1 email | **none** |
| Positive: the N1 message, env staging | 11:51:32 | `85f41f22…` | 200 | one N1 email | **one** email at 11:53:40 (2 min 8 s), "COURTBOOK-WEB-P - auth: sign-in code could not be sent", `alert_rule_id=1572511`, environment staging, tags `test=synthetic`, `code=test`, `area=auth` |

**Result: N1 fires on its exact message in staging, and not on a different message or a different environment.**
- Not tested (not authorized): the 30-minute throttle.
- The synthetic issues are left unresolved for Paul.

**Undo:** Sentry → Alerts → the rule → Delete (or Disable).

---

## Part 2: the MatchSlot Staging sign-in emails

**Recorded 4 Dec (Paul, staging):**
- Supabase email rate limit **30 per hour**, minimum interval **60 seconds**;
- Email OTP Expiration **3600 s** (so "1 hour" in the text is right), OTP length **6 digits**;
- Resend Free plan: **100 emails per day, 3,000 per month**;
- both templates installed and tested; the originals backed up.

Paul removed the em dashes from the introductions and the Confirm signup subject. **The repository files now match the installed text exactly.**

**Capacity:**
- Staging can send at most 30 code emails an hour and 100 a day, shared by every tester. When the cap is reached, sign-in by email code stops working, and N1 is what reports it (5xx from the provider).
- Before production, the live sending limits need their own decision (R5); 100 a day does not fit a public launch.

**What changes.** Only the subject and the visible text and design of the two templates sign-in uses: Magic Link and Confirm signup.

**What stays exactly the same**
- **The authentication mechanism:** an email code (OTP). No link.
- **Placeholders:** `{{ .Token }}` (the code) and `{{ .Email }}` only. There is no `ConfirmationURL`, `TokenHash`, `SiteURL` or `RedirectTo`, not even in a comment: Supabase fills those in anywhere.
- **Expiry:** the text says **1 hour**. Supabase decides the real expiry (Email OTP Expiration). The sentence must match it, so check it first (step 1 below).
- **Sender:** `noreply@mail.matchslot.app`, "MatchSlot Staging", as configured today.

**Subjects**

| Template | Subject |
|---|---|
| Magic Link | `Your MatchSlot Staging sign-in code` |
| Confirm signup | `Welcome to MatchSlot Staging: your sign-in code` |

**Previews** (rendered from the exact files, with a sample code and address): `docs/release/email/previews/`, phone and desktop.

**Magic Link body** (`docs/release/email/staging-magic-link.html`):

```html
<!-- MatchSlot Staging sign-in email: code only. Never add a sign-in link variable here, not even in a comment: Supabase fills it in. -->
<div style="margin:0;padding:24px 12px;background:#F7F8F5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#0F1512;">
  <div style="max-width:440px;margin:0 auto;background:#FFFFFF;border:1px solid #DCE3DE;border-radius:16px;overflow:hidden;">
    <div style="height:4px;background:#FF0000;"></div>
    <div style="background:#063D30;padding:18px 24px;">
      <span style="font-size:20px;font-weight:800;letter-spacing:0.5px;color:#FFFFFF;">MATCHSLOT STAGING</span>
    </div>
    <div style="padding:24px;">
      <h1 style="margin:0 0 12px;font-size:20px;line-height:1.3;color:#0F1512;">Your sign-in code</h1>
      <p style="margin:0 0 16px;font-size:16px;line-height:1.5;color:#0F1512;">Enter this code in the MatchSlot Staging app or website to sign in to {{ .Email }}:</p>
      <p style="margin:0 0 16px;padding:14px 0;text-align:center;font-size:32px;font-weight:800;letter-spacing:6px;color:#063D30;background:#E3EFE8;border-radius:12px;font-family:'SF Mono',Menlo,Consolas,monospace;">{{ .Token }}</p>
      <p style="margin:0 0 16px;font-size:15px;line-height:1.5;color:#4A5450;">The code expires in 1 hour and works once. Asked for a new one? Only the latest code works.</p>
      <p style="margin:0;font-size:15px;line-height:1.5;color:#4A5450;">If you didn't ask for this code, you can ignore this email. MatchSlot will never ask you for this code.</p>
    </div>
    <div style="padding:16px 24px;border-top:1px solid #DCE3DE;font-size:13px;line-height:1.5;color:#4A5450;">
      MatchSlot Staging · test environment, not the real service · support@matchslot.app
    </div>
  </div>
</div>
```

**Confirm signup body** (`docs/release/email/staging-confirm-signup.html`):

```html
<!-- MatchSlot Staging sign-up email: code only. Never add a sign-in link variable here, not even in a comment: Supabase fills it in. -->
<div style="margin:0;padding:24px 12px;background:#F7F8F5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#0F1512;">
  <div style="max-width:440px;margin:0 auto;background:#FFFFFF;border:1px solid #DCE3DE;border-radius:16px;overflow:hidden;">
    <div style="height:4px;background:#FF0000;"></div>
    <div style="background:#063D30;padding:18px 24px;">
      <span style="font-size:20px;font-weight:800;letter-spacing:0.5px;color:#FFFFFF;">MATCHSLOT STAGING</span>
    </div>
    <div style="padding:24px;">
      <h1 style="margin:0 0 12px;font-size:20px;line-height:1.3;color:#0F1512;">Welcome to MatchSlot Staging</h1>
      <p style="margin:0 0 16px;font-size:16px;line-height:1.5;color:#0F1512;">Enter this code in the MatchSlot Staging app or website to finish creating your account for {{ .Email }}:</p>
      <p style="margin:0 0 16px;padding:14px 0;text-align:center;font-size:32px;font-weight:800;letter-spacing:6px;color:#063D30;background:#E3EFE8;border-radius:12px;font-family:'SF Mono',Menlo,Consolas,monospace;">{{ .Token }}</p>
      <p style="margin:0 0 16px;font-size:15px;line-height:1.5;color:#4A5450;">The code expires in 1 hour and works once. Asked for a new one? Only the latest code works.</p>
      <p style="margin:0;font-size:15px;line-height:1.5;color:#4A5450;">If you didn't ask for this code, you can ignore this email. MatchSlot will never ask you for this code.</p>
    </div>
    <div style="padding:16px 24px;border-top:1px solid #DCE3DE;font-size:13px;line-height:1.5;color:#4A5450;">
      MatchSlot Staging · test environment, not the real service · support@matchslot.app
    </div>
  </div>
</div>
```

**Before installing (read only)**
1. Supabase staging → Authentication → **Sign In / Providers → Email**. Note **Email OTP Expiration** (seconds) and **Email OTP Length**.
   - If the expiration is not 3600, tell me and I change "1 hour" to match. Nothing is installed until then.
2. Authentication → **Emails → Templates**. For Magic Link and Confirm signup, copy the current **subject and body** into a private note. This is the undo.
3. Check which placeholders the current bodies use and tell me.
   - Expected: `{{ .Token }}` and perhaps `{{ .Email }}`. That means the current mechanism is already a code.
   - If either current body uses `{{ .ConfirmationURL }}` (a link), **stop**: installing these would change the mechanism, so it needs its own review.

**Installing (after GO)**
1. Templates → **Magic Link**: paste the subject, then the body (the source/HTML view), then **Save**.
2. Templates → **Confirm signup**: the same.
3. **Verify:**
   - On `https://staging.matchslot.app/login`, ask for a code for a test address.
   - The email arrives in the inbox (not spam), from "MatchSlot Staging", with the new subject and design.
   - The code signs you in.
   - In Gmail → Show original: `spf=pass dkim=pass dmarc=pass`.
   - A brand-new test address gets the Confirm signup email, and its code works too.

**Undo:** paste the saved subject and body back into each template.

## Part 3: final template review (4 Dec)

| Check | Result |
|---|---|
| Code placeholder | `{{ .Token }}` exactly once per template |
| Email placeholder | `{{ .Email }}` once per template, to show which address the code is for |
| Links | none at all, so nothing can be broken. `ConfirmationURL`, `TokenHash`, `SiteURL` and `RedirectTo` are absent, even in comments |
| Expiry | the text says 1 hour; the real expiry is Supabase's Email OTP Expiration. Install only if it reads 3600, or change the sentence first |
| Security wording | changed on 4 Dec: "nobody can sign in without it" was an absolute claim. Now: "If you didn't ask for this code, you can ignore this email. MatchSlot will never ask you for this code." |
| Data shown | only the code and the address it was sent to. No name, phone, booking or account id |
| Staging distinction | header "MATCHSLOT STAGING", body "MatchSlot Staging", footer "test environment, not the real service"; subjects contain "Staging" |
| Branding | approved palette: emerald `#063D30`, the signature red `#FF0000` as the top rule, paper `#F7F8F5`. A text wordmark is used, because many mail apps block images. No new artwork |
| Contrast | body text `#0F1512` on white; muted `#4A5450` on white (about 7.5:1); the code in `#063D30` on `#E3EFE8`; the header in white on `#063D30`. All above WCAG AA |
| Readability | previews at 390 px (phone) and 800 px (desktop) in `docs/release/email/previews/`, for all four templates |
| Sender | staging: "MatchSlot Staging" `<noreply@mail.matchslot.app>` (configured 3 Dec). Production: "MatchSlot" `<noreply@mail.matchslot.app>`, set at R5 |

**Production** (R5, its own approval): `production-magic-link.html` and `production-confirm-signup.html`, with subjects "Your MatchSlot sign-in code" and "Welcome to MatchSlot: your sign-in code". The same checks and backup apply, on the live project.

**Backup and restore**, per project, before installing:
- Authentication → Emails → Templates. For each of Magic Link and Confirm signup, copy the **subject** and the **whole body** (source view) into a private note named with the date and project.
- **Restore:** paste both back, Save, and send one test code.

**Test plan after installing** (each a pass/fail with the time):
1. **Gmail:** request a code on `/login` for an existing test address. It arrives in the Inbox within 1 minute, with sender "MatchSlot Staging", the new subject and design. The code signs in. Show original: `spf=pass dkim=pass dmarc=pass`.
2. **New address:** sign up with a brand-new test address. The Confirm signup email arrives, and its code works.
3. **Expiry:** a code older than the configured expiry is refused, and a newer code works ("only the latest code works").
4. **Apple private relay:** on the iPhone, an account that signed in with Apple and "Hide My Email" (`…@privaterelay.appleid.com`) requests a code. It must arrive in the real inbox behind the relay. The relay accepts it only from the registered sources (`mail.matchslot.app`, `send.mail.matchslot.app`), and DKIM passes.
   - Do **not** use Profile → Delete account for this (Aux's 3 Dec safety note). Sign out, then use the sign-in email code flow for that address.
   - If nothing arrives within 5 minutes: Resend → Logs for that message (bounced or delivered), and Apple's relay failure notice to the developer email.
5. **App:** the same code flow in the staging app (Android and iPhone).
6. **Phone mail app:** the email reads correctly, with no horizontal scrolling and the code legible.
