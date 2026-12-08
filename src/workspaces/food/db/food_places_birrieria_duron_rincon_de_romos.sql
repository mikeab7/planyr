-- Birriería Durón, Fco. I. Madero 103, Rincón de Romos, Aguascalientes (MX), added by hand 2026-12-08 (owner request).
-- Location confirmed by the owner's own Google Maps pin: 22.23018, -102.32126 (arcaded building on the plaza, second floor). Overture point 22.23018, -102.32127.
-- Already applied to production. Idempotent. Undo: delete from food_places where id = '43f59afb-9e97-41b9-a686-38f13c8981e7';
insert into food_places(id,name,lat,lon,metro,category,cuisine,address,brand,source,source_licence,confidence) values
('43f59afb-9e97-41b9-a686-38f13c8981e7','Birriería Durón',22.230177,-102.321266,'Rincon de Romos','restaurant','restaurant','Fco. I. Madero 103, Rincón de Romos, Aguascalientes 20400',null,'meta','CDLA-Permissive-2.0',0.78)
on conflict (id) do nothing;
