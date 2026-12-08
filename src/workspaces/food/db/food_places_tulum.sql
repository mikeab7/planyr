-- Tulum, Quintana Roo, Mexico: Overture 2026-11-18.0 places, confidence >= 0.9, restaurants/bars/cafes only (bakeries, kiosks, ice-cream, chocolate and fast-food counters left out), address in Tulum; the duplicate, misplaced Ilios row dropped (Ilios Tulum is Km 8 hotel zone, 20.15327,-87.45772, matches Wanderlog and Tripadvisor map links). Added 2026-12-08 (owner, travelling).
-- Compact rows: id|name|lat|lon|category|address|source(m=meta,M=Microsoft,A=AllThePlaces)|confidence. Idempotent. Undo: delete from food_places where metro = 'Tulum' and source <> 'manual';
insert into food_places(id,name,lat,lon,metro,category,cuisine,address,source,source_licence,confidence)
select f[1],f[2],f[3]::float8,f[4]::float8,'Tulum',f[5],f[5],nullif(f[6],''),
 case f[7] when 'm' then 'meta' when 'F' then 'Foursquare' when 'A' then 'AllThePlaces' when 'M' then 'Microsoft' else f[7] end,
 case f[7] when 'F' then 'Apache-2.0' when 'A' then 'CC0-1.0' else 'CDLA-Permissive-2.0' end, f[8]::float8
