-- Noa Noa Restaurant, InterContinental Bora Bora Le Moana Resort (Matira), added by hand 2026-12-05 (owner request, in Bora Bora).
-- Verified name/resort: lemoana.intercontinental.com/dine/noa-noa-restaurant (main restaurant, central terrace to the beachfront).
-- Pin is approximate: the resort centre beside the hotel's own bar (Le Moana Bar), not a surveyed point. Already applied to production.
-- Idempotent. Undo: delete from food_places where id = '5c1d6e0a-4b7e-4d52-9a3e-70a0a0b0a001';
insert into food_places(id,name,lat,lon,metro,category,cuisine,address,brand,source,source_licence,confidence) values
('5c1d6e0a-4b7e-4d52-9a3e-70a0a0b0a001','Noa Noa Restaurant',-16.54225,-151.73575,'Bora Bora','french_restaurant','french_restaurant','InterContinental Bora Bora Le Moana Resort, Matira, Bora Bora, 98730',null,'manual','owner-added',0.9)
on conflict (id) do nothing;
