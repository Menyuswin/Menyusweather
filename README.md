# Időjárás-ügyelet

Egyoldalas **időjárás-figyelő**: nem csak a hőmérsékletet mutatja, hanem azt is,
mikor kell tenni valamit — széllökés, csapadék, hőség, UV és tűzveszély szerint.

Teljesen önálló statikus oldal: nincs build-lépés, nincs backend, nincs API-kulcs.
A böngésző közvetlenül az [Open-Meteo](https://open-meteo.com) nyilvános API-ját
hívja, ezért helyben (localhoston), GitHub Pages-en vagy bármilyen statikus
tárhelyen ugyanúgy működik, mint korábban a Claude-artifact nézetben.

## Mit tud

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
  vonalként látszanak. Végigpásztázható, mint az idővonal.
- **Három hét csapadéka**: az elmúlt 14 nap és a következő 7 napi csapadéka, a csapadékmentes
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

A fejlécben választható **profil** (Általános, Kert, Kerékpár) mást-mást tekint
figyelmeztetésnek és riasztásnak; a választás a böngészőben megmarad. A pontos
küszöbök mindig a lap alján, „Mikor szól a figyelő” alatt olvashatók, az aktuális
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
  napi bontás, 12 órás óránkénti bontás, plusz 14 nap visszamenőleg a
  csapadékmentes napok sorozatának számításához (`past_days`).

Nincs szerver, nincs fiók, nincs API-kulcs — az Open-Meteo ingyenes, nem
kereskedelmi használatra kulcs nélkül is elérhető, és CORS-fejléccel engedi a
böngészőből induló hívásokat. A friss adat 15 percenként magától frissül.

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

    index.html             a teljes alkalmazás — stílus, jelölés és logika egy fájlban
    manifest.webmanifest   telepíthetőség (PWA)
    sw.js                  service worker: csak a saját fájlokat tárolja, offline tartalék
    icon.svg, icon-*.png   alkalmazásikon
    tests/riasztas.test.js a riasztási logika tesztjei: node tests/riasztas.test.js
    README.md              ez a leírás

Nincs build-lépés és nincs függősége: az egyetlen külső erőforrás a Google Fonts
(IBM Plex Sans / Sans Condensed / Mono) és az Open-Meteo API-k (előrejelzés,
geokódolás, levegőminőség).
