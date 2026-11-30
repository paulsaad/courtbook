# CourtBook — message filter: candidate list and matching rules (for final review, 30 Nov)

**Status:** **106 candidate terms**, approved for final review on 30 Nov. **Not loaded** into any database: loading needs its own GO. The report-handling process (a daily Admin → Reports check, 24-hour target, urgent threats first) is approved separately.

**Removed after false-positive testing:**

| Term | Why |
|---|---|
| `pd`, `nik` | matched initials and a first name (first test) |
| `retard` | French "late" |
| `اير`, `أير` | "Air": Nike Air, AirPods |
| `نيك` | the name Nick |
| `ars` | Arsenal |
| `kes`, `kess` | Lebanese Arabizi for "cup" (كاس): World Cup, Lebanese Cup, a glass |

The offensive phrases built on those words stay in the list: `kes ekhtak`, `kess emmak`, `kos emmak`, `kos ekhtak`, `kosomak`, `3ars`.

`kos`, `tiz` and `zeb` are kept, subject to normal reporting and moderation: they only blocked rare nicknames or spellings.

## Matching rules (migration 0074, exactly as on live)

- Table: `blocked_terms(term text primary key, lang text)`.
  - `term` must be lowercase (`term = lower(term)`) and 2–60 characters.
  - The table has row-level security and no policy, so it is not readable through the API.
- Applied to game chat messages only, by the trigger `match_message_guard`. A match refuses the message with `message_not_allowed`. Names, game titles and reports are not filtered.
- The test, per term:

  ```sql
  select exists (
    select 1 from blocked_terms t
    where lower(p_body) ~ ('(^|[^[:alnum:]])'
                           || regexp_replace(t.term, '([.*+?^${}()|\[\]\\])', '\\\1', 'g')
                           || '($|[^[:alnum:]])'));
  ```

- Meaning:
  - Case-insensitive.
  - A term matches only as a whole word or phrase. The character before and after must be the start or end of the message, or a character that is neither a letter nor a digit.
  - Arabic and Latin letters both count as letters, so `كسبنا` does not match `كس`, and `nikolas` would not match `nik`.
  - A space inside a term matches exactly one space.
- Not handled: tatweel, diacritics, hamza and ة/ه variants, the article ال, letter/number swaps, repeated letters, extra spaces. That is why common variants are listed separately.

## Regression cases
- **What:** `filter-cases.tsv` lists every test message with its expected result. It covers the false positives above, Lebanese and sports chat, and the offensive messages.
- **How to run:** `bash docs/moderation/check-filter-draft.sh`, on a local Postgres only. It:
  - checks the list below: exactly 106 terms, unique, lowercase, 2–60 characters;
  - runs every case against the exact 0074 rule.
- It touches no staging or production database.

## Known limitations of the existing filter
- Exact whole-word matching only. No spelling normalisation: tatweel, diacritics, hamza and ة/ه, the article ال, letter/number swaps, repeated letters or extra spaces all get through unless listed.
- Game chat only. Names, game titles and reports are not filtered.
- The person sees "not allowed" and can rephrase. The filter is a first line of defence; reporting, blocking and moderation (Admin → Reports, daily, within 24 hours) are the main protection.
- Over-blocking costs real conversations, so the list stays short and specific.

## Deliberately excluded
- Single threat words that are normal sports talk: kill, shoot, die, smash.
- Mild swearing: putain, merde, shit, damn, حمار, كلب, يلعن on its own.

## The 106 candidate terms
One term per line inside each block; nothing else is part of a term.

### English (en): 21

```text
cunt
dick pic
fag
faggot
fuck off
fuck you
i will kill you
i'll kill you
ill kill you
kill yourself
kys
motherfucker
nigga
nigger
nudes
porn
rape
rape you
send nudes
slut
whore
```

### French (fr): 18

```text
bougnoule
connard
connasse
encule
enculé
fdp
fils de pute
je vais te tuer
negro
nique ta mere
nique ta mère
ntm
nègre
putain de ta mère
pute
pédé
salope
suce ma bite
```

### Arabic (ar): 31

```text
الشرموطة
انيكك
ايري
بقتلك
بنيكك
خول
رح اقتلك
زب
زبي
شرموط
شرموطة
شرموطه
طيز
عرص
عرصة
قحبة
قحبه
كس
كس أختك
كس أمك
كس اختك
كس امك
كسك
كسمك
لوطي
منيوك
منيوكة
منيوكه
نيكك
يلعن دينك
يلعن ربك
```

### Arabizi (ar-latn): 36

```text
2a7ba
2a7be
3ars
ahba
ahbe
ayr
ayre
ayri
b2otlak
bneekak
bnikak
charmouta
kes ekhtak
kess emmak
khawal
kos
kos ekhtak
kos emmak
kosomak
louti
manyak
manyouk
manyouke
neek
neekak
ra7 e2tlak
sharmoota
sharmout
sharmouta
teez
tiz
yel3an dinak
yel3an rabbak
yil3an rabbak
zeb
zebbi
```

## Loading (only after approval; a production data change with its own GO)
- Run `insert into blocked_terms (term, lang) values (...the 106 rows...) on conflict (term) do nothing;` (safe to run again).
- Then check in a test game:
  - "kos emmak" is refused;
  - "see you at 7" goes through.
