import test from "node:test";
import assert from "node:assert/strict";
import { cleanSettings, candidates, pending, messages, prune, quietHours, placeKey } from "../src/ertesites.js";

const gyor = { nev: "Győr", lat: 47.68, lon: 17.63 };      // HU22
const bp = { nev: "Budapest", lat: 47.5, lon: 19.04 };     // HU10
const warn = (id, szint, regio = "HU22") => ({ id, regio, regio_nev: "Nyugat-Dunántúl", szint, esemeny: "sárga ónos eső figyelmeztetés",
  kezdet: "2026-12-09T05:00:00Z", veg: "2026-12-10T23:00:00Z" });
const DAY_NOON = Date.parse("2026-12-09T11:00:00Z"), NIGHT = Date.parse("2026-12-09T23:30:00Z");

test("beállítások tisztítása", () => {
  const s = cleanSettings({ helyek: [{ nev: " Győr ", lat: 47.6834, lon: 17.6351 }], profil: "nincs", mod: "x" });
  assert.deepEqual(s, { helyek: [{ nev: "Győr", lat: 47.68, lon: 17.64 }], profil: "altalanos", mod: "riasztas" });
  assert.throws(() => cleanSettings({ helyek: [] }));
  assert.throws(() => cleanSettings({ helyek: [{ lat: 99, lon: 0 }] }));
  assert.equal(cleanSettings({ helyek: Array(12).fill(gyor) }).helyek.length, 8);
});

test("hivatalos figyelmeztetés csak a hely régiójára, egyszer", () => {
  const sub = { helyek: [gyor, { ...gyor, nev: "Győr 2" }, bp], mod: "hivatalos" };
  const c = candidates(sub, [warn("a", 2), warn("b", 2, "HU33")], null);
  assert.equal(c.length, 1);
  assert.equal(c[0].key, "o:a");
});

test("saját riasztás: riasztás módban csak a piros, mind módban a sárga is", () => {
  const own = { [placeKey(gyor)]: [["warn", "Széllökés", "53 km/h", "holnap 11:00 körül", "2026-12-10"], ["crit", "Hőség", "35 °C", "ma", "2026-12-09"]] };
  assert.equal(candidates({ helyek: [gyor], mod: "riasztas" }, [], own).length, 1);
  assert.equal(candidates({ helyek: [gyor], mod: "mind" }, [], own).length, 2);
  assert.equal(candidates({ helyek: [gyor], mod: "hivatalos" }, [], own).length, 0);
});

test("súlyosbodáskor új kulcs, ismétlés nincs", () => {
  const sub = { helyek: [gyor], mod: "mind", elkuldve: {} };
  const a = candidates(sub, [], { [placeKey(gyor)]: [["warn", "Széllökés", "x", "ma", "2026-12-09"]] });
  sub.elkuldve[a[0].key] = a[0].expires;
  assert.equal(pending(sub, a, DAY_NOON).length, 0);
  const b = candidates(sub, [], { [placeKey(gyor)]: [["crit", "Széllökés", "x", "ma", "2026-12-09"]] });
  assert.equal(pending(sub, b, DAY_NOON).length, 1);
});

test("csendes órák: éjjel csak a sürgős megy", () => {
  assert.equal(quietHours(NIGHT), true);
  assert.equal(quietHours(DAY_NOON), false);
  const sub = { helyek: [gyor], mod: "hivatalos" };
  const list = candidates(sub, [warn("a", 2), warn("b", 3)], null);
  assert.deepEqual(pending(sub, list, NIGHT).map(c => c.key), ["o:b"]);
  assert.equal(pending(sub, list, DAY_NOON).length, 2);
});

test("helyenként egy üzenet, legfeljebb három sor", () => {
  const list = ["a", "b", "c", "d", "e"].map(id => candidates({ helyek: [gyor], mod: "hivatalos" }, [warn(id, 2)], null)[0]);
  const m = messages(list, "https://x/");
  assert.equal(m.length, 1);
  assert.equal(m[0].message.body.split("\n").length, 4);
  assert.match(m[0].message.body, /és még 2 jelzés/);
  assert.equal(m[0].message.url, "https://x/?hely=Gy%C5%91r");
  assert.equal(m[0].keys.length, 5);
});

test("lejárt kulcsok törlése", () => {
  assert.deepEqual(prune({ a: 10, b: 30 }, 20), { b: 30 });
});

test("saját profil: a küszöböket a szerver korlátok közé szorítja", () => {
  const s = cleanSettings({ helyek: [{ nev: "Győr", lat: 47.68, lon: 17.63 }], profil: "sajat",
    kuszobok: { gustNowWarn: 4, gustNowCrit: 7, rainHourWarn: 9999, heatWarn: 30, heatCrit: 20 } });
  assert.equal(s.profil, "sajat");
  assert.equal(s.kuszobok.gustNowWarn, 4);
  assert.equal(s.kuszobok.gustNowCrit, 7);
  assert.equal(s.kuszobok.rainHourWarn, 4);   // érvénytelen: alapérték
  assert.equal(s.kuszobok.heatWarn, 30); assert.equal(s.kuszobok.heatCrit, 34);  // riaszt ≤ figyelmeztet: alapérték
  assert.equal(cleanSettings({ helyek: [{ lat: 1, lon: 1 }], profil: "kert", kuszobok: { gustNowWarn: 1 } }).kuszobok, undefined);
});
