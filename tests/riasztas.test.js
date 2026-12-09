// Futtatás: node tests/riasztas.test.js
// Az index.html szkriptjét DOM-csonkokkal futtatja, és a riasztási logikát ellenőrzi (nincs függőség).
const fs = require("fs"), vm = require("vm"), path = require("path"), assert = require("assert");

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const js = html.slice(html.indexOf("<script>") + 8, html.indexOf("</script>"));

function stub() {
  return new Proxy(function () {}, {
    get: (t, p) => (p === Symbol.toPrimitive ? () => "" : p === "length" ? 0 : stub()),
    apply: () => stub(), set: () => true, construct: () => stub()
  });
}
let api;
const sandbox = {
  document: { getElementById: stub, createElement: stub, addEventListener() {}, querySelectorAll: () => [] },
  localStorage: { getItem: () => null, setItem() {} },
  navigator: {}, location: { protocol: "file:" },
  fetch: () => new Promise(() => {}), setTimeout: () => 0, clearTimeout() {},
  __UGYELET_TEST__: (x) => { api = x; }
};
sandbox.window = sandbox;
sandbox.window.matchMedia = () => ({ matches: false, addEventListener() {} });
vm.runInNewContext(js, sandbox);
assert(api, "a tesztkapu nem hívódott meg");

const { computeAlerts, nnkHeat, PROFILES, aqiLevel } = api;
const day = (datum, o) => Object.assign({ datum, min_c: 10, max_c: 20, kozep_c: 15, csapadek_mm: 0, szellokes_max_kmh: 20, uv_max: 2, kod: 1 }, o || {});
const days = (arr) => arr.map((o, i) => day("2026-07-" + String(10 + i).padStart(2, "0"), o));
const eq = (a, b) => assert.strictEqual(JSON.stringify(a), JSON.stringify(b));
const kinds = (al) => al.map((a) => a[1]);
let n = 0;
const t = (name, fn) => { fn(); n++; console.log("ok  " + name); };

t("nyugodt nap: nincs riasztás", () => {
  eq(computeAlerts({ most: {}, napok: days([{}, {}]), orak: [] }, PROFILES.altalanos), []);
});
t("NNK: egy 25 °C-os nap = 1. fokozat", () => {
  assert.strictEqual(nnkHeat(days([{}, { kozep_c: 25.4 }, {}])).fokozat, 1);
});
t("NNK: három 25 °C-os nap = 2. fokozat", () => {
  assert.strictEqual(nnkHeat(days([{ kozep_c: 25 }, { kozep_c: 26 }, { kozep_c: 26.9 }])).fokozat, 2);
});
t("NNK: három 27 °C-os nap = 3. fokozat (hőségriadó)", () => {
  const r = nnkHeat(days([{}, { kozep_c: 27 }, { kozep_c: 28 }, { kozep_c: 27.5 }]));
  assert.strictEqual(r.fokozat, 3); assert.strictEqual(r.hossz, 3);
});
t("NNK: a megszakított sorozat nem számít háromnak", () => {
  assert.strictEqual(nnkHeat(days([{ kozep_c: 27 }, { kozep_c: 20 }, { kozep_c: 27 }, { kozep_c: 27 }])).fokozat, 1);
});
t("hőség: NNK mellett a 30 °C-os maximum nem ad külön sort, a 34 °C igen", () => {
  const w = computeAlerts({ most: {}, orak: [], napok: days([{ kozep_c: 26, max_c: 31 }]) }, PROFILES.altalanos);
  eq(kinds(w), ["Hőségriasztás"]);
  const c = computeAlerts({ most: {}, orak: [], napok: days([{ kozep_c: 26, max_c: 35 }]) }, PROFILES.altalanos);
  assert(kinds(c).includes("Hőség"));
});
t("hőség: NNK nélkül a 31 °C-os maximum figyelmeztet", () => {
  const w = computeAlerts({ most: {}, orak: [], napok: days([{ kozep_c: 22, max_c: 31 }]) }, PROFILES.altalanos);
  eq(kinds(w), ["Hőség"]);
});
t("zivatar és jégeső az óránkénti adatból", () => {
  const o = (kod) => [{ ido: "2026-07-10T14:00", kod, csapadek_mm: 0 }];
  eq(computeAlerts({ most: {}, napok: [], orak: o(95) })[0].slice(0, 2), ["warn", "Zivatar"]);
  eq(computeAlerts({ most: {}, napok: [], orak: o(99) })[0].slice(0, 2), ["crit", "Zivatar"]);
});
t("heves eső: 4 mm/óra figyelmeztet, 10 mm/óra riaszt", () => {
  const o = (mm) => [{ ido: "2026-07-10T15:00", kod: 63, csapadek_mm: mm }];
  assert.strictEqual(computeAlerts({ most: {}, napok: [], orak: o(3.9) }, PROFILES.altalanos).length, 0);
  assert.strictEqual(computeAlerts({ most: {}, napok: [], orak: o(4) }, PROFILES.altalanos)[0][0], "warn");
  assert.strictEqual(computeAlerts({ most: {}, napok: [], orak: o(10) }, PROFILES.altalanos)[0][0], "crit");
});
t("profil: kerékpárosnak a gyenge eső is jelzés, általánosnak nem", () => {
  const d = { most: {}, napok: [], orak: [{ ido: "2026-07-10T15:00", kod: 61, csapadek_mm: 1.5 }] };
  assert.strictEqual(computeAlerts(d, PROFILES.altalanos).length, 0);
  assert.strictEqual(computeAlerts(d, PROFILES.kerekpar)[0][1], "Heves eső");
});
t("profil: a kert fagyveszélyt jelez áprilistól októberig, télen nem", () => {
  const mk = (datum) => ({ most: {}, orak: [], napok: [day(datum, { min_c: -1, max_c: 8, kozep_c: 3 })] });
  assert(kinds(computeAlerts(mk("2026-04-20"), PROFILES.kert)).includes("Fagyveszély"));
  assert(!kinds(computeAlerts(mk("2026-12-20"), PROFILES.kert)).includes("Fagyveszély"));
  assert(!kinds(computeAlerts(mk("2026-04-20"), PROFILES.altalanos)).includes("Fagyveszély"));
});
t("széllökés most: 6 Bf figyelmeztet, 8 Bf riaszt", () => {
  assert.strictEqual(computeAlerts({ most: { szellokes_beaufort: 6, szellokes_kmh: 45 }, napok: [], orak: [] }, PROFILES.altalanos)[0][0], "warn");
  assert.strictEqual(computeAlerts({ most: { szellokes_beaufort: 8, szellokes_kmh: 70 }, napok: [], orak: [] }, PROFILES.altalanos)[0][0], "crit");
});
t("levegőminőség: EAQI 60 figyelmeztet, 80 riaszt, 59 nem", () => {
  const d = (aqi) => ({ most: {}, napok: [], orak: [], levego: { aqi } });
  assert.strictEqual(computeAlerts(d(59), PROFILES.altalanos).length, 0);
  assert.strictEqual(computeAlerts(d(60), PROFILES.altalanos)[0][0], "warn");
  assert.strictEqual(computeAlerts(d(80), PROFILES.altalanos)[0][0], "crit");
  assert.strictEqual(aqiLevel(34).txt, "elfogadható");
});
t("a riasztások súlyosság szerint rendezettek", () => {
  const al = computeAlerts({ most: {}, orak: [], napok: days([{ uv_max: 7, max_c: 36, kozep_c: 22 }]) }, PROFILES.altalanos);
  assert.strictEqual(al[0][0], "crit");
});
console.log("\n" + n + " teszt lefutott.");
