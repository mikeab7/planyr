-- NOTE: applied to production 2026-12-08 as a curated subset (317 rows); a few rows in this file may not be in production. Idempotent either way.
-- Joao Pessoa, Paraiba, Brazil: 322 of 2,357 scanned Overture 2026-11-18.0 places, confidence >= 0.95, restaurants/bars/cafes only (bakeries, kiosks, ice-cream, chocolate and fast-food counters left out), inside João Pessoa only (Bayeux/Cabedelo/Santa Rita/Conde, shopping-mall kiosks and delivery-kitchen entries left out). Added 2026-12-08 (owner, travelling).
-- Compact rows: id|name|lat|lon|category|address|source(m=meta,M=Microsoft,A=AllThePlaces)|confidence. Idempotent. Undo: delete from food_places where metro = 'Joao Pessoa' and source <> 'manual';
insert into food_places(id,name,lat,lon,metro,category,cuisine,address,source,source_licence,confidence)
select f[1],f[2],f[3]::float8,f[4]::float8,'Joao Pessoa',f[5],f[5],nullif(f[6],''),
 case f[7] when 'm' then 'meta' when 'F' then 'Foursquare' when 'A' then 'AllThePlaces' when 'M' then 'Microsoft' else f[7] end,
 case f[7] when 'F' then 'Apache-2.0' when 'A' then 'CC0-1.0' else 'CDLA-Permissive-2.0' end, f[8]::float8
