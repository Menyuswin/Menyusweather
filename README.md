# Időjárás-ügyelet

Egyoldalas **időjárás-figyelő**: nem csak a hőmérsékletet mutatja, hanem azt is,
mikor kell tenni valamit — széllökés, csapadék, hőség, UV és tűzveszély szerint.

Teljesen önálló statikus oldal: nincs build-lépés, nincs backend, nincs API-kulcs.
A böngésző közvetlenül az [Open-Meteo](https://open-meteo.com) nyilvános API-ját
hívja, ezért helyben (localhoston), GitHub Pages-en vagy bármilyen statikus
tárhelyen ugyanúgy működik, mint korábban a Claude-artifact nézetben.

## Mit tud

- **Hivatalos figyelmeztetések**: a HungaroMet érvényes figyelmeztetései a hely régiójára
  (a MeteoAlarm közvetítésével, régiós bontásban), változatlan szöveggel, érvényességgel és
  kiadási idővel; 5 percenként frissül. Magyarországon kívül nem jelenik meg.
- **Push-értesítés** (opcionális): a figyelt helyekre akkor is szól, ha a lap nincs nyitva.
  Választható, hogy csak a hivatalos figyelmeztetésekről, a saját piros riasztásokról is,
  vagy minden saját jelzésről; este 10 és reggel 7 között csak a sürgős jelzés jön.
  iPhone-on a főképernyőre tett lapról működik.
- **Figyelmeztetés-sáv** a lap tetején, küszöbalapú riasztásokkal (lásd lentebb).
- **Aktuális mérés**: hőmérséklet, hőérzet, páratartalom, csapadék, szél, széllökés.
- **Széliránytű + Beaufort-létra**: a tartós szél (▲) és a lökés (◆) egy skálán.
- **Tűzveszély-index** 1–5, komponensekre bontva (hőmérséklet, szél, szárazság,
  csapadékmentes napok).
- **7 napos hőmérséklet-sávok** közös skálán, mellette csapadék, lökésmaximum, UV;
  hover-tooltip és táblázatos nézet.
- **72 órás idővonal**: soronként eső, zivatar, szél, hőmérséklet és UV, óránként a kiválasztott
  profil küszöbei szerint színezve (halvány: jelen van, sárga: figyelmeztetés, piros: riasztás),
  éjszakai sávval és napváltással; egérrel vagy ujjal végigpásztázható. Mobilon 48 óra látszik.
- **UV-ablak**: egy mondat arról, mikor 3 feletti az UV ma (vagy holnap), napkeltével és napnyugtával.
- **48 órás összetett grafikon**: hőmérséklet és hőérzet, óránkénti csapadék (halványabb oszlop =
  kisebb esély) és szél (lökés, tartós, irány) közös időtengelyen; a profil küszöbei szaggatott
  vonalként látszanak. Végigpásztázható, mint az idővonal. A hőmérséklet körüli sáv és a lökésoszlopok
  vékony vonala a bizonytalanságot mutatja (a DWD ICON-EPS 40 futásának 10–90%-os szórása, az
  Open-Meteo ensemble API-jából, a fő előrejelzés köré igazítva); alatta egy mondat mondja ki, mennyire
  biztos az előrejelzés, és jelzi, ha a futások egy része már a küszöb feletti lökést mutat.
- **Eltérés a szokásostól**: egy mondat arról, mennyivel melegebb vagy hidegebb a következő 7 nap,
  és mennyi csapadék várható a szokásoshoz (1991–2020, ERA5) képest; a hétnapos grafikonon függőleges
  vonás jelöli a szokásos napi középhőmérsékletet. Takarékosan kéri le: évente egy 13 napos ablakot
  (30 kis kérés), helyenként és hetente egyszer, és a böngésző eltárolja.
- **Csapadék, három hét**: az elmúlt 14 nap és a következő 7 napi csapadéka, a csapadékmentes
  napok jelölésével (ez magyarázza a tűzveszély-indexet).
- **Levegő és pollen**: európai levegőminőségi index (EAQI), PM2,5, PM10 és fajonkénti
  pollen (köztük a parlagfű) az Open-Meteo levegőminőségi API-jából.
- **Áttekintés**: a figyelt helyek egy sorban, a legsúlyosabb riasztással.
- **„Itt vagyok”**: böngészős helymeghatározás (HTTPS vagy localhost kell hozzá).
- **Offline tartalék és telepítés**: az utolsó sikeres adatot helyenként a böngésző
  őrzi, és hiba esetén ezt mutatja „régi adat” jelzéssel; a lap telepíthető
  alkalmazásként (PWA).
- **Helykeresés és figyelt helyek**: névre keres, a többértelmű találatoknál
  (pl. Budapest/Georgia) felkínálja az alternatívákat; a mentett helyek a
  böngésző `localStorage`-ában maradnak.

## Riasztási profilok és küszöbök

**Saját profil.** A láblécben, a „Mikor jelez az oldal” alatt a küszöbök átírhatók: széllökés (Beaufort és napi
km/h), óránkénti és napi eső, napi maximum hőmérséklet. A „Küszöbök szerkesztése” gomb az éppen kiválasztott
profilból indul, és külön „Saját” profilt hoz létre; a böngésző megjegyzi, a megosztható linkbe nem kerül.
Érvénytelen vagy ellentmondó érték (riasztás ≤ figyelmeztetés) helyett az Általános érték marad. Az UV, a fagy és
a levegő az Általános profil szerint működik. Push-értesítésnél a küszöbök a szerverre is felkerülnek (a szerver
korlátok közé szorítja őket), így az értesítések is a saját küszöbök szerint szólnak.

A fejlécben választható **profil** (Általános, Kert, Kerékpár) mást-mást tekint
figyelmeztetésnek és riasztásnak; a választás a böngészőben megmarad. A pontos
küszöbök mindig a lap alján, „Mikor jelez az oldal” alatt olvashatók, az aktuális
profilra kiírva. Az Általános profil értékei:

| Jelenség | Figyelmeztetés | Riasztás |
|---|---|---|
| Széllökés (most) | 6 Beaufort | 8 Beaufort |
| Napi csapadék | 8 mm | 15 mm |
| Óránkénti csapadék | 4 mm | 10 mm |
| Zivatar | zivatar | jégeső |
| Napi maximum | 30 °C | 34 °C |
| Fagy (napi maximum) | 0 °C | −5 °C |
| UV-index | 6 | 8 |
| Tűzveszély | 3/5 | 4/5 |
| Levegőminőség (EAQI) | 60 | 80 |

**Hőségriasztás** az országos (NNGYK) rendszer szerint, a napi középhőmérséklet
alapján: 1. fokozat legalább 1 nap ≥ 25 °C, 2. fokozat legalább 3 egymást követő
nap ≥ 25 °C, 3. fokozat (hőségriadó) legalább 3 egymást követő nap ≥ 27 °C. A
hivatalos középérték négy mérés átlaga, itt az Open-Meteo 24 órás napi közepe
szerepel, ezért közelítés. Ha ez már jelzi a hőséget, a napi maximum csak a
súlyos (riasztási) szinten ad külön sort.

## Hogyan fut

A lap `fetch()`-csel közvetlenül két Open-Meteo végpontot hív, kliens oldalon:

- **Geokódolás** (`geocoding-api.open-meteo.com`) — helynévből koordináta,
  többértelmű találatoknál (pl. Budapest/Georgia) felkínálja az alternatívákat.
- **Előrejelzés** (`api.open-meteo.com/v1/forecast`) — aktuális mérés, 7 napos
  napi bontás, 72 órás óránkénti bontás, plusz 14 nap visszamenőleg a
  csapadékmentes napok sorozatának számításához (`past_days`).

Az időjárás-adathoz nincs szerver, nincs fiók, nincs API-kulcs — az Open-Meteo ingyenes, nem
kereskedelmi használatra kulcs nélkül is elérhető, és CORS-fejléccel engedi a
böngészőből induló hívásokat. A friss adat 15 percenként magától frissül.

Egy kis Cloudflare Worker (`worker/`) két dolgot végez, amit a böngésző egyedül nem tud:

- **Hivatalos figyelmeztetések**: a MeteoAlarm magyar hírfolyamának (nincs CORS-fejléce)
  tömörített, régióra szűrt változata (`GET /figyelmeztetesek?lat&lon`). A régiót a
  koordinátából a 2016-os NUTS2-határok adják (© EuroGeographics). A MeteoAlarm
  feltételei szerint a szöveg változatlan, a kiadás ideje és a HungaroMet neve látszik,
  a láblécben ott a késésről szóló nyilatkozat, és a frissítés 10 percen belül megtörténik.
- **Push-értesítés**: feliratkozás (`/feliratkozas`, `/leiratkozas`, `/proba`), a
  beállítás Cloudflare KV-ben. Ütemezett futás 5 percenként (hivatalos figyelmeztetések),
  óránként a saját riasztások is, ugyanazzal a logikával, mint a lap (`ugyelet-logika.js`).
  A szerverre csak a figyelt helyek neve, ~1 km-re kerekített koordinátája, a profil és a
  mód kerül. A saját helyzet koordinátája nem.

A tűzveszély-index ennek az oldalnak a saját, egyszerűsített becslése
(hőmérséklet, szél, páratartalom, csapadékmentes napok súlyozott átlaga) —
tájékoztató érték, nem hatósági fokozat.

## Futtatás helyben

Egyszerűen megnyitható közvetlenül a böngészőben (dupla kattintás az
`index.html`-en), de a megbízhatóbb út egy helyi statikus szerver:

    python3 -m http.server 8000
    # majd: http://localhost:8000

Ugyanígy működik GitHub Pages-ről vagy bármilyen statikus tárhelyről — a
`main` branch gyökeréből kiszolgálva.

## Fájlok

    index.html             a felület — stílus, jelölés, rajzolás, kezelés
    ugyelet-logika.js      közös logika (adat-összeállítás, riasztási szabályok); a lap és a Worker is ezt használja
    manifest.webmanifest   telepíthetőség (PWA)
    sw.js                  service worker: csak a saját fájlokat tárolja, offline tartalék
    icon.svg, icon-*.png   logó és alkalmazásikon: szélmérő-szerű mutató, a borostyán ív a küszöb fölötti tartomány
    tests/riasztas.test.js a riasztási logika tesztjei: node tests/riasztas.test.js
    worker/                Cloudflare Worker: hivatalos figyelmeztetések és push
                           (tesztek: node --test worker/test/*.test.js;
                           helyben: cd worker && npx wrangler dev --test-scheduled)
    README.md              ez a leírás
    HARMADIK-FELEK.md      adatforrások, ikonok, betűtípus: licencek és forrásjelölés

A laphoz nincs build-lépés és nincs függőség: az egyetlen külső erőforrás a Google Fonts
(IBM Plex Sans / Sans Condensed / Mono) és az Open-Meteo API-k (előrejelzés,
geokódolás, levegőminőség).
