-- Sentido Norte, Casa Chameleon at Las Catalinas (Guanacaste, Costa Rica), added 2026-12-08 (owner request, travelling).
-- Location cross-checked: Overture 10.47794,-85.78483 and OpenTable listing 10.47833,-85.78464 (~45 m apart); address "From Soccer field in Potrero 4 Km North";
-- matches the owner's Apple Maps pin south of Calle Punta Penca, next to Casa Chameleon. Already applied to production. Idempotent.
-- Undo: delete from food_places where id = '0ec89c11-7bfc-4924-9c48-6f4688bcfdff';
insert into food_places(id,name,lat,lon,metro,category,cuisine,address,brand,source,source_licence,confidence) values
('0ec89c11-7bfc-4924-9c48-6f4688bcfdff','Sentido Norte',10.477940,-85.784828,'Las Catalinas','restaurant','restaurant','Casa Chameleon at Las Catalinas, Calle Punta Penca, Las Catalinas, Guanacaste, 50304',null,'meta','CDLA-Permissive-2.0',0.99)
on conflict (id) do nothing;
