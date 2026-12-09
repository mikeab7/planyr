-- Birriería Los Chamucos, Plaza Principal, Rincón de Romos, Aguascalientes (MX), added by hand 2026-12-08, corrected 2026-12-09 (owner request).
-- The first version named this place "Birriería Durón, Fco. I. Madero 103" from a map-data record; the owner said that was wrong.
-- The point is the owner's own dropped pin, 22.23018, -102.32126 (arcaded building on the plaza's north edge, at Av. Morelos). He saw a birria place marked on that building;
-- Los Chamucos is that marker, so the name is the likely match, not confirmed. No street number is claimed. Already applied to production. Idempotent.
-- Undo: delete from food_places where id = '43f59afb-9e97-41b9-a686-38f13c8981e7';
insert into food_places(id,name,lat,lon,metro,category,cuisine,address,brand,source,source_licence,confidence) values
('43f59afb-9e97-41b9-a686-38f13c8981e7','Birriería Los Chamucos',22.230177,-102.321266,'Rincon de Romos','restaurant','restaurant','Plaza Principal (corner of Av. Morelos), Rincón de Romos, Aguascalientes 20400',null,'manual','owner-added',0.7)
on conflict (id) do update set name=excluded.name, address=excluded.address, source=excluded.source, source_licence=excluded.source_licence, confidence=excluded.confidence;
