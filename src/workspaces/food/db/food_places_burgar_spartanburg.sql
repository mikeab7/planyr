-- Burgär, 137 W Main St, Spartanburg SC, added by hand 2026-12-08 (owner: "the burger place in Spartanburg", dictated as "bürger").
-- Location cross-checked: Overture 34.94923, -81.93274 and Wanderlog/Google map link 34.949135, -81.932687. Already applied to production. Idempotent.
-- Undo: delete from food_places where id = '014c187d-3858-4aa9-9575-5f11c085cdb7';
insert into food_places(id,name,lat,lon,metro,category,cuisine,address,brand,source,source_licence,confidence) values
('014c187d-3858-4aa9-9575-5f11c085cdb7','Burgär',34.949226,-81.932739,'Spartanburg','burger_restaurant','burger_restaurant','137 W Main St, Spartanburg, SC 29306',null,'meta','CDLA-Permissive-2.0',0.98)
on conflict (id) do nothing;
