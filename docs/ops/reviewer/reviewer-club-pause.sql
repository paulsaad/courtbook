-- After the approval: the reviewers' club is switched off until the next review; its bookings and accounts stay. PRODUCTION, own GO.
-- Back on for the next review: the same with active = true. The accounts' passwords are changed in Supabase -> Authentication.
update clubs set active = false where slug = 'matchslot-review' and is_demo returning name, active;
