-- McDonald's, Pilatusstrasse 1, Luzern (next to the train station), added by hand 2026-12-08 (owner request, travelling).
-- Chosen by the owner from the only two McDonald's inside Lucerne city (the other is Hertensteinstrasse 32). Overture point 47.04963, 8.30929.
-- Already applied to production. Idempotent. Undo: delete from food_places where id = 'd9aabe8e-8da9-41e3-adb9-dec37c070ead';
insert into food_places(id,name,lat,lon,metro,category,cuisine,address,brand,source,source_licence,confidence) values
('d9aabe8e-8da9-41e3-adb9-dec37c070ead','McDonald''s',47.049633,8.309293,'Lucerne','fast_food_restaurant','fast_food_restaurant','Pilatusstrasse 1, 6003 Luzern',null,'meta','CDLA-Permissive-2.0',0.9)
on conflict (id) do nothing;
