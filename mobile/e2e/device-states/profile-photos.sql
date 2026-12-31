-- PROFILE PHOTOS (synthetic 64x64 single-colour images): Device Alpha has a published photo, Device Bravo one waiting for
-- review, Device Charlie one that was declined. Written by the loader: the review path calls a screening service that
-- local tooling never calls. Profile photos stay switched off until Paul activates them; these only prepare the states.
insert into player_photos (profile_id, image, width, height, version) values ('de00000a-0000-4000-8000-0000000000da', '\x524946464c000000574542505650382040000000b003009d012a400040003eb55aa94fa72523a2220800e016896900d2ac0616575800af10b72000feeb328ffdcdf647e8aba88aee32319cae8dba89a200000000', 64, 64, 1) on conflict (profile_id) do nothing;
insert into player_photo_pending (profile_id, image, width, height, version) values ('de00000b-0000-4000-8000-0000000000db', '\x5249464654000000574542505650382048000000f003009d012a400040003eb55aa94fa72523a2220800e016896900d0fa800010375350057885b90000feed072ffabb13e13f41fe2177b0eb008ae1b3f76f79e2f18bf61000000000', 64, 64, 1) on conflict (profile_id) do nothing;
insert into player_photo_declined (profile_id, version) values ('de00000c-0000-4000-8000-0000000000dc', 1) on conflict do nothing;
