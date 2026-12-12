-- booking-recovery qualification players (recovery-damaged.journey.tsx): one per journey, no other data
insert into auth.users (id, phone)
select ('d7' || lpad(to_hex(n), 2, '0') || '0000-0000-4000-8000-0000000000d7')::uuid, '+961718' || lpad(n::text, 5, '0') from generate_series(1, 10) n
on conflict do nothing;
update profiles set name = 'Synthetic R' || substr(id::text, 3, 2), rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app'
 where id::text like 'd7__0000-0000-4000-8000-0000000000d7';
