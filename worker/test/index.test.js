// Futtatás: node --test worker/test
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { regionAt, compactFeed, forPoint } from "../src/logika.js";

const feed = JSON.parse(readFileSync(new URL("./minta-hirfolyam.json", import.meta.url), "utf8"));
const NOW = Date.parse("2026-12-09T12:00:00+01:00");

test("régió: a nagyvárosok a saját NUTS2-régiójukba esnek", () => {
  const cases = [["Budapest", 47.4979, 19.0402, "HU10"], ["Gödöllő (Pest)", 47.5966, 19.3552, "HU10"],
    ["Székesfehérvár", 47.186, 18.4221, "HU21"], ["Győr", 47.6875, 17.6504, "HU22"], ["Pécs", 46.0727, 18.2323, "HU23"],
    ["Miskolc", 48.1035, 20.7784, "HU31"], ["Debrecen", 47.5316, 21.6273, "HU32"], ["Szeged", 46.253, 20.1414, "HU33"],
    ["Siófok", 46.9041, 18.058, "HU23"]];
  for (const [name, lat, lon, code] of cases) assert.equal(regionAt(lat, lon), code, name);
});
test("régió: külföldön nincs találat", () => {
  assert.equal(regionAt(48.2082, 16.3738), null); // Bécs
  assert.equal(regionAt(46.7712, 23.6236), null); // Kolozsvár
});
test("tömörítés: csak az érvényes, legalább sárga, magyar figyelmeztetések", () => {
  const list = compactFeed(feed, NOW);
  assert.ok(list.length >= 1);
  assert.ok(list.every(w => w.szint >= 2 && w.kiadva && w.esemeny));
  const nyd = list.find(w => w.regio === "HU22");
  assert.equal(nyd.szin, "sárga");
  assert.match(nyd.esemeny, /ónos eső/);
  assert.ok(nyd.teendo.length > 20, "a teendő szöveg változatlanul megmarad");
});
test("tömörítés: a lejárt figyelmeztetés kimarad", () => {
  assert.equal(compactFeed(feed, Date.parse("2027-01-01T00:00:00Z")).length, 0);
});
test("pont szerinti szűrés: Győr kapja a nyugat-dunántúli jelzést, Szeged nem", () => {
  const list = compactFeed(feed, NOW);
  const gyor = forPoint(list, 47.6875, 17.6504), szeged = forPoint(list, 46.253, 20.1414);
  assert.equal(gyor.regio_nev, "Nyugat-Dunántúl");
  assert.ok(gyor.figyelmeztetesek.some(w => w.regio === "HU22"));
  assert.ok(szeged.figyelmeztetesek.every(w => w.regio === "HU33"));
});
