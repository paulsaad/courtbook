# If the 0.9.0 staging promotion is interrupted: recovery procedure (Main, 14 Dec)

Applies to the staging sequence 0135 → 0149 (`STAGING-SEQUENCE-090.md`). **Nothing here is authorized;** every re-run
is a new run with its own phrase and Paul's own approval. Rehearsed cases are named (staging promotion rehearsal,
`.github/tests/staging-promotion-090.sh`).

## First, always

1. Stop. Start nothing else (no website deploy, no build, no other migration).
2. Run `staging-db.yml` **check** (read only). It lists `staging_meta.applied`: the highest recorded number is the stage.
3. Find your case below by what the failed run said, then act only as it says.

## Cases

| What the run said | What happened | Do |
|---|---|---|
| Refused before its preflight (phrase, order, pin, bytes, backup gate, not the staging project) | nothing applied | correct the input; re-run the same number |
| 0136 refused: backup missing, older than 12 h, other stage, or not the staging project's | nothing applied | take a new verified staging backup (keep ticked), check its sha256 on your copy, re-run 0136 with the new `evidence` |
| Preflight STOP | nothing applied | read the STOP line; fix the cause (data or setting) by a reviewed change; re-run |
| Connection cut **during** a file (rehearsal I1) | the file's single transaction rolled back; not recorded | `check`; re-run the same number |
| "Undetermined" / answer lost **after** commit (I2) | it may be applied | **never re-run**: `check` settles it; if recorded, continue with the next number |
| Postcheck failed | the file **is** applied and recorded | stop the campaign; old website and 0.8.0 apps keep working (checked at every stage); Main writes a forward fix (0150 or later), reviewed, then applied as its own number |
| 0149 refused (strict) (I3) | nothing applied; stage stays 0148 | compare the functions it names with the repository; never widen its list on staging |
| GitHub or Supabase outage between files | stage is whatever `check` shows | resume later with the next number; pausing between files is safe |

## Resuming after an interruption

- The gate enforces the verified backup at **0136** only. **Procedure:** if a postcheck failed, a fix file was needed, or
  the pause lasted more than a day, take a **new** verified staging backup before the next file, and record its run id
  and sha256 in the register.
- Resume with the first number after the highest recorded. Never edit or re-run an applied file.
- The website and app steps start only after 0149 and the fingerprint check.

## If data must be recovered

The pre-0136 backup is the source of any lost value; files that change data are listed in
`docs/club/090/PROMOTION-SEQUENCE-090.md` §5 (0136 roles, 0137 cancellation causes, 0141 and 0146 erasures by design,
0148 club marks).

1. Download the kept artifact from the backup run; compare its sha256 with the recorded one.
2. On your computer, restore it into an **empty scratch database** with `restore-kept-backup.sh` (decrypt with the
   staging backup passphrase from your password manager; it never goes into chat).
3. Main compares the needed values and writes a reviewed fix file. **Never restore over staging.**

## If the git promotion step itself is interrupted

`promote_090.sh promote` works on a branch only. If it stops or `verify` fails: delete that branch, start again from the
frozen commit, run `promote` then `verify` and Aux's `post-freeze-check.sh <frozen> <promoted>`. Nothing reaches the
database until a promotion commit verifies.

## Website and apps during an interruption

Staging keeps the old website (`e7209cba`) and installed 0.8.0 apps, which work at every intermediate stage (stage-compat
0/0/0/0 at p0136–p0149). If the 0.9.0 website was deployed by mistake before 0149, redeploy `e7209cba`.
