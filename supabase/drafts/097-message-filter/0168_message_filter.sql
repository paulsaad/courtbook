-- 0168 (DRAFT, Main, 22 Dec night) — message filter matching (DECISIONS-097 F1–F8), with the recommended defaults for
-- Paul's review. NOT in supabase/migrations. It changes only HOW a message is matched; the word list is loaded
-- separately (blocked_terms_097.sql) and only with Paul's GO. With an empty list, nothing is ever refused.
--
-- Today (0074): a message is refused when, in lower case, it contains a listed term as a whole word or phrase.
-- Now: the same, OR the same after normalising both the message and the term:
--   * zero-width characters removed (U+200B–U+200F, U+2060, U+FEFF): an obvious way to split a word invisibly;
--   * Arabic tatweel (U+0640) removed;
--   * Arabic short-vowel marks removed (U+064B–U+0650, U+0652–U+065F, U+0670), the SHADDA (U+0651) KEPT, so a word
--     that differs only by a doubled letter (خوّل, "authorised") never becomes a listed one (خول);
--   * أ إ آ → ا, ى → ي, ة → ه;
--   * three or more of the same letter in a row → one ("fuuuck", "kooos").
-- Deliberately NOT done (conservative matching; over-blocking costs real conversations):
--   * no digit→letter mapping (Arabizi writes letters with 2, 3, 5, 7);
--   * no gluing of letters separated by spaces or punctuation ("k o s", "k.o.s");
--   * no substring matching: whole words or phrases only, so كسبنا, Kosta, Arsenal pass.
-- The refusal happens in the BEFORE INSERT triggers that already call message_has_blocked_term (0074 game chat,
-- 0160 lesson chat): a refused message is never stored, so it is never delivered, notified or pushed. The sender sees
-- "This message can't be sent. Check the community rules." — never the term or the list.
-- No BEGIN or COMMIT of its own.

create or replace function message_normalise(p text) returns text
language sql immutable parallel safe set search_path = public as $$
  select regexp_replace(
           translate(
             regexp_replace(lower(coalesce(p, '')), '[\u200B-\u200F\u2060\uFEFF\u0640\u064B-\u0650\u0652-\u065F\u0670]', '', 'g'),
             'أإآىة', 'ااايه'),
           '([^[:digit:][:space:][:punct:]])\1{2,}', '\1', 'g') $$;

create or replace function message_term_pattern(t text) returns text
language sql immutable parallel safe set search_path = public as $$
  select '(^|[^[:alnum:]])' || regexp_replace(t, '([.*+?^${}()|\[\]\\])', '\\\1', 'g') || '($|[^[:alnum:]])' $$;

create or replace function message_has_blocked_term(p_body text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from blocked_terms t
     where lower(p_body) ~ message_term_pattern(t.term)                                   -- 0074's rule, unchanged
        or message_normalise(p_body) ~ message_term_pattern(message_normalise(t.term)));  -- the same, normalised
$$;

revoke all on function message_normalise(text) from public, anon, authenticated;
revoke all on function message_term_pattern(text) from public, anon, authenticated;
revoke all on function message_has_blocked_term(text) from public, anon, authenticated;
