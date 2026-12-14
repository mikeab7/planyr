-- Owner-reported places from travel, added by hand 2026-12-09. Names are "Unknown ..." on purpose (he gave only the area).
-- Pins are area points, NOT surveyed spots: Times Square (NYC), downtown Montreal (Place Ville Marie), Sultanahmet Square (Istanbul),
-- Marktplatz Christmas market (Würzburg), a point in central Italy (no town given), and Sportovní hala Fortuna in Prague
-- (Wikipedia 50.10705, 14.433653; Za elektrárnou 419/1, Praha 7-Bubeneč; the older arena, not the O2). Already applied to production. Idempotent.
-- Undo: delete from food_places where id like '7a1c0e51-3f2b-4d8a-9c11-20261209a%';
insert into food_places(id,name,lat,lon,metro,category,cuisine,address,brand,source,source_licence,confidence) values
('7a1c0e51-3f2b-4d8a-9c11-20261209a001','Unknown pizzeria',40.75805,-73.98550,'New York City','pizza_restaurant','pizza_restaurant','Near Times Square, Manhattan, New York, NY (exact spot unknown)',null,'manual','owner-added',0.3),
('7a1c0e51-3f2b-4d8a-9c11-20261209a002','Unknown diner',45.50169,-73.56725,'Montreal','diner','diner','Montreal, Quebec (exact spot unknown)',null,'manual','owner-added',0.2),
('7a1c0e51-3f2b-4d8a-9c11-20261209a003','Unknown restaurant',41.00540,28.97680,'Istanbul','restaurant','restaurant','Istanbul (exact spot unknown)',null,'manual','owner-added',0.2),
('7a1c0e51-3f2b-4d8a-9c11-20261209a004','Unknown Glühwein stand',49.79410,9.93120,'Würzburg','bar','bar','Christmas market, Marktplatz, Würzburg (exact stall unknown)',null,'manual','owner-added',0.4),
('7a1c0e51-3f2b-4d8a-9c11-20261209a005','Unknown pizzeria',42.40000,12.86000,'Italy','pizza_restaurant','pizza_restaurant','Somewhere in Italy (location unknown)',null,'manual','owner-added',0.1),
('7a1c0e51-3f2b-4d8a-9c11-20261209a006','Sportovní hala Fortuna (Tipsport Arena)',50.10705,14.433654,'Prague','stadium','stadium','Za elektrárnou 419/1, 170 00 Praha 7-Bubeneč, Czechia',null,'manual','owner-added',0.9)
on conflict (id) do nothing;
