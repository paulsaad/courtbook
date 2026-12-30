-- New profile photos ON, PRODUCTION only. Its own GO, after the screening probe answered ready (PUSH-AND-PHOTOS-ACTIVATION.md, step 3).
do $$ begin
  if to_regclass('staging_meta.applied') is not null then raise exception 'this is staging: nothing done'; end if;
  if not exists (select 1 from release_meta.applied where name like '0178\_%') then raise exception 'production is not at 0178: nothing done'; end if;
  update app_settings set value = 'off' where key = 'photo_uploads_paused';
end $$;
select key, value from app_settings where key = 'photo_uploads_paused';
