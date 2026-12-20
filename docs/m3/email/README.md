# MatchSlot auth email templates (Supabase → Authentication → Emails → Templates, per project)

| Template | File | Used by MatchSlot? | Subject to set |
|---|---|---|---|
| Magic Link | `magic-link.html` | yes: code sign-in for an existing account | Your MatchSlot sign-in code |
| Confirm signup | `confirm-signup.html` | yes: first sign-in of a new email | Welcome to MatchSlot — your sign-in code |
| Reset password | `reset-password.html` | no (players have no password) — safe fallback | Your MatchSlot code |
| Change email address | `change-email.html` | no (not offered today) — safe fallback | Confirm your new MatchSlot email address |
| Reauthentication | `reauthentication.html` | no — safe fallback | Your MatchSlot confirmation code |
| Invite user | `invite-user.html` | no (club staff are invited by MatchSlot's own links) — safe fallback | You've been invited to MatchSlot |

Rules (docs/m3/19-code-only-email.md): code only. Use `{{ .Token }}`, `{{ .Email }}` (and `{{ .NewEmail }}` for change
email). Never `{{ .ConfirmationURL }}`, `{{ .TokenHash }}`, `{{ .SiteURL }}` or `{{ .RedirectTo }}`, not even in a
comment. Footer contact: matchslot.contact@gmail.com (Paul, 20 Dec). Pasting into a project is Paul's step (dashboard),
staging first; nothing here changes a project by itself.
