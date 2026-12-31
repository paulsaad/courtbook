-- Before 0111 on production: photo uploads are paused, so 0111 lands as schema only. Read only. Rows: item|detail|OK or STOP.
select 'photo uploads are paused', coalesce((select value from app_settings where key = 'photo_uploads_paused'), 'not set'), case when (select value from app_settings where key = 'photo_uploads_paused') = 'on' then 'OK' else 'STOP' end;
