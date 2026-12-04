# Forever Auction

Aukční přehled pro World of Warcraft: Forever. Úvod ukazuje pět největších růstů a pět největších poklesů tržní ceny za posledních 24 hodin u základních itemů na vybrané aukci. Kliknutím na item otevřeš jeho report. Výchozí trh je Evropa, PvE, Horda. Volbu regionu, trhu a aukce lze změnit v horní liště. Názvy z katalogu se vyhledávají v angličtině a fungují i číselná ID.

Hodinový přehled srovnává nejnižší výkupní cenu ze dvou sousedních hodinových snímků stejné aukce. Zahrnuje zbraně, zbroj, recepty, výrobní suroviny a produkty povolání. Údaje poskytuje [Auction House](https://auctionhouse.tk.gg/data/) z API Blizzardu. Pokud cena v některé z obou hodin chybí, item se do pořadí vynechá.

Žebříčky vyžadují nejméně 3 aukční nabídky. U zbraní, zbroje a receptů musí být na trhu alespoň 10 kusů, u ostatních předmětů alespoň 30. Zbroj a zbraně se zobrazují od kvality Uncommon. Počet kusů je uvedený pod cenou.

Přehled podle profese ukazuje v jedné tabulce až pět růstů a pět poklesů za 24 hodin. Používá stejné podmínky nabídky a kvality. Z katalogu profesí bere suroviny, výrobky i předměty, které učí recept. U bylinkářství, těžby a stahování kůží zahrnuje i příslušné skupiny surovin.

## Místní spuštění

Stačí Node.js 24. Příkazy se spouštějí z této složky. Instalace balíčků není potřeba.

```powershell
node --test
node scripts/serve.mjs
```

Aplikace poslouchá na `http://127.0.0.1:4173`. Pro jiný port nastav `PORT`. `node scripts/build.mjs` vygeneruje nasaditelný Cloudflare Worker pro Sites.

## Render

Soubor [render.yaml](render.yaml) vytvoří bezplatnou Node.js službu v regionu Frankfurt. Propojí se jako Blueprint s repozitářem, jehož kořen odpovídá této složce. Služba při sestavení spustí testy a za běhu používá port přidělený Renderem.

Aplikace je na adrese `onrender.com` veřejně přístupná bez přihlášení. Render kontroluje dostupnost přes `/healthz`, který vrací HTTP 204. Volitelné údaje pro přímé Blizzard API se nastavují v Environment.

## Data a obnova

Vyhledávání, historické hodnoty a výchozí nejnovější snímek poskytuje veřejný archiv [Umbral Market](https://umbralmarket.com/forever/developers), který sbírá data z Blizzard API zhruba každou hodinu, i když je aplikace zavřená. Otevřený report načítá nový snímek každou hodinu. Lze ho obnovit okamžitě a vrátí-li se uživatel na neaktivní kartu po hodině, obnoví se sám. Starší snímky jsou označené časem publikace.

Přímé načítání aktuální ceny a množství lze zapnout serverovými hodnotami `BLIZZARD_CLIENT_ID` a `BLIZZARD_CLIENT_SECRET` z [Blizzard Developer Portal](https://develop.battle.net/). Pro místní běh je ulož do ignorovaného souboru `.env`. V hostované verzi je nastav jako neveřejné proměnné prostředí a znovu nasaď verzi. Server použije oficiální OAuth a aukční snapshot pro daný trh. Pokud přímý snímek není dostupný nebo je starší, zobrazí se nejnovější dostupná data z archivu. Přímý režim závisí na zatím oficiálně nezdokumentovaných cestách Forever, které jsou popsané v [měření API](https://blizzard.pinta.land/forever/auctions/).

Graf používá denní tržní ceny za kus. Týdenní přehled vychází z mediánů posledních 30 dokončených dní podle místního času v Praze, nejméně ze dvou pozorování příslušného dne. Každý den má jedno doporučení. Když je obvyklá cena dne nižší než aktuální výkup, zobrazí se nákup a rozdíl cen jako úspora. Když obvyklá cena dne po provizi převyšuje aktuální výkup, zobrazí se prodej a tento rozdíl jako čistý zisk. Jinak má den doporučení Počkat. [Měření v herním klientovi](https://wowfah.com/reports/wow-forever-auction-house-fees-measured) potvrzuje 5 % pro Alliance a Hordu a 15 % pro Blackwater. Při prodeji se vklad vrací. Tržní signál porovnává výkupní cenu s mediánem dokončených dní za poslední dva týdny a vyžaduje nejméně 7 hodnot. Hranice pro nákup nebo prodej je 8 % po provizi.
