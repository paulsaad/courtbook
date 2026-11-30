# CourtBook — message filter: complete draft list and matching rules (for content review, 29–30 Nov)

Status: NOT approved and NOT loaded anywhere. **108 candidate terms** after the 5 removals agreed on 30 Nov (`retard`, `اير`, `أير`, `نيك`, `ars`); 2 more recommended below (`kes`, `kess`). The report-handling process is approved separately.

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

## Local test (Postgres 16, UTF-8, the exact function)

50 sample messages, 50 correct:
- **20 offensive, all blocked:** for example "Fuck you man", "kys", "nique ta mère", "كس امك", "يا شرموطة", "بقتلك", "kos emmak", "ya 3ars", "yel3an rabbak".
- **30 ordinary, all allowed:**
  - "see you at 7, court 2", "great game, you killed it!", "shoot me the location";
  - "Kosta is coming too", "arsenal fans?", "he plays at Tizzi club", "nike shoes", "dick's sporting goods";
  - "bien joué, putain quel match", "pédale douce";
  - "كسبنا المباراة", "زبدة الحكي", "kes2a mesh mshkle";
  - "nikolas plays too", "teezer trailer", "ayrton senna".
- Removed after testing: `pd` (matched initials such as "Pd = Paul D.") and `nik` (a first name).

## False-positive probe (30 Nov, the exact rule, 30 more messages)

**Blocked, but legitimate — recommended removals:**

| Term | Legitimate message it blocked | How likely in CourtBook chat |
|---|---|---|
| `retard` (en) | "je suis en retard, 10 min", "désolé du retard" | **High:** French for "late" |
| `اير`, `أير` (ar) | "اير ماكس جديدة", "عندي اير بودز" | **High:** "Air" (Nike Air, AirPods) |
| `نيك` (ar) | "نيك جاي معنا" | **Medium:** the name Nick. `نيكك`, `بنيكك` and `انيكك` stay |

Removing these four (and `ars`, agreed 30 Nov) leaves 108 terms. `ايري` stays. The English slur can come back later in a non-French form if needed.

**Blocked, legitimate, but rare (keep unless the reviewer disagrees):**
- `kos` (the island Kos)
- `ars` ("ars longa")
- `zeb` and `tiz` as nicknames
- `kes` repeated
- `ayr` as a spelling of "air"
- `fag` (British for cigarette)
- `ntm` (the band)
- `fdp` (another abbreviation)
- `negro` (a colour in Spanish/Portuguese)
- `rape` ("rape seed")

**Allowed correctly:** Ayrton, Kesrouan, Nick, Tizi, Zebdine, "putain le score", "ya3ne kes2a", ايرلندا, خولة, زبدة, كسروان.

**Not caught (variant, by design of the exact-match rule):** `طيزي`. A list can't cover every inflection; reports remain the main tool.

## Known limitations of the existing filter
- Exact whole-word matching only. No spelling normalisation: tatweel, diacritics, hamza and ة/ه, the article ال, letter/number swaps, repeated letters or extra spaces all get through unless listed.
- Game chat only. Names, game titles and reports are not filtered.
- The person sees "not allowed" and can rephrase. The filter is a first line of defence; reporting, blocking and moderation (Admin → Reports, daily, within 24 hours) are the main protection.
- Over-blocking costs real conversations, so the list stays short and specific.

## Deliberately excluded
- Single threat words that are normal sports talk: kill, shoot, die, smash.
- Mild swearing: putain, merde, shit, damn, حمار, كلب, يلعن on its own.

## Points for the reviewer
- Possible false positives in a sports chat: `ars`, `kes`, `kos`, `tiz`, `zeb`, `ayr`, `negro`, `fag`, `porn`, `rape`.
- Missing common variants or spellings.

## Second probe (30 Nov): `kes`, `kos`, `tiz`, `zeb`, `ars`, with Lebanese and sports messages (33 messages, the 108-term list)

| Term | Blocked legitimate messages | Allowed correctly | Recommendation |
|---|---|---|---|
| `kes`, `kess` | "mabrouk 3al kes!", "kes l3alam started", "mbara kes lebnen bel foot", "jebelna kes may please", "ken bel kes w kharraj", "kes el nekhbe 3al sa3a 8", "kess l3alam" | "kes2a", "kesset", "Kesrouan", "kasset ma3e" | **Remove both.** In Lebanese Arabizi `kes` is كاس, "cup": World Cup, Lebanese Cup, a trophy, a glass. The insult stays covered by the phrases `kes ekhtak`, `kess emmak`, `kos emmak`, `kos ekhtak`, `kosomak` |
| `kos` | "Kos island trip"; "khalas kos 3al match" (a less common spelling of "cup") | "Kostas", "kosa", "kos2" | Keep. The insult is its main use in chat; review reports |
| `tiz` | "Tiz is our keeper" (a nickname) | "tizi ouzou", "tizzy", "titz" | Keep (rare) |
| `zeb` | "Zeb plays padel" (a nickname) | "zebde", "zebdine club", "zebra kit" | Keep (rare) |
| `ars` (removed) | — | "Ars vs Chelsea tonight", "ARS 2-1 TOT" now pass; "3ars ya zalame" still blocked by `3ars` | Removed as agreed |

**Arabic script:** "كاس العالم", "ربحنا الكاس", "كاسة مي", "زبدة", "كسروان" and "طيارة" all pass: `كس` matches only as a whole word.

**If both recommendations are accepted: 106 terms.**

## Complete list (108 candidate terms; `kes` and `kess` marked for removal)

### English (en) — 21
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

### French (fr) — 18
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

### Arabic (ar) — 31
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

### Arabizi (ar-latn) — 38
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
kes  ← recommended removal (Lebanese "cup")
kes ekhtak
kess  ← recommended removal (Lebanese "cup")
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

## Loading (only after approval; a production data change with its own GO)
- Run `insert into blocked_terms (term, lang) values (...the approved rows...) on conflict (term) do nothing;` (safe to run again).
- Then check in a test game:
  - "kos emmak" is refused;
  - "see you at 7" goes through.
