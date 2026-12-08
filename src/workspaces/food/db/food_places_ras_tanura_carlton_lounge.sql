-- Carlton Lounge Resto Cafe, Najmah Beach, Saudi Aramco Ras Tanura camp, added 2026-12-08 (owner pick from the Najmah Beach cluster).
-- Overture point 26.71647, 50.08280; address per the listing: P38M+J42, Najmah, Ras Tanura 32814. Already applied to production. Idempotent.
-- Undo: delete from food_places where id = '4f8597ba-21a5-48cd-b5c0-22dc67029925';
insert into food_places(id,name,lat,lon,metro,category,cuisine,address,brand,source,source_licence,confidence) values
('4f8597ba-21a5-48cd-b5c0-22dc67029925','Carlton Lounge Resto Cafe',26.716471,50.082798,'Ras Tanura','cafe','cafe','Najmah Beach, Saudi Aramco Ras Tanura camp, Ras Tanura 32814',null,'meta','CDLA-Permissive-2.0',0.8)
on conflict (id) do nothing;