from (select string_to_array(l,'|') f from unnest(string_to_array($rows$
b12422b8-4be9-4f89-a715-958111b4ce08|Seu Téta|-7.142791|-34.910519|restaurant|R. Cel. Joca Velho|m|0.95
e66e7d55-e08e-44e1-a51d-e78cfa5ecf58|La Saborear Lanchonete e Pizzaria|-7.161383|-34.894604|pizza_restaurant|R. Joselino dos Santos|m|0.98
d1b1476b-00bc-4ba3-ad1b-bd25cbdce666|Zecas Restaurante e Churrascaria|-7.17875|-34.916748|brazilian_restaurant|R. dos Enfermeiras, 544|m|0.99
1586c782-ce82-4d92-b23e-27b349acc418|Churrascaria Do Jarbas|-7.19572|-34.887432|brazilian_restaurant|Av. Eng. Elson Gouveia Falcone, 296, João Pessoa, BR-PB, 58077174|m|0.95
6f485c05-f543-47b8-9723-427bee7f774f|Goiamum do Nininho|-7.179353|-34.873016|buffet_restaurant|Av. Pres. Juscelino Kubitscheck, 81|m|0.96
6f736e07-2544-4995-8639-b0a333f54761|Tia Graça Lanches|-7.183558|-34.871838|brazilian_restaurant|R. Ten. Severino Gomes Pereira, 198|m|0.95
3d2fa156-cd94-4809-83d8-cff19c2f1b17|Mansão Music Bar|-7.17954|-34.871132|bar|Av. Pres. Juscelino Kubitscheck, 265|m|0.96
af084c2e-7a26-4ea0-a951-8a087b218ff5|Container Bar PB|-7.17859|-34.864391|bar|R. Abelardo Targino da Fonseca, 127|m|0.98
63e9f0b9-164d-464e-bcc5-2c9cc4cf9c45|Dory's Bar|-7.177938|-34.862453|bar|R. Praia de Tambaú, 12|m|0.98
e24f4b78-fd69-4ea0-ad83-e54013b30451|Basile Massas & Vinhos|-7.181121|-34.86227|italian_restaurant|R. Manoel Francisco de Melo, 333|m|0.98
12296b41-59d0-471a-803e-fcc7b5e470b7|Feijoada na Tigela|-7.18269|-34.85989|brazilian_restaurant|Rua Adalgisa Carneiro Cavalcante, 684-774|m|0.96
4c5de0dd-f1ce-4f68-bc0e-a7162b7f593b|Peixada Cuiá|-7.182857|-34.859348|seafood_restaurant|R. Waldemar Dornelas dos Santos, 46|m|0.97
9c537e03-d215-43f9-81fd-d9aaab109688|Restaurante e Chopperia do Gil|-7.20597|-34.853645|bar|R. Flodoaldo Peixoto Filho, 121|m|0.98
50992691-b82d-4e68-a335-6a4b679e8538|Espetinho Do Gil Filho|-7.215121|-34.846622|bar|Rua Fernando Antonio da Silva Oliveira, 201|m|0.98
e860fed4-5fba-4922-8212-40bee4edae58|Espetinho Do Gil Filho|-7.203251|-34.848682|bar|Rua Fernando Antônio da Silva Oliveira, 201|m|0.99
30f3a717-1ed2-429b-b755-64ae178bfe05|Espetinho do Tantino|-7.183825|-34.847237|brazilian_restaurant|Rua Comerciante Alfredo Ferreira da Rocha, 2500, João Pessoa, BR-PB, 58057100|m|0.97
fc56c9ea-9195-44a2-8fca-4dbd0e510da2|China in Casa João Pessoa|-7.182693|-34.839203|chinese_restaurant|Rua Francisco Porfírio Ribeiro, 564|m|0.97
ca35a9ed-9390-42f9-8f93-bb203a96b972|Pizzaria Gummybear|-7.180404|-34.831116|pizza_restaurant|rua deputado valdeviano lobo maia|m|0.97
eef2ff93-493c-4067-9268-5cd324545903|Espetus Zona Sul|-7.180716|-34.842339|bar_and_grill_restaurant|Rua Doutor Euclides Neiva, 2195|m|0.96
ea6ccf0e-bb61-4c53-932c-5e8c989b7b1e|companhia do espeto|-7.179797|-34.836849|bar|R. João Belo Vieira, 107|m|0.98
7838aad2-471d-45ab-ad86-3649ea036a16|Dom Gastro|-7.178545|-34.838242|restaurant|R. Luísa A da Silveira, 17|m|0.96
a6a33758-f08c-4114-9a05-59cbd58d69f6|Caldeirão do sabor|-7.179171|-34.840595|restaurant|R. Rodopiano Ferreira da Nóbrega, 104|m|0.95
6ec2696f-c622-405a-bafc-8188df7079c4|Sombreiros Bar|-7.178008|-34.841358|bar|R. Nossa Sra. Aparecida, 221|m|0.97
7a3f7192-e6ff-49e0-92c4-b920bda49344|Junior lanches|-7.176934|-34.840813|brazilian_restaurant|R. Josefa Taveira, João Pessoa, BR-PB, 58055000|m|0.97
f9a1f971-b002-4f82-9a52-7da0b544e2a0|Espetinho da Nena|-7.161339|-34.88953|brazilian_restaurant|R. Ambrósio Vitorino Pontes, 135|m|0.99
c44d2c1b-504d-4f8c-aa4f-336f0bf078d0|Kell's Sorveteria e Pizzaria|-7.143464|-34.887783|pizza_restaurant|Avenida Cruz das Armas, 1242|m|0.99
48104375-2778-4303-9842-bcc62944d82a|Restaurante do Caetano|-7.13776|-34.888412|brazilian_restaurant|R. São Luís, 68|m|0.98
d8f5f1bb-1568-4ac4-92bd-e1fb2bdfac22|Mofado Bar|-7.113174|-34.889194|bar|Rua João suassuna 13/ sala03, varadouro|m|0.95
2b1526de-65fd-492a-adc1-b1fefed91f67|Vila do Porto|-7.112702|-34.888927|restaurant|Praça São Frei Pedro Golçalves, 8|m|1.0
6776c8d2-57db-4d0a-9fcc-53f73185b984|Centrô Bar|-7.113109|-34.888577|bar|Praça Antenor Navarro, 53|m|0.95
0132e61e-6318-4f91-b891-00bc4621b231|Café Literário|-7.120746|-34.883411|cafe|PRAÇA:, 1817|m|0.96
1222bd67-e273-499a-9eb1-5de870a6c970|Restaurante Extremo Oriente|-7.117712|-34.883808|asian_restaurant|R. Duque de Caxias, 250|m|0.98
57148a7b-1e31-4178-8ca5-b4a897b84128|Bistro 17|-7.116152|-34.884224|restaurant|R. Conselheiro Henrique, 17|m|0.98
33c52f1d-5f34-4ca9-9e3c-6b7bf2a51cd2|Cabeça de Galo Bar|-7.112739|-34.881817|bar|R. Borges da Fonseca, 98|m|0.96
64fe183d-a41c-4194-a463-53df096a1bbe|La Em Casa Restaurante|-7.117266|-34.88213|latin_american_restaurant|R. Treze de Maio, 62|m|0.97
02566036-c2d5-436d-b75b-1f9846f05a78|Pereira's Barzinho|-7.11171|-34.880791|bar|R. Juiz Gama e Melo, 295|m|0.97
9cf92641-4522-44ec-b830-8a522af988cd|jampa grill|-7.115935|-34.879787|bar_and_grill_restaurant||m|0.97
60ad3252-b3f2-4069-82cf-1b4f8dd7c36a|Lampião Grill|-7.116543|-34.879913|restaurant|Av. Dom Pedro I, 312|m|0.97
c22f3f17-4870-454a-be54-fd38d9752e57|Dosha Temakeria|-7.131009|-34.878914|indian_restaurant|Av. Vasco da Gama, 350|m|0.97
89c61b14-bbf6-4643-ab74-c2da588ea8d4|083 Burger|-7.129041|-34.878944|burger_restaurant|Av. Vasco da Gama, 126|m|0.96
a786b7c6-21e0-4766-8252-39d53ffde45e|Mundial Lanches|-7.131528|-34.88028|diner|Av. Aderbal Piragibe, 397|m|0.99
cd4b1a52-44cf-4939-bcb6-a0d10ec4f79d|Cachorro Quente 3 Irmaos|-7.131598|-34.878731|restaurant|Avenida Vasco da Gama|m|0.95
b7acf13f-edf0-49e0-b843-a137d5f78e5e|Restaurante o Tropeiro|-7.157568|-34.872952|brazilian_restaurant|R. Horácio Trajano de Oliveira, 1425|m|0.95
d9ec5232-e5cd-497c-979b-debd0a8065f9|China Feichang Hao|-7.173228|-34.874187|chinese_restaurant|Av. Valdemar Naziazeno, 378|m|0.95
b8dcc840-a797-4bc3-8ad0-83b8566d974b|Cantinho da Empada|-7.162252|-34.869438|brazilian_restaurant|R. Pres. Ranieri Mazilli, 1900 - Sala 05|m|1.0
6797b234-d1da-4054-b722-a4df247f4a09|Pizzaria Forno Paulista|-7.162062|-34.869225|pizza_restaurant|Avenida Ranieri Mazille, R. Cel. José Cristo, 1901|m|0.98
7d16b926-2a1d-4982-97ac-d87ebf376d88|Fava Hugo|-7.12436|-34.870239|restaurant|Rua Quintino Bocaiúva, 465|m|0.98
f8cfe3a4-5de4-401b-93a8-4c82c43b6a38|Feijoada do João|-7.133015|-34.870262|brazilian_restaurant|Av. Doze de Outubro, 1084|m|0.99
4dae5e38-1507-4b45-911f-9402fdd00c05|Café da Usina|-7.119606|-34.868362|bar|Usina Cultural Energisa João Pessoa, Rua João Bernardo de Albuquerque, 243|m|0.96
d281ed20-1259-49c2-97fe-67f1d4aacf5d|Guaiamum Oliveira|-7.108815|-34.867886|bar|R. Vicente Lucas Borges, 156|m|0.97
8ee5e7bf-b7ad-46af-b8c1-183955e47fc7|Oca Natural|-7.119407|-34.875484|health_food_restaurant|R. Alm. Barroso, 303|m|1.0
cb8b07f1-7fd3-4c90-8356-91b94674aad8|Donana Pub JP Prime|-7.120576|-34.87355|pub|R. Alm. Barroso, 566|m|0.99
5d96122d-5cb9-4ae9-9677-7ea2ff5efa40|Capitão Farinha|-7.130991|-34.877346|italian_restaurant|Av. Floriano Peixoto, 199|m|1.0
d2196039-54c5-41ca-aab4-1e959e9aff4d|Nativo Restaurante|-7.121757|-34.876896|restaurant|Avenida Camilo de Holanda, 194|m|0.98
f3dc4851-f635-4d8d-ab68-87eb83873a7f|Bistrô do Matta|-7.069912|-34.844051|brazilian_restaurant|Avenida Tertuliano de Castro, 594|m|0.99
c6f1bfd0-f6c0-43da-8ee6-93b1736c4e70|Maria Pimenta Pizzaria|-7.085069|-34.843281|pizza_restaurant|R. Francisco Leocádio Ribeiro Coutinho, 353|m|0.96
8ef698be-ff3e-4b93-85e4-69320a356c7c|Depois da Esquina|-7.078087|-34.842987|bar|R. Antônio de Oliveira Moura, 283|m|0.97
ec6e035d-0a7b-4f81-b8da-39943f41dca1|Calditos Soparia e Restaurante|-7.08613|-34.842556|latin_american_restaurant|R. Geraldo Marquês Azevedo, 157|m|0.99
5d89e640-0762-4485-bfcf-074fc6560681|Restaurante Spoleto|-7.098851|-34.84446|italian_restaurant|R. Manoel Arruda Cavalcante, 805|m|0.99
04d854d0-ce43-4874-9dc6-d34fdee02698|Giraffas|-7.098864|-34.84449|brazilian_restaurant|Manaira Shopping - R. Manoel Arruda Cavalcante, 805|m|1.0
9b6a0643-9557-4fc3-a497-1ca8eab7cbce|Empadinhas Barnabé|-7.099055|-34.844471|restaurant|R. Manoel Arruda Cavalcante, 828|m|0.97
b203c607-ce09-4960-8aaa-6aa1d74c4296|Tio Armênio|-7.099395|-34.844402|portuguese_restaurant|Av. Gov. Flávio Ribeiro Coutinho, 805|m|0.97
370b7adc-cfd9-4c64-a92e-b9b3c57f63c2|Burger King|-7.098841|-34.844414|burger_restaurant|Rua Manoel Arruda Cavalcanti, 805, Manaíra, João Pessoa Pb|m|1.0
bccdc4bd-7674-4291-8325-9a68ec972e7c|Sonho Doce|-7.098997|-34.844383|restaurant|Rua Manoel Arruda Cavalcanti, 805|m|0.96
8bc2a994-98e8-4cdb-b6a4-82a5da07e993|Camarão & Cia|-7.098994|-34.844334|seafood_restaurant|Manaíra Shopping, Av. Gov. Flávio Ribeiro Coutinho, 805|m|0.99
49488f17-8dfe-44df-b46f-6a233640e068|Divino Fogão|-7.098861|-34.844292|brazilian_restaurant|Av. Gov. Flávio Ribeiro Coutinho, 805 - 805|m|1.0
d38457f5-3b14-4792-8f83-525de019df0e|Pizza Crek|-7.099113|-34.844296|pizza_restaurant|R. Manoel Arruda Cavalcante, 805 - Lj 128|m|0.97
895c067e-35cd-4122-aded-01aa92bd7d6e|Santa Grelha João Pessoa|-7.099289|-34.844284|steakhouse|R. Manoel Arruda Cavalcante, 805|m|0.98
9afda5d4-dc1b-40ec-ba47-2a1ac3d078d9|Restaurante Yong Xiang|-7.099564|-34.844021|chinese_restaurant|R. Manoel Arruda Cavalcante, 1181|m|0.95
ca659a5e-767c-4baa-9086-d0aca1de1abf|Chinatown|-7.098885|-34.844975|asian_restaurant|Av. Gov. Flávio Ribeiro Coutinho, 805|m|0.99
696c250c-7b07-47e9-94d6-f8be835d2527|Bonaparte|-7.098886|-34.844971|restaurant|Av. Gov. Flávio Ribeiro Coutinho, 805|m|0.95
312fe6c3-3bbb-400d-8732-27a2d61cee80|Restaurante Outback Steakhouse|-7.098876|-34.844673|steakhouse|Rua Manoel Arruda Calvacante, 805|m|1.0
c953ec01-690a-479d-9943-f19550005fea|Feijão Maravilha|-7.098523|-34.846615|brazilian_restaurant|Rua Monsenhor, R. Antônio Afonso, 90|m|0.99
8ef9e1a7-f31d-4402-9043-b7c88d5443dd|Boteco Gaiato|-7.1104|-34.854958|bar|Av. Acre, 85|m|0.95
3fa8f046-335c-4341-b3e0-435453ac6f11|Espetinho Sabor Sertanejo|-7.110152|-34.856335|barbecue_restaurant|R. Manoel Ferreira Machado, 399|m|0.95
415535c6-9223-493f-93a1-1546736c9d55|Goiamun do Mauricio|-7.128421|-34.859909|seafood_restaurant|Avenida Ministro José Américo de Almeida, 1180|m|0.97
e9cbf7d9-1e7b-41bc-9b51-049626a52a58|República do Café|-7.119512|-34.859234|restaurant|Av. Pres. Epitácio Pessoa, 1251|m|0.96
2f18db1a-ce4a-4c1d-8d08-5e0c1bc9a3cc|Casa do Sertão|-7.11211|-34.859737|brazilian_restaurant|Av. Santa Catarina, 905|m|0.99
c9e6413b-5c23-4d6b-a356-cacedc75c5b0|Deck Gourmet|-7.118741|-34.8633|cafe|Av. Rio Grande do Sul, 438|m|0.98
24dfbfd7-a03a-4d1b-8abc-915c359e5792|Boteco Canto 52|-7.112544|-34.864849|bar|R. Cel. Barata, 52A|m|0.97
ffee7f4d-4462-4b4f-bd67-c61adebfbbb7|Cantinho do Picuí Torre|-7.121156|-34.864895|buffet_restaurant|Av. Juarez Távora, 583|m|0.99
ce1c0ab1-27fc-4949-ad3c-0789c273a743|Restaurante do Dó|-7.125828|-34.863743|buffet_restaurant|Av. Feliciano Dourado, 261-389|m|0.96
f7e14aa3-2f46-403e-84b0-2591d23b8c03|Churrascaria Jacaraú|-7.124863|-34.864838|steakhouse|Av. Carneiro da Cunha, 438|m|0.96
e6e1b51d-e949-4fd4-87d3-e4c593be188a|Churrascaria Cunhas Grill|-7.124707|-34.865059|steakhouse|Av. Carneiro da Cunha, 400|m|0.98
286cab0d-4b38-44c3-9ef7-6187f02b7d45|Torres Bar|-7.128714|-34.866501|bar|Avenida Sinésio Guimarães, 568|m|1.0
b796d7eb-0c49-4c63-85c1-6deb14a827bf|Lulas Bar|-7.128798|-34.862835|bar|Av. Santa Júlia, 857|m|0.97
5a302074-bf87-4712-8192-e697efd76b51|Soparia dos Amigos|-7.124074|-34.862488|comfort_food_restaurant|R. Inácio Evaristo, 173|m|0.98
786d4815-7f74-4761-a0c3-89889c8b4044|Picanha do Bastos Torre|-7.124503|-34.860806|brazilian_restaurant|Av. Santa Júlia, 545|m|1.0
af115d8b-4668-454a-a088-17f4c6623d4b|Bono Restaurante Self Service|-7.172791|-34.862858|buffet_restaurant|R. Valfredo Guedes Pereira Sobrinho, 39A|m|0.96
9efb6c57-9bca-436b-b895-6ff8983675f9|Garagem Do Espeto Grill|-7.167983|-34.857086|bar_and_grill_restaurant|Av. Hilton Souto Maior, 52|m|0.95
062b059d-90a0-4a55-a922-233717864b76|Espetus Zé Américo|-7.168667|-34.853355|bar|R. Profa. Irene Miranda de Souza, 110|m|0.98
5f44ab13-d2d6-461b-a4cf-083505c2f981|Grillo's Bar|-7.168604|-34.852669|bar|Rua Pedro Araújo, 160|m|0.96
f2a99f6b-f020-4c43-8ce0-1d400a68d7c9|Churrascaria O Porquinho|-7.164682|-34.851303|barbecue_restaurant|Av. Hilton Souto Maior, 1575|m|0.99
226076e7-1f08-410a-96ba-960fa0d4fadd|Forno & Chama Steak House|-7.156009|-34.852959|steakhouse|R. José Firmino Ferreira, 1017|m|0.95
a957db78-7d11-4fdd-9306-e3792bd53a85|Donna Beth|-7.123831|-34.854172|bar|R. Prof. Joaquim Santiago, 305|m|0.98
bb10f091-3fc0-4c48-973a-bf30a41b7c12|Boteco 55|-7.1216|-34.854221|bar|Rua Professor Joaquim Santiago, 55|m|0.99
1bd00835-3794-4317-b77a-aa76dec36e1b|A Biroska|-7.110521|-34.853668|bar|Avenida Acre, 230|m|0.96
b509f421-2417-4294-bf1d-f8d1789d4774|Escala Fava Bar e Restaurante|-7.110381|-34.852562|restaurant|Av. Acre, 349|m|0.99
5cf307fa-ea47-4dfe-b3ee-78e8a32297a8|Flor de Sal Restaurante|-7.120386|-34.850826|brazilian_restaurant|R. Prof. Álvaro Carvalho, 68|m|0.97
bca93c5f-c7b8-4b49-bb93-07bf8fb2ddb5|Sagrado Antiquário Café|-7.111811|-34.84938|cafe|R. Desportista Aurélio Rocha, 868|m|0.96
c7586835-c542-4ba6-8f19-5a5b71a0014b|Extremo Oriental|-7.114641|-34.849644|chinese_restaurant|R. Desportista Aurélio Rocha, 553|m|0.99
3d00ede0-2726-4539-877b-6475e8fbf34b|Cozinha de Jampa|-7.122165|-34.848736|brazilian_restaurant|R. Lauro Tôrres, 275|m|0.97
575fae53-67c1-42de-b8fc-733775d2288a|Restaurante Passagem Gold|-7.133602|-34.848419|restaurant|R. Profa. Francisca Romana, s/n|m|0.97
94ce6e90-301e-4fe6-be94-96c113f9de43|Terraço Moriah|-7.119874|-34.847118|buffet_restaurant|Avenida epitacio Pessoa|m|0.99
ae496ea0-c7b7-402b-a7de-78cc1b4f8d41|The W VieW|-7.119779|-34.84399|restaurant|Av. Pres. Epitácio Pessoa, 2930|m|0.95
ddfaa512-2635-42cf-a8a1-457f37652595|Restaurante San Sun|-7.121161|-34.843121|chinese_restaurant|Rua Maj. Salustiano Ribeiro, 178|m|1.0
9006f2b3-e3cc-41aa-927d-bd4688c56d1e|Espaço Karranka|-7.131547|-34.84449|vegetarian_restaurant|Av. Cmte. Matos Cardoso, N° 20|m|0.98
cb428dec-dfb5-4e03-b224-289415377c8b|Frigideira Bar e Restaurante|-7.147742|-34.842594|bar_and_grill_restaurant|R. Carlos da Silva Brandão|m|0.96
ce8bc3b6-421c-40d6-a7bd-1376a62bf57b|Tropicalia Grill|-7.148932|-34.842655|brazilian_restaurant|R. Bancário Sérgio Guerra, 900 - Lj 248 - CEP 58.052-000|m|0.97
05367670-42cc-4b7e-b98d-fe14636d4bc6|Café No Ponto|-7.148973|-34.842514|cafe|R. Empresário João Rodrigues Alves, 900|m|0.95
3a34a44f-78ee-4b83-abad-c3254fa65a0c|Restaurante Casa do Rapha|-7.148821|-34.844795|brazilian_restaurant|R. Cel. José Cesarino da Nóbrega, 102|m|1.0
a247694f-1715-45a2-ad3b-4514ec6d9fed|Recanto Três Ruas|-7.143208|-34.844311|cocktail_bar|R. Bancário Waldemar de Mesquita Accioly, 53|m|0.98
1b9407db-ea6e-4558-8d72-b6d8ed715658|Temakisul|-7.147412|-34.845711|sushi_restaurant|R. Empresário João Rodrigues Alves, 131|m|0.96
804a71e1-fde9-46b3-a25a-05f1c6f6c7dd|Bar do Patrão|-7.145356|-34.846153|bar|R. Manoel Firmino do Nascimento, 20|m|0.95
d01b52c2-1db9-471a-a27d-5f00a539eb23|Private Pub|-7.147166|-34.846233|lounge|R. Empresário João Rodrigues Alves, 75|m|0.98
2f90e50d-4916-4f6b-a8cb-cf96e3a4465d|Casa Do Cupim|-7.147364|-34.846512|buffet_restaurant|R. Empresário João Rodrigues Alves, 442|m|0.96
f637d9ad-8277-4eb7-8083-c6e3fc6f27e9|Restaurante Coelhos|-7.145387|-34.848122|brazilian_restaurant|R. Djalma Coelho, 20|m|0.99
d1a9589f-98dd-4520-8211-2b9487db5b99|Domani Restaurante|-7.147271|-34.847202|buffet_restaurant|Rua Empresário João Rodrigues Alves, 360|m|0.99
f366b1f0-6900-45e6-9903-babec38c1897|Delícia de Feijão|-7.158476|-34.842842|brazilian_restaurant|Rua Pastor Rodolfo Beuttenmuller, 482|m|0.95
fedc0ea9-cdb7-4e75-ab6d-d3fc33cfd70d|Mister Sushi Mangabeira|-7.175657|-34.840736|japanese_restaurant|Rua Josefa Taveira, 1520|m|0.97
2e36146e-2447-4a7f-9c0a-2b2d5bf70632|Cia do Galeto|-7.156287|-34.838951|brazilian_restaurant|R. Pedro Juscelino de Aquino, 434|m|0.96
bd129ad7-d8d0-4fba-8265-a4b4989a4c96|d'Nápoles Pizzaria|-7.158094|-34.838242|pizza_restaurant|Avenida Raniere Mazilli, 382 B - Cristo|m|0.98
3504746b-c14c-4223-9619-fa5cf21e008f|Casarão Sul|-7.15493|-34.838692|bar|Rua Walfredo Macedo Brandão, 706|m|0.96
788fd03c-ed93-4506-a80f-6fc4784fc28b|Espaço Luana Gomes|-7.154915|-34.83852|lounge|Rua Walfredo Macedo Brandão, 421|m|0.95
6a25c7fe-8a6f-483f-afbc-d05509af3072|Pizza Nostra|-7.150913|-34.8395|pizza_restaurant|Rua Rosa Lima dos Santos, 41|m|0.96
736254a1-a1fa-4a6c-8b27-35dd1d075dcd|Palaggio pizzaria|-7.150982|-34.839733|pizza_restaurant|Rua Walfredo Macedo Brandão, 51|m|0.98
00d3dba0-df9f-4f3a-ba0e-c3136f1bf4b2|Acarajé do Baiano|-7.150896|-34.840149|brazilian_restaurant|R. Bancário Sérgio Guerra, 248|m|0.97
fd04e089-335f-4ceb-98b7-fb87bc7bd662|Veneza Premium Pizzaria|-7.150612|-34.840176|pizza_restaurant|R. Bancário Sérgio Guerra, 165|m|0.97
285a5ab0-8768-4661-8629-216aaae0c58a|Arte da Pizza|-7.149971|-34.841187|pizza_restaurant|Rua Bancário Sérgio Guerra, 90|m|0.99
c151195a-75c7-483d-82ba-d98eefb6092b|Empadinhas Barnabé|-7.149709|-34.841515|brazilian_restaurant|R. Bancário Sérgio Guerra, 42|m|0.98
0d245cc8-c5d3-43e4-8a8e-d63fc1fb0864|Habib's|-7.149025|-34.84182|brazilian_restaurant|R. Empresário João Rodrigues Alves, 901|m|0.97
96bca35c-2595-42c1-bdad-15b9a69122f4|Casa Furtacor|-7.128574|-34.839096|cafe|Av. São Rafael, 376|m|0.96
bcc37ee4-6381-4098-92ba-bd73b4a529c0|Boteco Original|-7.146967|-34.837814|bar|Rua Bancário Amaury de Souza, 301|m|0.95
2f0f792f-9403-4e2b-811c-d0867b6517e0|Pasterelle Pastelaria e Restaurante|-7.146946|-34.834675|diner|R. Bancário Waldemar de Mesquita Accioly, 1183|m|0.98
36d9ddf4-cbd3-4d0f-8231-6307dde801cb|Restaurante Bar da Buchada|-7.138249|-34.830132|bar|R. Des. Jose De Farias, 130|m|0.99
9e90c090-24fd-417e-86c1-c79dc1ab17ff|La Brasa Bar e Restaurante|-7.147588|-34.830421|brazilian_restaurant|R. Abelardo Pereira dos Santos, 245|m|0.95
82bfef7c-532e-40ed-9d45-1a1dd73cdc1c|Terraço Café|-7.1626|-34.830601|cafe|Av. Hilton Souto Maior|m|0.99
fb3b1631-3d15-4a96-936a-3e1a53eec25e|Divino Fogao|-7.161499|-34.830742|brazilian_restaurant|Loja P3- 031/032/033, Av. Hilton Souto Maior, 3901|m|0.96
1d42ae88-6204-4a8e-8b6a-f006d3a72b9e|Burger King|-7.1623|-34.830814|burger_restaurant|Avn Hilton Souto Maior, 3901, Mangabeira, João Pessoa Pb|m|0.99
0f0f19e7-83be-4063-abab-e0d9b342e614|Girau Bar e Restaurante|-7.162071|-34.831314|restaurant|Av. Hilton Souto Maior, S/N|m|0.98
1dc8db87-a596-4dc8-b561-7c10fbd36ae4|Fava e Feijoada do Cacau|-7.149572|-34.83374|brazilian_restaurant|R. Bancário Waldemar de Mesquita Accioly, 1494|m|0.97
78ee88de-e103-4c00-94cf-3987be1409ee|Peixada Gold Bar e Restaurante|-7.149381|-34.833775|seafood_restaurant|R. Bancário Waldemar de Mesquita Accioly, 1466|m|0.98
9ab30ffb-eff5-4109-9c25-853750dfc505|Kayo Sushi Bar|-7.150203|-34.835567|sushi_restaurant|Rua Rosa Lima dos Santos, 471|m|0.95
41688eb7-d121-4e2b-95cf-122180f33cf8|Franks the Cave Pub|-7.156107|-34.82885|pub|R. Rejane Freire Correia, 1040|m|0.96
21250f2c-df54-44ec-a190-2d1ec546ec30|Jardim Comedoria|-7.160141|-34.821667|restaurant|Av. Santa Bárbara|m|0.99
13cd2804-e27c-448c-871b-02c390aca5c1|Bar do Cuscuz|-7.136586|-34.819523|bar|Av. Cabo Branco, 3056|m|0.99
da816558-0410-4190-b4a5-df89450db51e|Palhoça A Pagodeira|-7.133768|-34.820713|restaurant|Praia de Cabo Branco - R. Antônio Carlos Araújo, Ilha 16 - Quiosque 2|m|0.96
9afa8eb4-307f-4ef4-be01-c625058a1d7b|Nonino Gastronomia|-7.130498|-34.822594|italian_restaurant|Av. Cabo Branco, 2332|m|0.99
cc2e5b41-d60e-42df-83c6-16cca219442a|Restaurante Olho de Lula|-7.13013|-34.822533|seafood_restaurant|Av. Cabo Branco, 2300|m|0.97
43045eac-4f7e-4b03-b6fb-d7660174ab8b|Porto 60 Restaurante|-7.130491|-34.8237|brazilian_restaurant|R. Antônio Carlos Araújo, 60|m|0.99
3aa7eeff-d3e2-4e8f-88f8-fda7d0ba5385|Sal e Brasa João Pessoa|-7.125842|-34.823837|brazilian_restaurant|Av. Cabo Branco, 1830|m|0.99
a893542f-79b4-415d-9f18-e96c54470205|Palhoça Felix|-7.124527|-34.823715|seafood_restaurant|Av. Cabo Branco, 5501|m|0.97
bcbef09f-7cf7-4658-83d6-f24a8bd4b023|Tropical Bar|-7.123232|-34.823856|bar|Tropical bar - Av. Cabo Branco, 5639|m|0.99
6d558562-019a-4444-8196-31d296c58f37|Sapore D'Italia|-7.122875|-34.82407|italian_restaurant|Avenida Cabo Branco, 1584|m|1.0
a5bdb91e-6b3a-4aba-b972-ef0c604eda69|Empadinhas Barnabé|-7.124922|-34.823952|brazilian_restaurant|Av. Cabo Branco, 1758|m|1.0
d11c66e0-f730-4174-980b-86f42ec06415|Taipa Restaurante|-7.125497|-34.825897|restaurant|Av. Buarque, 210|m|0.95
0f57bf94-ec94-4ce3-a807-bdca43a9fe83|Marbeli|-7.12295|-34.826153|pizza_restaurant|Avenida Marcionila da Conceicão, 1545|m|0.97
3209400b-c910-4bba-8a88-4df9097226c4|SnackBar.83|-7.1269|-34.825783|bar|Rua Maria Elizabeth, 239|m|0.96
6f923144-f2fd-4818-ba80-238aa4f2392c|Jardim Self Service Cabo Branco|-7.126691|-34.825584|restaurant|Av. Maria Elizabeth, 225|m|0.95
6693ffec-c3d5-4b0e-9337-5753be822ae7|Raspa do Tacho|-7.137214|-34.827545|brazilian_restaurant|R. Emílio de Araújo Chaves, 47|m|0.97
925270ec-ba69-4533-afb5-dafe074b2db5|Mitt Sushi Bar|-7.128406|-34.827213|sushi_restaurant|Rua Poeta Targino Teixeira, 61|m|0.97
fc362319-f66f-4598-b616-aef5409837ff|Restaurante Taberna Cabo Branco|-7.120185|-34.827702|brazilian_restaurant|Av. Manoel Cavalcante de Souza, 100|m|0.98
3fcd985e-7a58-4c4d-802a-111928275f4f|Restaurante Casuale Premium|-7.119217|-34.827972|restaurant||m|0.95
e198d9a6-d207-4773-aab9-860b9d544d3c|Gulliver Restaurante|-7.113369|-34.827759|restaurant|Av. Olinda, 590|m|0.99
533f9308-65ca-43b9-961c-6c17d1b85c4a|Cantina 101|-7.110311|-34.827477|italian_restaurant|Rua Augusto Belmont, 174 - Manaíra|m|0.98
6f7054a7-bdc1-41a1-a3b1-b7383e47c410|NAU Frutos do Mar JP praia|-7.11075|-34.829128|seafood_restaurant|R. Lupércio Branco, 130|m|0.98
5a0f149a-db9b-44c8-83bd-27911e75fbd5|283 Café|-7.111467|-34.829048|cafe|Avenida Esperanca, 117|m|1.0
b784cb52-faab-4408-9fcf-20fb5edca0f4|Recanto Jampa|-7.106139|-34.829201|bar|Av. Manoel Morais, 83|m|0.97
61d50eec-f82f-4b2a-8bdc-379d94677140|Casa de Nara|-7.105516|-34.829128|latin_american_restaurant|Av. João Maurício, 761 C|m|0.97
9196061e-7409-40c6-9056-6807c52b05e6|Levíssimo|-7.106025|-34.829727|restaurant|Av. Manoel Morais, 140|m|1.0
a851ab7d-4cf4-48a9-a451-b939073251c5|Ponto do Açaí - João Pessoa|-7.106478|-34.828033|restaurant|Avenida João Maurício, 621|m|0.98
847e1799-fa72-4f03-abf9-35220883ccda|Salutte Restaurant|-7.108519|-34.827457|buffet_restaurant|R. Geraldo Costa, 150|m|0.99
95daa1b7-e841-4fdd-9021-78ffc4d8969e|Casa do Bacalhau|-7.1077|-34.827408|portuguese_restaurant|Rua Franca Filho, 52|m|1.0
c3e04329-0478-459e-9eb7-54fd54cd9136|The W Restaurante|-7.107419|-34.827133|restaurant|Avenida João Maurício, 461|m|1.0
e7d6f249-6bc9-4260-b17a-63cc54c20ca2|Sake Temakeria Premium|-7.108816|-34.827343|japanese_restaurant|Av. Gen. Edson Ramalho, 294 - SALA 106|m|0.99
7995a617-e8c8-4783-a2f3-81c317678153|China Oriental|-7.109144|-34.827126|chinese_restaurant|Av. Gen. Edson Ramalho, 246|m|0.97
be41a57f-bd0b-4158-b1cd-bdd08d566e7a|Restaurante Maré Alta|-7.108157|-34.825981|buffet_restaurant|Av. João Maurício, 305|m|0.98
e02b8b34-ce89-4634-a7b2-daf401c15419|Canoa dos Camarões|-7.109248|-34.824715|seafood_restaurant|Av. João Maurício, 121|m|1.0
e2f7f5e3-e16f-4b3d-8abd-f5fb73b95028|Bahamas|-7.109716|-34.823959|restaurant|Av. João Maurício, s/n|m|0.99
5ccca68c-16d2-41c4-af81-3b4871a6deee|Divina Itália|-7.11115|-34.823917|italian_restaurant|Rua Targino Marques, 56|m|0.99
d08d3478-31ad-41d1-b029-e8a4a437111a|Tapiocaria Tambau|-7.110357|-34.824429|food_and_drink|Av. Sen. Ruy Carneiro, 17|m|0.98
154d2ace-1e17-4937-b553-6ba482a971c9|Appetito Tratoria|-7.111816|-34.82423|italian_restaurant|Rua Osório Paes Carvalho Rocha, 35|m|0.96
54ab6f40-fdeb-4b73-aa1f-f6de1b2d9233|Atol Music Bar|-7.111528|-34.824089|bar|R. Coração de Jesus, 138|m|1.0
de19052b-0f33-40cd-a1af-bd5abe61be82|Famiglia Muccini|-7.113791|-34.82468|italian_restaurant|R. Nossa Sra. dos Navegantes, 140|m|1.0
5ba9c12a-659b-402c-b0f3-3faa9e710d63|Vizu Gastrobar|-7.110422|-34.8256|restaurant|R. Aluísio França, 44|m|0.99
59bad18d-c668-4314-9d6f-bb2dfb99c811|Restaurante Novo Braseiro|-7.111661|-34.826168|brazilian_restaurant|Av. Profa. Maria Sales, 102|m|0.99
bdb42af1-45c8-49f7-b3b5-ef71e2677fd7|Rei das Carnes - Manaíra|-7.109807|-34.82674|steakhouse|Av. Gen. Edson Ramalho, 160 - 103|m|0.95
62badf3b-215a-4331-a447-64fc170c0efb|Boi Bumbar|-7.111897|-34.826458|restaurant|Av. Izidro Gomes, 246|m|0.99
feac2498-226e-4689-ace0-7ace56782261|Ippon|-7.113464|-34.825607|japanese_restaurant|Av. Profa. Maria Sales, 314|m|0.98
223410a7-a749-4603-8188-6179aad7b83f|La Tratoria Jampa|-7.118629|-34.825588|italian_restaurant|R. Nossa Sra. dos Navegantes, 1078|m|0.99
33c1c653-bad4-4d1e-a9cb-ad27b2a51565|Picanha do Bastos Gold|-7.117149|-34.826004|brazilian_restaurant|Av. Profa. Maria Sales, 705|m|0.99
7e560d51-1f5f-4e5c-92b6-1aa961812c35|All Garden|-7.116358|-34.826794|restaurant|Av. Infante Dom Henrique, 531|m|0.97
e99cdd2f-9220-4d6c-a8e2-8fc362750a8e|Kanpai Sushi Temaki e Cia.|-7.121222|-34.826862|sushi_restaurant|R. Juíz Amaro Bezerra, 196|m|1.0
ad43ee44-5bfd-480e-8d83-f67bfe6cf17e|Mister Pizza Tambaú|-7.119558|-34.82608|pizza_restaurant|Anexo do Tambaú Flat, Av. Pres. Epitácio Pessoa, 5000|m|0.98
94b1cd1b-d335-45b1-aedf-7b1345cca154|Palace Grill Restaurante|-7.119597|-34.825912|brazilian_restaurant|Littoral Tambaú Flat - Av. Pres. Epitácio Pessoa, 5000|m|1.0
7d18b5c9-b669-41da-81f2-d8f90ab1a7f7|Formaggio 43 Restaurante e Forneria|-7.12008|-34.824959|italian_restaurant|Av. Antônio Lira, 786|m|0.99
43a530bd-8b75-45cd-9d5c-8ed43675b86e|Felí Contempô|-7.119178|-34.825359|european_restaurant|Av. Pres. Epitácio Pessoa, 5049|m|0.99
454943a0-d0f1-4f58-a147-9d3918fe8899|Fava Praia Bar e Restaurante|-7.119297|-34.825222|restaurant|Av. Pres. Epitácio Pessoa, 5065|m|0.99
788b141a-8f0e-4d5f-81cc-c111bc6af68d|Johnny Rockets|-7.117361|-34.824528|burger_restaurant|Av. Antônio Lira 536|M|0.97
cebb9c67-23eb-410e-9923-ab2ea6d6120d|Cozinha Roccia|-7.117404|-34.824406|brazilian_restaurant|Avenida Antônio Lira da Silva, 536|m|0.96
8eef2b94-4848-4886-9ba5-43987251cdfa|Barzin Espetos & Petiscos|-7.117441|-34.824089|bar_and_grill_restaurant|Av. Antônio Lira, 541|m|0.99
b96a3dc2-a033-4622-aba7-e2636c586449|Lanchonete Posto 6|-7.116317|-34.822887|restaurant|Avenida Alm. Tamandaré|m|0.96
fff80ab2-b0b6-4e41-899c-b4bf61ae64fb|Arpoador Bar E Restaurante|-7.116585|-34.822952|bar_and_grill_restaurant|Av. Alm. Tamandaré, 743|m|0.99
a25eebe9-a9a9-4ebf-8227-7445de324c52|Restaurante Tamarindo|-7.116465|-34.823154|restaurant|Nord Luxxor Tambaú - Av. Alm. Tamandaré, 740|m|0.97
1dcdfa91-4550-458d-ab9f-dfc1b82d5f27|Estação botequim bar e restaurante choperia Tambaú|-7.11755|-34.823151|bar|Av. Alm. Tamandaré, 170|m|0.99
ebded442-7ff8-4da2-8a40-9da5545e7109|Paraíba Beach Bar|-7.118333|-34.823353|bar|Av. Alm. Tamandaré|m|0.99
d902d2f8-a2fa-4926-9c45-9dc129cd1aa4|Bastos Gold|-7.11798|-34.823631|brazilian_restaurant|Avenida Almirante Tamandare 900 Beira Mar de Tambau|m|0.99
19286523-8941-4af2-9337-042806b61f39|Subway|-7.119244|-34.823746|restaurant|Av. Alm. Tamandaré 1710 T a M (aú)|M|0.98
3186b60f-3191-4c64-9fa5-ae89c49b8335|Gelato Borelli João Pessoa|-7.119229|-34.823879|gelato_shop|Av. Antônio Lira, 751 - Lj 122|m|0.95
03f32828-5e47-45c2-a429-634d648dbdcb|Lavenna Café e Bistrô|-7.112988|-34.823639|restaurant|Av. Antônio Lira, 95|m|0.96
0522bfd1-08f3-4c23-bb4e-405ad9b9a9f9|Porto 04 Pizzaria e Restaurante|-7.112955|-34.823647|pizza_restaurant|Av. Antônio Lira, 95|m|0.99
fab7e5a8-dfb6-49f7-b0ca-6dcf15bc0a47|Convívio Bar|-7.113243|-34.823818|bar|Avenida Antônio Lira, 106|m|1.0
afe6dd86-182f-4aec-808d-0ecdc7aa59ab|Gringo's Bar|-7.11198|-34.823566|pub|Rua Bom - R. Coração de Jesus, 201|m|0.97
2aaeaeda-c8fa-4830-9340-3e22c9203f25|Empório Café|-7.111611|-34.823532|cafe|Rua Coração de Jesus, 199|m|0.99
227f8959-bcb5-4e87-8aab-f3b60eb76723|Villa Tambau Choperia & Cafe|-7.111679|-34.82333|cafe|Av. Alm. Tamandaré, 199|m|0.97
0a3d1114-e4e7-47b2-a6e4-efd98e9f39f9|Complexo Alimentar Varandas de Tambaú|-7.112238|-34.823029|restaurant|Avenida Alm. Tamandaré, 548|m|0.96
56d289ac-3e4e-4a74-9638-c4be44b200df|Palace Gourmet Restaurante Self Service|-7.112711|-34.822773|brazilian_restaurant|Av. Alm. Tamandaré, 310|m|0.99
112e237e-17e7-4d88-99a7-c4c54a9af2bf|Buongustaio Ristorante|-7.113786|-34.82259|italian_restaurant|Avenida Almirante Tamandaré, 440|m|1.0
9748f170-4335-4ea6-88c6-192a1c86d2f2|Chapéu de Couro Carne de Sol|-7.115199|-34.823002|barbecue_restaurant|Avenida Almirante Tamandaré, 612|m|0.96
cc15aa17-0229-4829-bab7-bf5ebdab86f6|Bercy João Pessoa|-7.07514|-34.831463|pancake_house|R. Severino Nicolau de Melo, 163|m|0.98
276d2aa3-4d66-481c-a793-f3a09163905e|Pimenta Nativa Forneria|-7.075706|-34.831512|italian_restaurant|Av. Fernando Luiz Henriques dos Santos, 2468|m|1.0
33da5751-2699-4571-9ffd-48bd94b969c3|Praiano Bar|-7.077806|-34.830505|bar|Av. Gov. Argemiro de Figueiredo, 2210|m|1.0
138af769-6da3-4680-a6de-46fd0f5d5958|Bombordo Praia Resto|-7.078929|-34.830627|restaurant|Av. Gov. Argemiro de Figueiredo, 5059|m|0.99
fc4ca061-1b09-453d-8730-084d389cee49|Fullano Praia|-7.080334|-34.831108|bar|Av. Gov. Argemiro de Figueiredo, 1932|m|1.0
bca5dbd9-4f5f-4a01-9cc6-8afdc366ba70|Golfinho Bar and Restaurant|-7.080755|-34.831356|seafood_restaurant|Av. Gov. Argemiro de Figueiredo, 1890|m|0.99
ed64f42c-4bd9-419b-ab57-f6d69df78329|Abô Botânica e Café|-7.075854|-34.832802|cafe|Rua Prefeito Joaquim Gonçalves de Assis, 50 - Loja 10|m|1.0
cbe559f9-4d86-4911-869b-4e641b229841|Chicao Smokehouse|-7.07356|-34.832684|barbecue_restaurant|R. Sebastião Interaminense, 116|m|0.98
d4f2f4cb-7cad-4ac7-8cbd-aae7aa75c47a|Moman Cozinha Contemporânea|-7.075902|-34.832661|european_restaurant|Rua Prefeito Joaquim Gonçalves de Assis, 50 - Lj 11|m|1.0
1df77acb-0dd0-4aca-bb5d-ce7e5fe61c5f|Restaurante Buckminster|-7.074767|-34.831615|brazilian_restaurant|Av. Fernando Luiz Henriques dos Santos, 2650|m|0.96
ac8538a7-0663-4042-a64d-ed107f580baa|Camarão Grill - Bar e Restaurante|-7.072715|-34.832058|seafood_restaurant|Av. Gov. Argemiro de Figueiredo, 4717|m|1.0
8335bc79-17fd-42ad-93f5-ac424e3ed8b9|Pinto no Balde|-7.076086|-34.836147|chicken_restaurant|R. Severino Nicolau de Melo|m|0.97
3cf52f17-ea73-42c9-a810-d5a5fa59580a|Sr Yakisoba|-7.076125|-34.836147|chinese_restaurant|R. Severino Nicolau de Melo, 700|m|0.96
35495468-716c-44c5-af68-8daac5afde03|Açaí Empório|-7.087786|-34.834|restaurant|Avenida Gov. Argemiro de Figueiredo, 960|m|0.99
a4604544-c900-4eaa-8590-90ecb3228fa6|Oceania Pescados|-7.084107|-34.834103|seafood_restaurant|Av. Fernando Luiz Henriques dos Santos, 1457 - Sl 05 e 06|m|0.97
33d002a2-54d0-4636-9629-bd26cf13ff89|Bar Seu João|-7.083684|-34.834|bar_and_grill_restaurant|R. Fernando Luiz Henriques Dos Santos, 1501 - Lj 02|m|0.99
368bb060-2356-4e03-afeb-70b04c3aeca8|Rockabilly Sanduicheria|-7.089292|-34.835724|burger_restaurant|Rua Valdemar Chianca, 139|m|0.99
37a2ba36-9669-4d78-80b8-69ed93d0c552|After Pub|-7.088862|-34.835461|pub|Rua Fernando Luiz Henrique dos Santos, 945|m|0.98
e7d83994-3408-408a-b7f2-d21d012e75eb|Domino's Pizza|-7.08845|-34.835281|pizza_restaurant|Av. Fernando Luiz Henriques dos Santos, 1003|m|1.0
1c0f9fa3-9fee-46fc-ac38-3b57279bb3fd|Quitanda Restaurante|-7.087283|-34.835106|restaurant|Av. Fernando Luiz Henriques dos Santos, 1131|m|0.98
7cc9e102-028e-4ef6-8f9d-1d7b96bc47af|Porto Pinheiro Recepções|-7.09135|-34.834236|buffet_restaurant|Avenida Governador Argemiro de Figueiredo, 636|m|0.98
bd02f4a7-d084-4298-82e5-7a6fe4fd6dfb|San Paolo|-7.101713|-34.831711|gelato_shop|Av. João Maurício, 1235|m|0.99
e87c453d-85cf-48f6-b110-542ac370e91d|Limone & Capperi Trattoria - Restaurante Italiano em João Pessoa|-7.105992|-34.831711|italian_restaurant|Av. Ingá, 284|m|0.97
b5420d22-d34e-4e56-92eb-56e912727eb0|Mangai - Cozinha Regional|-7.103178|-34.832062|brazilian_restaurant|Avenida General Édson Ramalho, 696|m|0.99
9414afd3-56c6-4693-b3a0-8ad339e23449|HDO Hamburguer de Origem|-7.104362|-34.832424|burger_restaurant|Avenida Guarabira, 645|m|0.97
73f15d27-5793-4cfa-803a-9a7c47db7ec2|Cantina do Manoel|-7.10589|-34.833008|brazilian_restaurant|Av. Pombal, 771|m|0.97
8776f62d-fed7-4f87-a214-13d8b085f3c3|Bar do Felipe|-7.106791|-34.832752|bar|Av. Ingá, 438|m|0.98
bfe6be66-0db0-48c9-a3f0-18e0ca6b80b2|Seu Pexera|-7.107291|-34.833076|bar_and_grill_restaurant|Av. Ingá, 499|m|0.98
c6ac2473-5fc5-4f07-ad4f-b72d7edaebef|Boteco do Bata - Drinks e Petiscos|-7.106938|-34.83218|bar|Av. Pombal, 647|m|0.97
14c9c471-4620-41cd-84ba-fe0399ab6e95|Esperanto Boteco|-7.107148|-34.831787|brazilian_restaurant|Av. Pombal, 611|m|0.98
2883115d-fa58-4e51-82d8-69776f2e3fb4|Madrugadão Lanches JP|-7.109051|-34.831421|burger_restaurant|Avenida Doutor João Franca, 500|m|0.96
b30c3641-5f00-4428-b3de-34abdcbe595c|Brasa Espetos e Petiscos|-7.107069|-34.831013|restaurant|Av. Manoel Morais, 97|m|0.99
66d70fcc-180a-403c-978d-3fa62371190a|Lucci Restô|-7.103317|-34.83144|restaurant|Av. Eutiquiano Barreto, 91|m|0.97
a87ec5d1-1a0c-4c28-9a6f-c7705fa06422|China In Box|-7.10571|-34.830296|restaurant|Av. Gen. Edson Ramalho 396|M|0.97
c37e14f2-612e-4e3a-8c86-0a6c43b62d0b|Mana Poke - João Pessoa|-7.108088|-34.830574|poke_restaurant|R. Bananeiras, 380|m|0.97
d2c25b04-59f3-4169-b110-00ebbfbc9c39|Pizza do Paulista|-7.109806|-34.831738|pizza_restaurant|Av. João Câncio da Silva, 490|m|0.99
592a48c8-a8f7-452d-aedd-ae67a465796e|Trattoria de Origem|-7.109872|-34.83292|italian_restaurant|Av. Sapé, 501|m|0.99
70a38df3-4129-4627-a5b0-ea66ee4dad97|Espaço Gospel|-7.114497|-34.833347|brazilian_restaurant|Av. Sen. Ruy Carneiro, s/n|m|0.96
4028abce-689a-4d45-9388-5eee7816c745|Beco Mágico|-7.120131|-34.835495|burger_restaurant|R. Manoel Gualberto, 73|m|0.97
d304fecb-cb51-423e-aad5-ace59186ae44|Mestre-Cervejeiro.Com|-7.103423|-34.835503|restaurant|Rua São Gonçalo 452, lj. 107|M|0.99
edb8beb7-faf2-4b6d-b26f-eddeb9d17e2a|Feijoada Manaíra|-7.103156|-34.834801|brazilian_restaurant|Av. São Gonçalo, 361|m|0.98
4253185f-4cf4-4009-a0ec-391707b581c2|Bar do Flávio|-7.107804|-34.834129|bar|Av. Ingá, 630|m|0.98
c4c77acc-fc8c-4a38-88fe-f2edb753ca85|Mister Japa Sushi / Manaíra|-7.099907|-34.83432|sushi_restaurant|Av. Gen. Edson Ramalho, 1150|m|0.95
9a6c836d-c35f-4adb-b822-7f063e4e7f3d|Camarada Camarao|-7.097509|-34.833286|brazilian_restaurant|Av. Gov. Flávio Ribeiro Coutinho, 1592|m|1.0
b50b0855-cf1e-4f6e-821e-9a66313347ce|Texas Grill Restaurante|-7.09735|-34.833927|steakhouse|Av. Gov. Flávio Ribeiro Coutinho, 115|m|0.98
829314cf-2042-4ed2-96ee-0c54ffa38d9d|Pizza Hut|-7.097052|-34.834282|pizza_restaurant|Avenida Governador Flávio Ribeiro Coutinho, 115|m|0.97
4127ceea-06e1-43e5-9197-8d535da7a091|Reserve Garden|-7.101631|-34.835526|restaurant|Rua Euzely Fabrício de Souza, 340|m|0.96
548518d2-72e1-41e4-9579-2d18fc9f4649|Santa Cana Bar e Restaurante|-7.102617|-34.83567|bar|Avenida Esperança, 1048|m|0.95
106355a9-748a-424e-98ed-8a67faed8826|Pare e Prove Lanchonete|-7.096492|-34.836292|brazilian_restaurant|R. Antônio Gomes Carneiro, 74|m|0.97
61be7436-975e-4740-b6c5-5b62260c9582|D'Napoles Pizzaria|-7.101965|-34.83688|pizza_restaurant|Av. Monteiro da Franca, 1090 - Sl 4|m|0.98
80123afa-3e93-4979-ad71-60fec21b0014|Paralelo Pub|-7.100835|-34.83746|pub|R. Francisco Claudino Pereira, 422|m|0.98
975fe145-9df4-4f05-805e-2281eeb8dbac|Jojó Pizzas|-7.100058|-34.837639|pizza_restaurant|Av. Esperança, 1695|m|0.97
4947553f-95b6-42f5-90ee-181ab9de0524|Rock & Ribs|-7.097318|-34.837986|barbecue_restaurant|Av. Gov. Flávio Ribeiro Coutinho, 500|m|0.99
7d57ed36-694c-4fe0-a593-e8861eb4700a|Soparia Tia Cris|-7.098749|-34.838398|soup_restaurant|EDF. MORIAH HOME SERVICE - R. Juvenal Mário da Silva, 650 - Sl 07|m|0.99
e14c6bdb-5c3f-4701-bb04-002a18628dc1|Empadinhas Barnabé|-7.101498|-34.83807|latin_american_restaurant|Rua João Câncio Silva, 1676|m|0.95
a5317273-5559-4b03-9bb3-f08e87d64c3c|Quintal Resto|-7.10691|-34.838474|restaurant|Av. Eutiquiano Barreto, 863|m|1.0
be4db1c9-d5bf-4c8d-bd1f-31851702366b|Doce Minina Bistrô|-7.105634|-34.837242|brazilian_restaurant|R. Silvino Chaves, 1073|m|0.97
9a5071b4-575f-43b1-acbb-45f7dd3f0075|China Taiwan Restaurante|-7.104299|-34.836266|chinese_restaurant|Av. João Câncio da Silva, 1240|m|1.0
11911368-e192-4641-9d75-a136b9ede742|Vila Jardim JP|-7.117503|-34.836868|restaurant|R. Hildebrando Tourinho, 275|m|0.99
edaa0133-7897-44d2-9d67-a53e42f43add|Sushi Jiro|-7.12088|-34.836533|sushi_restaurant|R. Nevinha Cavalcante, 253|m|0.95
fcc555fe-b406-49db-af53-cad033ae611b|Matterello Casa de Massas|-7.120936|-34.836399|italian_restaurant|R. Nevinha Cavalcante, 265|m|1.0
1e50e52f-2e49-4b61-a9d0-eb34a441d92f|Matterello Pizza|-7.120181|-34.837036|pizza_restaurant|R. Tito Silva, 68|m|0.95
b8c823fa-a56c-4fc5-9a9f-48697b78f824|Dom Carlos Restaurante|-7.119736|-34.837315|brazilian_restaurant|Av. Pres. Epitácio Pessoa, 3664|m|0.96
24d75a66-fb49-4614-a2d8-ef1ec1ec20e5|Restaurante Lagulla|-7.119761|-34.838753|buffet_restaurant|Av. Pres. Epitácio Pessoa, 3500|m|0.97
30615c14-4db0-446f-b3b5-023c61247dff|Ancoreta|-7.111644|-34.837837|restaurant|R. Est. Eliane Coutinho De Oliveira, 165|m|0.98
346fc2e8-11ad-4d5a-bfba-9a134cbde20b|Tiba bebidas|-7.112554|-34.839195|bar|R. Dr. Asdrúbal Nóbrega Montenegro, 69|m|0.98
82b55805-320a-4a5a-97aa-039ea2a898bd|NUI Café e Bistrô|-7.118194|-34.840752|cafe|Av. Sen. Ruy Carneiro, 303|m|0.97
e635a158-dd17-471e-b475-0bb0a03f432f|Nui 360|-7.118181|-34.840759|european_restaurant|Av. Sen. Ruy Carneiro, 303|m|0.98
c34f19f0-15dc-4917-bb98-bd1592ad0510|Jardim Restaurante|-7.112948|-34.841049|brazilian_restaurant|R. Inácio Ferreira Serrano, 54|m|0.98
0da4338c-69e9-47bf-bd48-e03262344a96|Pizza Mestre Aeroclube|-7.094474|-34.841522|pizza_restaurant|R. Francisca Bezerra Dias, 390|m|0.96
9958fe62-1329-4a21-a642-7cc380f0ccf3|B7 Sport e Lounge|-7.085343|-34.842159|lounge|Rua João Alfredo Coelho da Fonseca, 131|m|0.98
dcab4f46-3d89-4ded-880c-d4ffa7c6d170|Haytsu Japanese Food|-7.086891|-34.839371|japanese_restaurant|R. Cel. José Gomes de Sá Filho, 321 - Lj 01|m|1.0
69b18275-dcd5-48b0-b346-6503dcaae922|Visse Café e Comida Regional|-7.095326|-34.838253|cafe|R. Mírian Barreto Rabelo, 168 - Sl 01 e 02|m|0.97
1c1fd30e-3960-4f18-af79-2fcbf0740334|China Praia|-7.094292|-34.837242|asian_restaurant||m|0.96
fac5e4fb-8db5-4f5d-941b-31ecca942b6d|Santa Pizza - Praia|-7.09479|-34.837193|pizza_restaurant|R. Ivanice Martins da Câmara, 68|m|0.95
49352954-9870-445d-b9ac-97e994f21e0c|Picui Praia|-7.091787|-34.836353|brazilian_restaurant|Rua Severino Linhares Pordeus, 59|m|1.0
5531e2ed-b089-4576-896b-8fa003d6ca92|Sukasa Sushis e Temakis|-7.087976|-34.837448|japanese_restaurant|R. Lindolfo José Correia das Neves, 447|m|0.98
6905ad68-6f29-4a5e-bfbf-79a10f0595b0|Boteco do Kapitão|-7.087141|-34.836365|bar|Rua Fernando Luiz Henrique dos Santos, 1084|m|0.98
3fc1d919-201a-4519-867a-ec139b54e2e1|Filipéia Trattoria|-7.07688|-34.837219|restaurant|R. Oceano Ártico, 305|m|0.98
2986a2f0-2a30-4ade-93da-6e630d300918|Minerim Trem Bão - Restaurante Mineiro João Pessoa|-7.065347|-34.840981|brazilian_restaurant|Av. Pres. Afonso Pena, 963|m|0.99
4738f4f5-ea53-4d1c-a423-7626d40e48c0|Panela's di Barro|-7.067354|-34.840984|theme_restaurant|Av. Pres. Nilo Peçanha, 159|m|0.98
58b139d1-6dc3-4f68-b171-4063ec8d351f|PB Grill|-7.06707|-34.839973|brazilian_restaurant|Avenida Artur Monteiro Paiva, 541|m|0.97
d542c58f-0995-4892-84e2-69f9669f72c2|Bessa Grill|-7.065672|-34.839764|bar_and_grill_restaurant|Avenida Artur Monteiro Paiva, 1190|m|0.99
d5960fa6-08a1-46bd-97b8-e0085cbd0e03|Pastelaria Beach|-7.064808|-34.840412|brazilian_restaurant|Av. Arthur Monteiro de Paiva, 425|m|0.95
ce6d102f-5ad1-4ebd-ad94-4d35a794344f|Boramar|-7.062862|-34.841602|bar|Av. Arthur Monteiro de Paiva, 1297|m|0.96
aa2e2c68-d508-4af9-9cee-95a7d64c6847|Barril 21|-7.061853|-34.842133|bar_and_grill_restaurant|Av. Arthur Monteiro de Paiva, 1497|m|0.99
e776b7bc-87bb-4819-abe4-a54f11547260|Bessa Brasil|-7.066909|-34.838776|brazilian_restaurant|Av. Arthur Monteiro de Paiva, 1320|m|1.0
3069ea1a-9f1a-4df2-8c24-33b2a8f5175b|Boteco da Villa|-7.148525|-34.805595|brazilian_restaurant|R. Rodrigo Medeiros Neto, 300|m|1.0
6320f46e-3cab-4e5b-9c04-d366e485301a|Pontal do Cabo|-7.145742|-34.806747|seafood_restaurant|Avenida Cabo Branco, 4912|m|0.99
4015c266-0331-4efc-9200-3d8f4a08866e|Corais Bar e Restaurante|-7.145679|-34.806744|bar|Av. Cabo Branco, 5100|m|0.98
1128c8a8-4721-46dd-942c-4c814f4b0603|Peixada do Edson|-7.169706|-34.800842|seafood_restaurant|Av. Panorâmica|m|0.95
c7681d1a-993f-4770-b8a5-b96d449be898|Gulliver Mar Restaurante|-7.14583|-34.804317|seafood_restaurant|Av. Cabo Branco, 5160|m|1.0
400ffd3c-3313-4d6e-b119-eeb4f5e27d17|Lovina Seixas|-7.155479|-34.793537|restaurant|R. dos Pescadores, 426|m|0.99
ede54b67-0d23-4760-83f0-45c93158088e|Estaleiro Restaurante|-7.157606|-34.795002|seafood_restaurant|R. dos Camarões, 95|m|1.0
26e1d601-e44b-4811-8347-62f3034f516f|Lolla's Lounge Bar e Restaurant|-7.159164|-34.795361|bar|R. dos Cajueiros, 45|m|0.99
0ebfaead-25fc-4e56-9e6b-d6f92286cede|Pier Restaurante|-7.158044|-34.795998|restaurant|Rua das Arabaianas, 127|m|0.99
795b5524-b6ac-435b-907d-4043c72f3c3f|Praiô Beach Club|-7.153117|-34.794636|bar|Av dos pescadores em, frente ao n 36|m|0.98
290c2250-de7b-45a4-b144-a9e7e62e9889|Barra Beach Bar e Restaurante|-7.152017|-34.795036|bar|R. dos Pescadores, 10|m|0.97
586326da-ba31-4ce3-be78-c1d93b805fb9|Restaurante Peixada do Amor|-7.159084|-34.796505|seafood_restaurant|R. do Maceió|m|0.98
9d25e97d-c8b2-489a-a671-2a49364fb4ee|Muxima|-7.165555|-34.795944|restaurant|Praia da Penha|m|0.98
$rows$, E'\n')) l where l <> '') t
on conflict (id) do nothing;