from (select string_to_array(l,'|') f from unnest(string_to_array($rows$
9e94858e-073a-4851-8769-d02a1264508e|El Último Maya|20.096863|-87.474052|restaurant|Carretera Tulum-Punta Allen|m|0.97
3c0a2eb6-3ee2-4d9c-9cf4-eaa89bc54699|El Último Maya|20.101011|-87.473633|restaurant|Carretera Tulum-Punta Allen|m|0.97
b1d53035-3af1-4610-b6c0-4e1b3d703ac3|Nalam Beach Club|20.128166|-87.464775|bar|Carretera Boca Paila, Zona Hotelera Tulum, KM 10.6|m|0.97
0b2ac791-9531-4f25-8433-fb5e4ace9d29|Philosophy|20.133755|-87.463631|restaurant|Carretera Fed.Tulum-Boca Paila km 9.5|m|0.92
151dc5e5-39a8-461f-9585-7126a5d7fe35|Gitano Beach|20.131968|-87.46405|bar_and_grill_restaurant|Av. Boca Paila KM 9.5|m|0.96
3890cd13-902f-4a93-92f0-1da50157d362|Encantada Tulum Restaurant|20.140408|-87.461441|restaurant|Tulum Beach|m|0.93
f3e0c10b-88ee-40ac-ab2a-cece76612b92|NÜ Tulum|20.140459|-87.461586|restaurant|Carretera Tulum-Boca Paila KM 8.7|m|0.99
8dbdbb3b-352c-4971-8645-624534b9b281|Loco Tulum|20.137953|-87.46331|mediterranean_restaurant|Carr. Tulum-Boca Paila km9.5-Km 9.3|m|1.0
2aead1a4-0c96-4f32-945e-91a9111c5c9c|Ocumare|20.136686|-87.463585|tapas_bar|Carr. Tulum-Boca Paila Km. 10|m|1.0
3decbe33-bb88-4456-b519-530cd3975bad|Mare’zia Tulum|20.136658|-87.463585|seafood_restaurant|Carr. Tulum-Boca Paila Km 10|m|0.98
52f76f84-97d9-423c-8cef-2470155302ec|La Popular - Nômade Temple Tulum|20.135954|-87.463341|mexican_restaurant|Carr. Tulum-Boca Paila Km 10.5|m|1.0
a439b9b5-9b08-4dc2-b8a2-ca0de419a921|Macondo|20.135881|-87.463509|restaurant|Carr. Tulum-Boca Paila Km 10.5|m|0.99
e5ab2cc6-6623-422b-b632-3f48c524464e|WILD Tulum|20.135136|-87.464226|cocktail_bar|10km, Carr. Tulum-Boca Paila|m|0.99
9b06fd80-5561-4962-ac35-6f5a3fb397f6|BAK' Fire Steakhouse|20.147484|-87.459808|steakhouse|Avenida Tulum 6|m|0.95
129a7273-f6fe-4bc4-b28e-3d39a578a1da|Bal Nak|20.149067|-87.459473|restaurant|Av. Boca Paila KM 7.5|m|0.94
474d2992-ef49-47f0-afd4-f332ede5e240|La Zebra Restaurant|20.145773|-87.459946|mexican_restaurant|Carr. Tulum-Boca Paila Km 8.2|m|1.0
de60cd75-1327-4725-8f2e-ca49f8face31|Tulumunchies|20.145468|-87.460434|food_truck_stand|Tulum Beach|m|0.96
f79de1e5-6961-4787-af56-294b917f7e71|NÜ Tulum|20.14403|-87.460724|restaurant|Carretera Tulum-Boca Paila KM 8.7|m|0.95
2db76c71-9dec-491f-b1cf-91830ca09c7a|Taqueria La Eufemia|20.15139|-87.458397|taco_restaurant|CALLE|m|0.93
7a606846-a043-4903-8a54-3e245bea86f2|Casa Jaguar|20.151913|-87.458351|bar|Av. Boca Paila KM 7.5, Tulum Beach|m|0.97
8ed9a72a-371a-403e-bbcc-7b4853e49a67|Aua De Mar|20.152325|-87.458221|restaurant|Carr. Tulum-Boca Paila km 7.5|m|0.93
d2be316e-bde3-4d8c-9caa-1722463a7705|Ziggys Beach Club|20.155842|-87.455978|bar||m|0.96
18f34140-3798-4b4b-8024-f43847ef2e4c|Ilios Tulum|20.153261|-87.457718|greek_restaurant|Carr. Tulum-Boca Paila Km 8, Zona Hotelera|m|0.98
1f3afa35-c279-4948-bf76-97284cc8d6f3|Porfirio's Restaurante|20.153126|-87.457718|mexican_restaurant|Carretera Tulum-Boca Paila Km. 8, Tulum Beach, Zona Hotelera, Tulum, Q.R.|m|0.96
73658004-76a3-4353-98a6-066f408d4463|Oishii Sushi Omakase|20.153904|-87.45742|sushi_restaurant|Zona Hotelera - Beach Zone, Carretera Tulum Boca Paila KM 7.1|m|0.93
7f710af7-57dc-446c-a4e8-b456b5594727|Mia Restaurant & Beach Club|20.154997|-87.456612|restaurant|Carr. Tulum-Boca Paila Km 7.5|m|0.97
3bc99873-e980-4a3e-bcd9-968ee241478b|Mia I|20.155502|-87.456741|mexican_restaurant|Mia Beach Club and Resort, Carretera Tulum-Boca Paila, KM 7.5, MZ 98 LT 88|m|0.99
f4044178-2762-4c6f-9fe7-8d22def868a5|La Malinche Tulum|20.155771|-87.456711|latin_american_restaurant|Carrtera Tulum - Boca Paila, km 7.5, Tulum Beach|m|0.99
bd616198-aa4f-436d-b6ab-520c557914e1|Ziggy's|20.156126|-87.45636|mexican_restaurant|Carr. Tulum-Boca Paila km 7.5|m|1.0
5fec770c-6385-4f7f-bb64-d4cf46fef0b9|Karma|20.150743|-87.458595|latin_american_restaurant|Carr. Tulum-Boca Paila km 7.5 mza 020 reg 009|m|0.9
58a32cad-a4ca-4c28-a3ff-a93d264d61e2|Gitano Tulum|20.150076|-87.459076|cocktail_bar|Beach Road, Km. 7, Tulum Beach|m|0.99
f321e397-c89a-4939-b20f-e0c3fe8b7592|Rosa Negra|20.149933|-87.458946|latin_american_restaurant|Carr. Tulum-Boca Paila 5-Km 7|m|0.96
d6a6238d-3e22-4f69-a5ef-248eb8f52765|Funky Geisha Tulum|20.14949|-87.459267|restaurant|Carr. Tulum-Boca Paila Km 7.8, Tulum Beach, Zona Hotelera|m|1.0
559131dd-7c35-476c-89d7-9329c7937671|Arca|20.149483|-87.459473|italian_restaurant|Carr. Tulum-Boca Paila km 7.6|m|0.97
122d7666-4dfe-4850-9035-c1a93cdfd32e|Mur Mur|20.149921|-87.459236|restaurant|Carretera Boca Paila KM 7.5|m|0.97
055c39af-c237-4750-85ca-b5963ea08d29|Tora Tulum|20.150036|-87.45903|japanese_restaurant|Carr. Tulum-Boca Paila 5-Km 7|m|0.98
fa507de9-219c-49d5-b2d2-654e2717c9ae|Hartwood|20.14987|-87.459381|latin_american_restaurant|Carr. Tulum-Boca Paila 7-6Km|m|0.99
f73a2732-6047-4f1c-8d4f-8c118e63b0f9|Chambao Tulum|20.158941|-87.455475|steakhouse|Carretera Tulum-Boca Paila Zona Hotelera Km 7|m|0.99
bcae7afe-1707-46d8-a382-ab71b00ac577|Confessions|20.159138|-87.455383|cocktail_bar|Carretera Tulum-Boca Paila Zona Hotelera Km 7|m|0.98
baaeb861-2600-4135-bba7-1f15f802ebbf|Negroamaro|20.159513|-87.454491|restaurant|Carretera Tulum-boca Paila Km 7|m|0.92
e02e38a8-c0ba-4389-938b-b60da7ed0139|Taboo Tulum|20.158619|-87.454987|greek_restaurant|Calle Boca Paila 4|m|0.98
8fe3de46-eb53-4855-8231-528edeff7b3f|Ukami|20.157402|-87.456177|sushi_restaurant|Carr. Tulum-Boca Paila km 7|m|0.99
721ca262-228e-440b-9e42-36dbd433fd6f|Las Estrellas Restaurant Tulum|20.157486|-87.455299|mexican_restaurant|Carr. Tulum-Boca Paila Km. 6.5, Zona Hotelera|m|0.91
732bf7f9-db87-4973-ab4f-ce0070a56d63|Fresco's|20.15699|-87.456131|health_food_restaurant|KM 7.1, Carr. Tulum-Boca Paila, Tulum Beach|m|1.0
63d0bfbf-3e41-4847-9271-136a11b5f118|Soy Tulum Beach Club|20.160986|-87.453949|seafood_restaurant|Avenida Tulum 6|m|0.91
551f8b64-257a-4613-b01d-310b829a7145|Coco Beach Club by Coco Tulum|20.163553|-87.453377|bar|Carretera Tulum-Boca Paila km 7.5|m|0.93
9f6cfd90-9c3f-4411-8b23-ed995c7b4c92|Juanita Diavola|20.163963|-87.453667|pizza_restaurant|Carr. Tulum-Boca Paila km 7|m|0.96
a94539c2-2abb-4f06-8e9f-c19eca53f9cf|La Onda risto#bar&plaza|20.168293|-87.451172|italian_restaurant|Carretera Tulum-Punta Allen|m|0.9
1afc8508-ae4b-483a-94e4-d92fed18da7c|Bistró Alegría Cafe|20.198668|-87.459213|cafe|C. Itzamna MZ 12 L103 D10|m|0.92
e82ac076-390b-441b-a336-7b512fab432f|Elysium Bar|20.198866|-87.458839|bar|MZ 12, LT 50 REG. 14, AND WECH/AND KAAN, \nAldea Zama|m|0.97
a6abba54-2f53-4560-b734-0a5f0057caed|PARALLEL 20°|20.198139|-87.459206|restaurant|Av. Itzamna, Aldea Zama 11-Polígono 0014, Lote 1, Tulum, MX-ROO, 77760|M|0.97
3c24cfc5-ee87-40ac-8dd1-b99d5b2c1e7f|Safari Comedor Zama|20.198496|-87.462044|mexican_restaurant|Calle Itzamna, Aldea Zama MZ 26 LT 13|m|0.96
a542afb5-964d-4977-bfa7-b5a743a603c4|La Taqueria|20.201906|-87.476883|mexican_restaurant|Calle 7 sur y 6 sur|m|0.94
4c7c32f9-2772-4f62-a8d3-f45d08933cdc|Asian Bodega|20.205898|-87.478386|asian_restaurant|Plaza Paseo La Xelva, C. Tulum MZ 33 LT 02|m|0.96
1ddd2fc3-beb0-42de-83a9-f5e9c0af1b92|Italdo Tulum|20.205269|-87.479492|restaurant|Av. 5 Sur, Manzana 892, lote 6. Local 7|m|0.99
8ac248cd-3965-43fe-9678-018d97572a4a|Ki’bok restaurant|20.207487|-87.473587|japanese_restaurant|Avenida Zamna|m|0.99
cd19b619-89b4-4a40-9891-90cafcfc97c6|Manglar|20.206991|-87.473206|italian_restaurant|Calle 39 136|m|0.99
929b8c98-2b71-4718-8fb1-a402342bc3b8|Xiximak Restaurante|20.207157|-87.471886|mexican_restaurant|Calle Palenque entre calle Mercurio y Xel-Ha|m|0.95
3bf3008a-d91c-4ea3-a5c3-6aec59947a0f|El Camello Jr.|20.208231|-87.471458|seafood_restaurant|Carretera Chetumal-Cancun Locales 1 y 2 Lte 3 Mza 40|m|0.97
0d62264b-0d7a-4edd-9f9c-888f6a65f598|Los Aguachiles|20.207975|-87.472115|mexican_restaurant|C. Tulum MZ 40 LT 1|m|0.99
60b3a346-4f8f-4d4b-a53b-0307c696a753|Café Hunab Ku|20.213308|-87.46833|cafe|Avenida Kukulkán 35|m|0.98
71971ff4-86ed-4a72-8b94-ca9f834eebf0|Doña Tina|20.210018|-87.46711|mexican_restaurant|Av. Tulum Lte 2|m|0.95
67e75c73-3f75-4fa1-b53b-f434918251cf|Pescadería Teo|20.209648|-87.467041|seafood_restaurant|CALLE ACUARIO SUR|m|0.98
6392f8bf-c3d3-4b37-bde6-087c96a474ff|Golden Cham Thai|20.209082|-87.468895|thai_restaurant|Av. Tulum entre Saturno y Luna, Tulum Centro|m|0.95
ddefdbac-4518-4b62-9f43-fb7c9704d8f7|El Chino|20.2096|-87.468353|seafood_restaurant|Calle Luna Nte. MZ 2-LT 2|m|0.98
1ef91d68-f842-4a8a-97a2-e2da0e8df91f|La Barracuda|20.209463|-87.468552|seafood_restaurant|Av. Tulum MZ 2 LT 3, Tulum Centro|m|0.96
8f90552a-ba57-4078-8849-a3704ced1a9e|El comal francés|20.2092|-87.469208|taco_restaurant|calle Saturno y luna, Av. Tulum MZ 2 L.7|m|0.98
6b88a6ec-982c-4ce3-a1eb-8af768b946f9|Burrito Amor|20.209461|-87.471138|mexican_restaurant|Av. Kukulkan & Xcaret, Tulum Centro|m|1.0
41fa41ff-9adc-4e8d-82b9-d674a6d33925|Tika Curryngrill|20.209372|-87.470665|indian_restaurant|Asteroide Oriente esq. Satélite Sur|m|0.94
dde19472-716e-4713-86c0-71fbd8cde831|Focaccia pizzería italiana|20.209372|-87.470665|pizza_restaurant|avenida kukulka entre avenida tulum y calle xcaret parque palma central|m|0.91
ab5f9921-8601-464c-a363-77b51385d6bb|Palma Central|20.20916|-87.471092|food_truck_stand|Av. Kukulkan 6|m|0.98
eeef2a99-c56b-49c4-9bef-904e8757df63|María Tequila, Cantina & Bar|20.208914|-87.470863|bar||m|0.97
c6a93852-915b-45f5-911c-d7accee45b98|Pasha|20.209085|-87.46991|turkish_restaurant|CALLE SARTURNO NORTE 0|m|0.99
e13ab89f-647f-42a1-b315-f1418a6eb194|Café Hunab Ku|20.207911|-87.47123|cafe|Avenida Kukulkán 35|m|0.98
2d0be89a-3b22-470f-8a3f-bfafbe7c3c7a|La Hydra by Gigi Pizzería & Cinema|20.207651|-87.470932|italian_restaurant|Calle Mercurio Pte.|m|0.99
aafcea10-e4c6-4fe3-a748-1faa565ade2a|Pescaderia estradita IMSS|20.207314|-87.46981|seafood_restaurant|Ontario 6|m|0.93
bc5032d1-61ef-4acf-8f73-739d3f0a8146|Casa Mia|20.206106|-87.47049|bar|Av. Kukulcán a dos cuadras de la Av. Tulum|m|0.95
6158bd55-ae16-4770-9433-e3bff5d1c93e|La Taque Tulum|20.206207|-87.471397|taco_restaurant|Calle Palenque entre Ontario y Zacbeh|m|0.93
de06812f-4a86-46bb-bbcb-766a7c38b6ab|El Agavero Tulum|20.204739|-87.472099|mexican_restaurant|C. Asuncion. Veleta|m|0.99
4cb0ddd4-504c-48a5-b6ee-42bdcc19be81|La Pizzine|20.202963|-87.473236|pizza_restaurant|calle 7 SUR y calle 14|m|0.97
f97b3909-7733-4844-9fd0-512471e3e4e3|Kukuruxo Gelato|20.20347|-87.47139|restaurant|Calle 7 Sur, Bohemian La Veleta Local 6|m|0.9
5c491a54-8255-4c71-8da1-e781c309b1ea|Il bacaro La Veleta Tulum|20.20286|-87.473534|italian_restaurant|C. 7 Sur|m|0.96
44173084-41e2-4209-819d-593003ed7e91|TacoBish|20.202578|-87.47393|mexican_restaurant|Calle 7 Sur Esquina con Calle 12 Sur, La Veleta|m|0.91
90c48db0-a4f9-4c36-8091-ae486e14c413|Mistico Garden|20.202175|-87.47522|cocktail_bar|colonia la veleta, Tulum, 77760|m|0.92
5a6ae3f8-ed5e-455a-9f80-af2c99973276|El Galán|20.199358|-87.47403|caribbean_restaurant|C. 10 Sur|m|0.99
4a7bf8e6-2b4b-4588-a03c-9ba11e3506c9|La Consentida|20.200487|-87.473198|italian_restaurant|Calle 12 Sur,Prolongación Av Guardianes Mayas, Col.La Veleta|m|0.98
4936aa5b-cf36-413b-8223-c62289b244a3|Curry Thai Restaurant|20.20019|-87.470367|thai_restaurant|Calle 7 sur  La Veleta|m|0.97
335b017d-17f5-4d36-9cef-aa9db4b937bd|The Pitted Date|20.199797|-87.46312|vegetarian_restaurant|Paseo zama mza 26 lote 185 fraccionamiento, Aldea Zama|m|0.99
625781ed-8cd1-4277-af44-de8c4ee424bc|Xibak Tulum|20.20027|-87.463409|restaurant|Itzamna, Aldea Zama 178|m|0.97
39ea07d9-d158-4f7e-b5a1-c9688b2e6892|Kokoro Tulum|20.203564|-87.460258|sushi_restaurant|Av Balam Dzakab Copal, Aldea Zama|m|0.98
18282280-df46-41b7-8cb6-3be8929981aa|Fitalicious|20.199507|-87.462524|vegetarian_restaurant|Andador Paseo Zama MZ 26 LT 166, Aldea Zama|m|1.0
53cb2a67-6376-4259-aba1-d7b27ed04944|Mamazul Tulum Mezcaleria|20.1998|-87.460754|cocktail_bar|Aldea Zama, And. Kambul entre Andador Kaan y Calle Ixchel|m|1.0
fbc239dc-3a30-4ad9-a608-df3fb8ca7100|Muuyal Rooftop|20.200432|-87.457024|bar_and_grill_restaurant|Calle Balam Dzakab, Aldea Zama 7|m|0.93
148dca6f-a698-44c5-aa08-4b06448149c4|Bhanu Sky Kitchen|20.20138|-87.451134|wine_bar|AV. ITZAMNA POLÍGONO 0014, LOTE 1-11|M|0.91
e817e22d-9c88-4d26-9ad4-a5e98be8cd99|Alma Verde Tulum|20.2041|-87.450111|health_food_restaurant|Av. Coba Sur-local 1A|m|0.99
14b95639-2a85-4474-9ce0-d78e7e538296|Ático Rooftop Bar and Lounge|20.205294|-87.450363|cocktail_bar|Av. Coba Sur Mz 5 Smz 1 Region 14|m|0.97
4a26ccfa-255f-4e00-86cd-4530624fd8db|Casa Sofia Tulum|20.206127|-87.450653|italian_restaurant|Avenida Coba|m|0.94
5435ded5-1d07-40c6-9d19-e663e3aa7d90|Restaurante Estrada|20.209055|-87.458397|seafood_restaurant|C. Centauro Sur entre Calle Gama Ote. y Asteroide, Tulum Centro|m|0.96
d524ae4d-e4f1-4d69-ad68-6c5e00c6b72c|TFT - Barnearme|20.209749|-87.457153|food_truck_stand|Avenida Satélite Sur 5|m|0.96
b40fd182-49fc-4efe-a10b-235a42a59af1|Tika Curryngrill|20.208956|-87.457291|indian_restaurant|Asteroide Oriente esq. Satélite Sur|m|0.9
73ff5b8b-cf76-4dfd-9ee6-fa1629da99ed|Liefs Tulum|20.207157|-87.450829|cafe|Av. Coba 107|m|0.95
ff00e130-eb4f-4b73-9988-95e7bfcb9e81|Siete Fuegos Tulum|20.208368|-87.451408|barbecue_restaurant|Av. Coba 107|m|0.98
127dade8-2449-45e6-a14e-3ac6a6ba93c3|Escama Tulum|20.20834|-87.451431|seafood_restaurant|Av. Coba entre Transito y Chedraui|m|0.99
c99319cf-a0de-4a33-920a-6f7012882e2f|Nido|20.21051|-87.45311|mexican_restaurant|Prana Boutique Hotel|m|0.94
34d1e772-1fd3-4664-8fd8-80e1b55f647e|El capitan|20.210358|-87.452057|seafood_restaurant|Av. Coba entre asteroides y mercurio, Tulum Centro|m|0.98
b9aa7e5b-1ef8-4212-88d1-678e0ff5fd62|Boston's Tulum|20.211971|-87.4524|sports_bar|Chedraui, Av. Coba sur, entre Venus Oriente y Neptuno. Región 11 Manzana 16 Lote 9 A un costado de|m|0.98
20d48b1e-8566-4b04-97a1-94d6e34f8204|Papaya Pizza and Co|20.213442|-87.45623|pizza_restaurant|Av. Tulum, Tulum Centro|m|0.97
eea9cb32-5c83-489f-bb36-8ef9dbb37395|Botanica Garden Cafe|20.212404|-87.456131|cafe|Andromeda Ote MZ 16 LT 23, Tulum Centro|m|1.0
4dbf95ae-8e6a-4df6-8c8e-325dbc596eb4|India Express Curry House|20.211359|-87.457329|indian_restaurant|Calle Sol Ote. MZ 19 LT 9-Local 1, Tulum Centro|m|0.95
e712c90e-a83d-499e-841e-7ac4f9e4fca9|La Vegan Taquería|20.211327|-87.458054|vegetarian_restaurant|Satélite Sur SM 15 LT 6, Tulum Centro|m|0.96
e7105543-13a8-4d75-941c-60e3a8cbd988|Taqueria Honorio|20.21151|-87.457863|mexican_restaurant|Satélite Sur 19|m|0.99
bbd48dad-923e-4d15-b039-5e7fa5d3b86e|DelCielo Tulum|20.211971|-87.458305|cafe|Satélite Sur 5|m|0.97
cf3a6133-2c0c-4c35-b94d-6fbef828302c|Fonda Huauzontle|20.212618|-87.457695|mexican_restaurant|Av. Tulum 913|m|0.95
bf6e6169-b8f8-40a4-8662-d2a0a481cbdc|La Condesa TULUM|20.211981|-87.457848|bar|Calle Andromeda Ote.|m|0.91
c0997ce5-d922-4da4-83be-022353be6857|Las Cazuelas|20.213202|-87.457016|mexican_restaurant|Géminis Nte., Tulum Centro|m|0.93
104eff70-118c-4c6a-a12f-8832e68c3623|Tacos Many's Tulum|20.213457|-87.458633|taco_restaurant|Barber Shop, Satélite con polar Enfrente de Eduardos|m|0.91
ae18722d-c0de-4fdd-865b-b82900c8874d|El Sudaca (Parrilla Argentina)🇦🇷|20.213282|-87.458946|argentine_restaurant|Calle Polar Pte. 681|m|0.96
f92317c1-ead7-4ea5-a20b-9f03bc7a7e1d|La Trattoria da Mauri|20.213057|-87.459251|italian_restaurant|Debajo del hotel Addy, Calle polar Oriente mza 005 lote 001-01, SM 003 entre satelite y orion norte|m|0.94
6a8e50fb-4dc9-49d0-854c-ccd850d5b994|Mestixa Tulum|20.213167|-87.458755|mexican_restaurant|Av satélite Entre Av. Tulum, Calle Polar Pte. y|m|0.98
b065eb5d-0705-45d6-92e3-0383a2615b49|Acqua & Farina|20.212818|-87.458611|italian_restaurant|Av. Satelite, Tulum Centro|m|0.98
371db386-ce86-4346-aaf5-4e6407f73fec|Juice Lover Tulum|20.212542|-87.458862|mexican_restaurant|Av. Tulum 89|m|0.93
b47c9cc1-5f68-4d75-9e99-cce2d9200559|The Good Burger Tulum|20.212322|-87.458618|burger_restaurant|Av. Tulum, Tulum Centro|m|0.99
542859dd-a5e7-4c75-a0e0-cf281c02809b|Cafeína Tulum|20.212139|-87.459152|cafe|Av. Tulum entre centauro Sur y avenida satélite sur, Tulum Centro|m|0.97
22f0c35c-33c6-42a2-bfc5-f49dbee16967|Pizzería Piola|20.21233|-87.459694|pizza_restaurant|AVENIDA TULUM|m|0.92
66ed034f-4db9-4025-960a-231fb67d3fa9|El Takazo Jr|20.212341|-87.462006|mexican_restaurant|Beta Norte, Calle Polar Pte. con|m|0.97
5b5dd6a6-8879-4196-a7c5-11a6f36688b2|La Braceria Tulum|20.212097|-87.461983|steakhouse|Calle Polar Pte, Calle Beta Nte. 701|m|0.99
d7b4199d-5495-4146-8b3c-b1a05e3158cb|Rotanjelie|20.211897|-87.461868|mexican_restaurant|Calle Beta Nte. 2|m|0.93
d522e7ec-bb6e-4119-9ff0-ddc5b77b9bba|GAIAD|20.211929|-87.461777|mexican_restaurant|Calle Orión Sur 13|m|0.92
f772e1d0-7469-4ee2-8c29-b269a292bb13|Santino Bar|20.211937|-87.461296|bar|Av. Tulum entre orion sur y beta norte, Tulum Centro|m|0.97
9aa8bc56-4a35-47d3-8369-dbdacd40dfa8|El Ranchero de Tulum|20.212603|-87.461327|taco_restaurant||m|0.93
d764d6be-ea7e-4c25-b991-7b1284713b8a|El Mariachi Loco|20.212063|-87.460648|mexican_restaurant|Tulum Centro|m|0.98
db172868-8425-4723-99b6-14f3dec8e8a4|Tropi-Q|20.211443|-87.460625|restaurant|CALLE ORION SUR|m|0.96
353c8214-0f0f-4fff-880b-bfbb6342eb4b|La Gloria de Don Pepe|20.211117|-87.460632|tapas_bar|Orion Sur, Andromeda Ote 57 Esquina|m|1.0
4f5c2449-0c32-4f4f-9d49-3f49c1cb4c96|Bonita Tulum's Burger Bar|20.211113|-87.461655|burger_restaurant|C. Beta Sur, Tulum Centro|m|0.99
e23b3364-92ad-4ab2-a867-622a1c3e8ffa|Terraza Tulum|20.211123|-87.461571|restaurant|CALLE BETA SUR|m|0.9
a5525452-d3b2-4ce5-81dc-0798f6a3ed6d|Il Bocconcino|20.211737|-87.461418|italian_restaurant|AVENIDA TULUM 0|m|1.0
6043cca8-cf4a-47f3-a776-fef074822c0e|One Tulum|20.211664|-87.461868|pub|Avenida Tulum 1|m|0.92
bc848e3e-a6e7-437d-9b2d-6f8d0292ab89|Babel Cafe|20.211405|-87.46254|cafe|Av. Tulum, Tulum Centro|m|0.98
d8660b5b-802c-4161-b952-dad542d370b7|Pan Tulum|20.211292|-87.462692|mexican_restaurant|Av. Tulum, Tulum Centro|m|0.98
5b43ab92-2a40-40c3-ac03-ddb1b0bd1c8d|La Hoja Verde|20.211269|-87.461716|vegetarian_restaurant|Beta Sur S/N, Tulum Centro|m|1.0
52f96eb4-5261-4981-b646-d6efcef81614|Fastfood El Pollo Bronco|20.211275|-87.461792|mexican_restaurant|Av. Tulum s/n|m|0.99
1485543b-308f-49d5-a983-6ff7e81a4661|El Bajon Vegan Tacos|20.210518|-87.460304|taco_restaurant|esquina con, Calle Sol, C. Orión Sur|m|1.0
ff1be62d-6e24-424c-a8a9-07d5ed389d9d|Suculenta Tulum|20.210318|-87.460144|mexican_restaurant|Calle Sol Oriente, C. Orión Sur esquina|m|0.97
d41c60c0-d1dd-42ee-9504-c6a6df09971f|La Pebeta Tulum|20.2106|-87.460251|restaurant|Calle Orión Sur 13|m|0.96
397a4d3c-b39a-47bd-b0ac-71c8f2054bbe|Onyx Tulum|20.211405|-87.460548|restaurant|M4 L09-1, C. Orión Sur entre Calle Andromeda y Av. Tulum, Tulum Centro|m|0.98
be3190f0-5f89-458c-af98-533229ffb23c|Restaurant Caribe Mexicano|20.211679|-87.460556|mexican_restaurant|Tulum Centro|m|0.97
09accbb1-a17c-446a-9fd0-f8d918c75a9e|Aldo's Gelato|20.211693|-87.460602|gelato_shop|Av. Tulum OTE, Orion Sur / Sentauro Sur, Tulum Centro|m|0.97
55324cc1-6271-4d48-bdd3-309abd33ca6c|Don Cafeto|20.211767|-87.460396|cafe|Av. Tulum, Tulum Centro|m|1.0
2f5ca983-3937-48ea-92d8-7bdf02035c02|Horus Tulum|20.211842|-87.460197|cocktail_bar|Av. Tulum entre CENTAURIO Y ORION SUR, Tulum Centro|m|0.91
dfedd5c2-3340-45e7-90e7-16f231ddf7b0|Mistico Shisha Bar|20.211267|-87.459557|hookah_bar|calle andromeda oriente entre centauro sur y orion sur|m|0.98
f9fc906f-afa6-4f78-a80f-613287854994|La Negra Tomasa|20.211107|-87.459953|seafood_restaurant|Andromeda Ote 14|m|1.0
950692af-0d52-40e9-98cd-2e1fc05dc054|Kay Nah|20.211006|-87.459023|restaurant|C. Centauro Sur 249|m|1.0
b6831e04-18c7-46c0-bd29-f5c0238600aa|El Bacaro|20.211145|-87.459152|italian_restaurant|C. Centauro Sur 18|m|0.99
ebddb953-40ca-4a5f-bd14-06fc6f674538|La Brasa Tulum|20.211226|-87.459099|argentine_restaurant|Calle Centauro Sur, Calle Sol Ote. entre calles Andromeda|m|0.98
f43eb9ba-f4a1-495c-a565-966c7fcb4351|La Tortería Tulum / Streetfood Tulum|20.21129|-87.459129|taco_restaurant|C. Centauro Sur 13|m|0.97
9acd0f64-20d4-49a4-bbe8-fc3735967ed4|Mercado Centauro|20.211327|-87.459099|latin_american_restaurant|C. Centauro Sur 13|m|0.97
98c45b38-477e-4bca-9932-43df7dd81909|El Milagrito|20.211779|-87.459297|mexican_restaurant|C. Centauro Sur 249|m|0.99
a203c073-42fa-48fe-a01e-e153c892823b|Batey Mojito and Guarapo Bar|20.211767|-87.459259|cocktail_bar|C. Centauro Sur, Tulum Centro|m|0.99
c5b572c5-2427-45b8-aa4a-26e8f1175792|Sky Bar Tulum|20.211716|-87.459061|wine_bar|Calle Orión Sur 13|m|0.94
fe3dafa5-174f-4325-814f-807e75b0ea1d|Amores Mezcaleria|20.211538|-87.45919|cocktail_bar|CALLE CENTAURO SUR 0|m|0.94
09b54c80-b232-44f6-8f3e-b8800bf60b86|Casa escondida Tulum|20.211739|-87.458961|restaurant|Satélite, Andromeda Ote entre Calle Centauro Sur|m|0.94
854b265d-f23e-494a-b64f-ede2e2ba269c|Burritos street Tulum|20.210066|-87.459457|mexican_restaurant|Venus Ote. 67, entre Orión sur y Centauro sur|m|0.91
a2d0a9fa-530a-4442-8a93-77274e4c2ed9|La Parrillada SteakHouse|20.209866|-87.4599|steakhouse|C. Orión Sur, Tulum Centro|m|0.98
42c2658f-6df5-483a-ae37-2270eb13caa8|Las BBQ Tulum|20.209536|-87.459869|barbecue_restaurant|C. Orión Sur 340|m|0.94
184b9af8-238f-4313-9493-f53b4a4a59cf|Viva Mexico Cabrones|20.20834|-87.459358|mexican_restaurant|C. Asteroide, Tulum Centro|m|0.96
69f63ebd-9e37-4877-a8af-f989f3da436d|Barbacoa Cambray|20.20715|-87.461143|taco_restaurant|Mercurio Ote, C. Osiris Sur &|m|0.92
d5eb9e08-07c7-406a-ae37-a615874b96cb|Las Trancas|20.208679|-87.462364|mexican_restaurant|Neptuno Ote., Tulum Centro|m|0.94
8aaf519f-643c-46cd-b018-7aadecb6a89c|la picadita Jarocha|20.21002|-87.465576|mexican_restaurant|Calle Júpiter Sur & Av. Tulum, Tulum Centro|m|0.95
9928e27c-f4e6-4767-b624-e05d444155da|Sole Cantina|20.210007|-87.465775|cocktail_bar|Av. Tulum 7|m|0.98
00d2dad7-09e8-4a2a-8893-0c064e5d3e8c|El Pez Nativo|20.210079|-87.466248|italian_restaurant|AVENIDA TULUM|m|0.92
478e8406-f5c4-4980-8e26-c470ab35f4fe|Antojitos La Chiapaneca|20.209885|-87.466896|mexican_restaurant|AVENIDA TULUM|m|0.99
b701676a-2017-4020-840d-b92d370bca2f|Crazy Pizza|20.210278|-87.466026|pizza_restaurant|Tulum Centro|m|0.9
d4b83867-2d31-4750-9a83-40b4e402ef91|Mani Pizza's|20.21155|-87.465866|pizza_restaurant|Calle Sagitario Pte., Tulum Centro|m|0.91
f8ae7089-3cef-4445-ba92-bd6d82abb2c6|The Restaurant at ZAMAS|20.211374|-87.464905|restaurant|1, KM 5 CAMINO DE ACCESO CARRETERA TULUM RUINAS-PUNTA ALLEN REGION 01 MZ 01 LT 52|m|0.98
14ce61d9-2422-439a-8377-f9e716544dea|Aguacate Limon|20.211357|-87.46508|vegetarian_restaurant|Calle Polar Poniente 11|m|0.91
7387494a-604b-46b0-bb05-d54a70af4de4|Cha Cha Cha Restaurante y Bar|20.211258|-87.465286|cafe|Detrás del ADO, Calle Polar Pte., Tulum Centro|m|0.98
45c4d967-5102-4397-af52-ba5ff19a951f|Casa María tulum pueblo|20.21093|-87.465561|restaurant|Calle Polar Poniente 11|m|0.97
14431ca9-f948-4c26-aa35-f999cc0b5022|Charlie's|20.210514|-87.465286|mexican_restaurant|Av. Tulum 7|m|1.0
030175dd-d44b-4986-9b10-46a588304ac3|Carnitas Merchant|20.210281|-87.464874|mexican_restaurant|frente a la terminal del ADO, Av. Tulum entre jupiter y alfa sur, Tulum Centro|m|0.96
ff4219ef-e3d6-4ac5-898c-3186718e6557|Encanto Cantina|20.210266|-87.464943|bar|Av. Tulum 21|m|0.99
f1e16a0b-2d8a-428c-bb56-8fa14034e764|Burgerito|20.210255|-87.465034|burger_restaurant|Av. Tulum 21|m|0.99
28a790f9-c0fd-4a96-8960-f7a4aa7fe645|Umi Sushi Mix|20.210253|-87.465027|sushi_restaurant|Av. Tulum 21|m|0.98
0643fa1f-3c7f-4a0f-8ab9-d7cca6c32872|Tres Galeones Restaurant|20.21052|-87.464493|mexican_restaurant|AVENIDA TULUM|m|0.98
5a14e9cc-898e-4daa-8a6b-869e6fb1e974|Las Margaritas Tulum|20.210335|-87.46476|mexican_restaurant|Avenida Tulum Entre Jupiter sur, C. Alfa Sur y|m|0.97
c2b2269e-b279-404b-90b5-00ba942461d0|Follow That Dream Lounge Tulum|20.210878|-87.463211|restaurant|Av. 5 Sur - Local 4B|m|0.91
4eaa839a-fcd2-4f0a-b55d-8ed1f760e7f1|Cocina Suku'un|20.210878|-87.463234|seafood_restaurant|En la calle Venus Oriente entre calle Sol Oriente y Neptuno Oriente., Tulum, 77760|m|0.93
81ef8e9b-44d9-43bc-85c0-82c3d8593256|ConAmor La Tienda|20.211712|-87.463501|vegetarian_restaurant|Calle Polar Pte., Tulum Centro|m|0.98
6c097205-7dd4-4a30-b596-ffd1c1543d2b|UNO Japanese Noodles - Tulum|20.21143|-87.463776|japanese_restaurant|Calle Alfa Nte., Tulum Centro|m|0.99
7539c51e-1497-4396-95cc-60e87d6f1721|Laylo Tulum Vegan Lounge|20.211462|-87.464157|vegetarian_restaurant|con, Calle Polar Pte, Calle Alfa Nte. SM Esquina, Tulum Centro|m|0.96
74399fd6-61bb-459f-aa67-49af5e990fb1|EstaciÓN Ramen Tulum|20.213055|-87.465195|japanese_restaurant|Mega Nte. MZ 15 LT 15, entre 2 PONIENTE Y 4 PONIENTE, Tulum Centro|m|0.9
b090e829-06c9-468a-bda8-04b4dfd21cdf|Pescadería La Pigua|20.215118|-87.465576|seafood_restaurant|Le Xiu 17|m|0.93
fd52760d-ddb9-45f0-bcbe-2c8874546498|Pozolería La Mexicanita|20.215813|-87.464615|mexican_restaurant|Avenida Ook'ot Entre Calle Alfa y, Calle Osiris Nte.|m|0.99
9f17b380-8d9f-4030-9edc-7300a997ed95|La Fonda Tulum|20.217169|-87.460175|italian_restaurant|CALLE SATELITE NORTE 0 Edificio LA FONDA TULUM|m|0.97
b63e0727-7116-42da-9a51-6e2382ff3a11|Los Morros Tulum|20.215715|-87.462463|seafood_restaurant|Calle Tun-Kul entre Orion, Calle Beta Nte. y|m|1.0
7fdb957e-796c-4f5b-b456-23aad54cdbd7|Tulumcito|20.215889|-87.462349|restaurant|Calle Orión Norte & Tun - Kul, Tulum Centro|m|0.92
45c602df-ea56-4955-8fc7-ad957c2392ec|San Carnitas|20.216148|-87.461052|mexican_restaurant|calle centauro norte, Tun - Kul|m|0.98
a30e321b-bd88-4d2a-8b58-9c1ee47bfbc2|Taqueria Díaz|20.215794|-87.460686|mexican_restaurant|Taqueria Díaz Grill 100%, Kiis Con Centauro Tulum, Centro|m|0.95
8213b427-0b78-4822-bc98-c73e512b85dc|Souvlaki Deli|20.214987|-87.459343|restaurant|Souvlaki Deli, Satélite Sur|m|0.93
3b5450f9-2b49-4449-8e2d-6620e73dcabb|El Asadero Tulum|20.214077|-87.459053|latin_american_restaurant|Av. Satelite Nte. Mz 23 Lt.5 entre Sagitario y, Calle 2 Ote Edificio EL ASADERO|m|0.99
f0532b51-3e3c-45d3-ac94-9bf5e92c33f5|Taqueria Maya|20.213692|-87.459457|mexican_restaurant|Calle Sagitario Pte. 674|m|0.93
9a4e6a75-135c-4c98-a103-0cacdcb4431f|Mil Amores Restaurante|20.213718|-87.458946|mexican_restaurant|CALLE SATELITE NORTE 0|m|0.97
d45ca5d0-4767-4246-b64e-3cc2783cc78c|Sabor de Mar|20.214155|-87.457954|seafood_restaurant|Calle Sagitario Ote. s/n, entre avenida Satélite y calle Géminis|m|0.99
ebc401ba-9ebf-45ea-ab21-a4cb8d3a9c23|Ola Taco|20.213787|-87.457001|taco_restaurant|Calle Polar Pte. mz7 lt 15|m|0.95
3c6274dc-d53f-4920-83e8-8c5059abc24f|El Cayuco Tulum|20.214018|-87.456589|seafood_restaurant|Guerra de castas, Tulum Centro|m|0.99
898f72b3-a0dd-47b3-a641-abcf395ba553|Café K anaab|20.216324|-87.455826|cafe|Guerra de Castas, C. 4 Pte., Tulum Centro|m|0.97
0e0af9b2-3d61-4895-9380-fb2e920632f6|Restaurante Suspiro|20.216288|-87.454201|seafood_restaurant|Av. Coba MZ 36 LT 4 and 5, Tulum Centro|m|1.0
c70525d1-00cc-485e-be29-eae0b1b1fbbb|Alfonsina Coffee Tulum|20.215015|-87.455093|cafe|77760 GUERRA DE CASTAS, Tulum Centro|m|0.98
be9c1eb7-4e48-4e86-a4be-858a9345d3b6|Kitchen Table|20.213799|-87.455017|restaurant|Avenida Tulum 6|m|0.97
151fc515-fd28-42f2-aa81-8a9600415d3a|Casa Empanada Tulum|20.213816|-87.453384|latin_american_restaurant|esquina, Av Cobá sur, Av. Tulum s/n-L2|m|0.96
df611df6-bd2d-46e9-9211-91cc4d3a2a2a|La Campechanita|20.214703|-87.453438|taco_restaurant|av. Tulum, Av. Coba con|m|0.91
b53ff690-6e11-4bac-8795-56f7bd25c30f|La Coqueta|20.214569|-87.45359|mexican_restaurant|Av. Coba Mz 36-Lt 4|m|0.98
f7886fe8-17b1-407a-88b5-063d4074a541|Burger King Tulum|20.215355|-87.450562|burger_restaurant|CARRETERA TULUM-CANCUN, SIN NÚMERO ENTRE CALLE UNO NORTE Y CALLE UNO NORTE BIS, MZ 005 LT 009|m|0.98
826082d7-79e2-40b8-9bd2-dabfd5e303a1|Domino's|20.214905|-87.451759|pizza_restaurant|Car Fed Tulum Cancun Mz 3 L2|m|0.99
cd1e9e06-e4bc-4232-87a4-6134eb0be1a1|Poc Chuk Las Mestizas|20.214672|-87.471519|mexican_restaurant|avenida la selva con calle Jaguar|m|0.91
2c095043-98cb-450c-af8a-fd1525702311|Aroma Cafe Tulum|20.214127|-87.4785|cafe|Av. 1 15|m|0.99
f3779ec0-889a-4055-9fca-cdccf1441053|Cetli|20.23007|-87.458916|mexican_restaurant|Carretera 109 Tulum Coba Km 2.5, Tulum, MX-ROO, 77760|m|0.98
8744ada6-e3da-45ff-a4bb-61c80c3b00d6|Cervecería Tulum|20.232042|-87.423347|latin_american_restaurant|Parque Nacional del Jaguar, Carretera Cancún - Chetumal Km 230 Local A, Frente a Caleta Tankah, Tulum, MX-ROO, 77789|m|1.0
3cb9fce6-4871-4b4e-9bf1-bc27490ee799|Revolución Pancho Villa|20.214243|-87.42897|bar|Playa Maya|m|0.96
6740508e-a4f3-4333-bfcc-2a978e325b1d|Restaurante El Habanero Ruinas|20.219183|-87.438217|mexican_restaurant|Ruinas de Tulum, Avenida Tulum LT crucero|m|0.95
980c2a3d-b625-4c72-8717-79555f257118|Cocina Económica El Rincon de la Tia|20.219355|-87.437767|mexican_restaurant|CALLE|m|0.97
cd412847-7a0d-4bed-9fbc-c5c95bb7a1e1|Frosty's|20.217993|-87.436668|mexican_restaurant|Carr. Tulum - Cancún 121|m|0.94
ab8c0dfc-4c6f-409c-828b-f47ca0a53242|Don Cafeto Tulum Ruinas|20.217117|-87.435768|cafe||m|0.95
2774228f-b43a-4c72-87c2-3926425447d2|Hunab Rooftop Bar|20.203779|-87.449776|bar|Avenida Coba, Aldea Zama 77760|m|1.0
100733d2-6ced-4edb-8104-2fea66daea14|Ramon's|20.199457|-87.435631|seafood_restaurant|Parque del Jaguar, Av. Boca Paila Km. 1.5|m|0.9
2aa17754-1414-41a9-a8fc-f3f2deb1b5d8|Revolución Pancho Villa|20.20289|-87.432152|bar|Playa Maya|m|0.99
4cfa95e9-7063-4d32-9ea1-32fdd8ad8eb5|Cleo Tulum|20.199177|-87.435867|caribbean_restaurant|Av. Boca Paila km 1.5|m|0.91
737052d4-deac-4be3-a123-5d36fea1d6f5|CASA MARIA Mexican Grill|20.195581|-87.438202|mexican_restaurant|Carretera Boca Paila Tulum Ruinas|m|0.99
f9060379-2760-473d-97cf-e801e7dbcb94|Mi Amor Restaurant|20.194202|-87.439346|mexican_restaurant|Carr. Tulum-Boca Paila Km. 4.1|m|1.0
e8904bd9-d8c6-4d7c-bd23-3e31d82b3b13|Moro by Our Habitas|20.185347|-87.443893|latin_american_restaurant|Carretera Boca Paila, km 4.5|m|0.95
2bbc6c7f-f170-4f90-942e-41b5686cc0e1|Kin Toh|20.179508|-87.44577|asian_fusion_restaurant|Carretera Tulum-Punta Allen KM 5|m|1.0
c81582e0-c8aa-40f5-b3a4-9c174a536bc6|Tseen Ja|20.178656|-87.445908|japanese_restaurant|Carretera Tulum-Punta Allen KM 5|m|0.99
74b97b4a-ddeb-4964-b046-67cd68181ee4|Itzam-na Restaurante Mexicano|20.178053|-87.446457|mexican_restaurant|Carretera Tulum-Punta Allen KM 5 77780 Km 5 zona Hotelera, \n|m|0.96
69f40d7b-898b-4487-937b-1b85325311d7|Mivida|20.177662|-87.44635|bar_and_grill_restaurant|Carretera Tulum-Boca Paila Km 3,5|m|0.99
778347d0-1f41-432f-a5d2-65a52317bdde|Boccanera Pizzería y Cervecería|20.177658|-87.446518|pizza_restaurant|Carretera Tulum Ruinas Boca Paila km 4|m|0.94
cc6d79b0-b3a6-4017-b352-53f1e12177ca|Puro Corazón|20.177488|-87.446548|mexican_restaurant|CARRETERA TULUM- PUNTA ALEN KM 5.5 POB TULUM|m|0.98
e3f92f10-743f-4174-90df-0a0cf2a2a901|Mateo's Mexican Grill|20.176458|-87.447044|mexican_restaurant|Boca Paila KM 5|m|0.99
5bf7bff7-30d5-403c-b7da-4177468ae575|Zamas Beach Restaurant|20.175657|-87.446655|restaurant|QROO 15, Tulum Beach|m|0.92
$rows$, E'\n')) l where l <> '') t
on conflict (id) do nothing;
