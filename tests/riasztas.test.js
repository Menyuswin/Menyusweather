// Futtatás: node tests/riasztas.test.js
// A riasztási logika tesztjei (nincs függőség).
const fs = require("fs"), vm = require("vm"), path = require("path"), assert = require("assert");

// A közös logikát (ugyelet-logika.js) önmagában futtatja: nincs DOM, nincs hálózat.
const src = fs.readFileSync(path.join(__dirname, "..", "ugyelet-logika.js"), "utf8");
const sandbox = {};
vm.runInNewContext(src, sandbox);
const api = sandbox.UgyeletLogika;
assert(api, "a közös logika nem töltődött be");

const { computeAlerts, nnkHeat, PROFILES, aqiLevel } = api;
const hhmm = (iso) => String(iso).slice(11, 16);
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

// ---- idővonal ----
const { timelineCells, firstTimelineAlert } = api;
const hour = (ido, o) => Object.assign({ ido, kod: 1, homerseklet_c: 15, csapadek_mm: 0, szellokes_kmh: 10, uv: 0, nappal: 1 }, o || {});
let m = 0;
const u = (name, fn) => { fn(); m++; console.log("ok  " + name); };
u("idővonal: nyugodt óra minden sora üres", () => {
  const c = timelineCells(hour("2026-07-10T10:00"), PROFILES.altalanos);
  eq(Object.keys(c).map((k) => c[k][0]), [0, 0, 0, 0, 0]);
});
u("idővonal: eső szintjei (halvány, figyelmeztetés, riasztás)", () => {
  const lv = (mm, p) => timelineCells(hour("2026-07-10T10:00", { csapadek_mm: mm }), p || PROFILES.altalanos).eso[0];
  assert.strictEqual(lv(0.05), 0); assert.strictEqual(lv(1), 1); assert.strictEqual(lv(4), 2); assert.strictEqual(lv(10), 3);
  assert.strictEqual(lv(1, PROFILES.kerekpar), 2);
});
u("idővonal: zivatar, jégeső, hideg, hőség, UV", () => {
  const c = (o, p) => timelineCells(hour("2026-07-10T10:00", o), p || PROFILES.altalanos);
  assert.strictEqual(c({ kod: 95 }).zivatar[0], 2); assert.strictEqual(c({ kod: 99 }).zivatar[0], 3);
  assert.strictEqual(c({ homerseklet_c: -3 }).hom[0], -1); assert.strictEqual(c({ homerseklet_c: 31 }).hom[0], 2); assert.strictEqual(c({ homerseklet_c: 35 }).hom[0], 3);
  assert.strictEqual(c({ uv: 6.5 }).uv[0], 2); assert.strictEqual(c({ uv: 8 }).uv[0], 3); assert.strictEqual(c({ uv: 4 }).uv[0], 1);
});
u("idővonal: az első figyelmeztetés megkeresése", () => {
  const hs = [hour("2026-07-10T10:00"), hour("2026-07-10T11:00"), hour("2026-07-10T12:00", { szellokes_kmh: 55 }), hour("2026-07-10T13:00", { kod: 96 })];
  const f = firstTimelineAlert(hs, PROFILES.altalanos);
  assert.strictEqual(f.i, 2); assert.strictEqual(f.sor, "széllökés");
  assert.strictEqual(firstTimelineAlert(hs.slice(0, 2), PROFILES.altalanos), null);
});
console.log(m + " idővonal-teszt lefutott.");

// ---- az óránkénti (72 órás) adat a riasztássávban ----
let q = 0;
const v = (name, fn) => { fn(); q++; console.log("ok  " + name); };
v("a holnapi széllökés (óránkénti adat) riasztássá válik, és nem csak az idővonalon látszik", () => {
  const tl = [hour("2026-07-10T10:00"), hour("2026-07-11T11:00", { szellokes_kmh: 45 })];
  const al = computeAlerts({ most: {}, napok: [], orak: [], idovonal: tl }, PROFILES.altalanos);
  assert.strictEqual(al.length, 1); assert.strictEqual(al[0][1], "Széllökés"); assert.strictEqual(al[0][0], "warn");
});
v("nincs dupla riasztás: az óránkénti szélriasztás mellett a napi nem ismétlődik", () => {
  const tl = [hour("2026-07-10T10:00"), hour("2026-07-10T14:00", { szellokes_kmh: 70 })];
  const al = computeAlerts({ most: {}, orak: [], idovonal: tl, napok: days([{ szellokes_max_kmh: 70 }]) }, PROFILES.altalanos);
  assert.strictEqual(kinds(al).filter((k) => k === "Viharos szél").length, 0);
  assert.strictEqual(al.filter((a) => a[1] === "Széllökés")[0][0], "crit");
});
console.log(q + " összehangolási teszt lefutott.");

// ---- UV-ablak ----
const { uvWindow, uvText } = api;
let w = 0;
const x = (name, fn) => { fn(); w++; console.log("ok  " + name); };
const day24 = (date, uvs, from) => uvs.map((uv, k) => hour(date + "T" + String((from || 0) + k).padStart(2, "0") + ":00", { uv }));
x("UV: a mai ablak eleje, vége és csúcsa", () => {
  const hs = day24("2026-07-10", [0, 1, 2, 4, 6.4, 5, 3.2, 1], 8);
  const r = uvWindow(hs, PROFILES.altalanos);
  assert.strictEqual(r.nap, "ma"); assert.strictEqual(hhmm(r.tol), "11:00"); assert.strictEqual(hhmm(r.ig), "14:00");
  assert.strictEqual(r.csucs, 6.4); assert.strictEqual(r.eros, true);
  assert(uvText(r).startsWith("Ma 11 és 15 óra között"));
});
x("UV: ha ma már nincs, a holnapi ablakot mutatja", () => {
  const hs = day24("2026-07-10", [0.5, 0, 0], 20).concat(day24("2026-07-11", [1, 3.5, 4, 2], 10));
  const r = uvWindow(hs, PROFILES.altalanos);
  assert.strictEqual(r.nap, "holnap"); assert.strictEqual(r.eros, false);
  assert(uvText(r).startsWith("Holnap 11 és 13 óra között"));
});
x("UV: ha most is magas, „ma X óráig” a mondat", () => {
  const r = uvWindow(day24("2026-07-10", [5, 4, 2], 13), PROFILES.altalanos);
  assert(uvText(r).startsWith("Ma 15 óráig"));
});
x("UV: télen nincs ablak", () => {
  const r = uvWindow(day24("2026-12-10", [0, 0.5, 1.1, 0.8], 10).concat(day24("2026-12-11", [0.4, 1], 11)), PROFILES.altalanos);
  assert.strictEqual(r.nincs, true); assert(uvText(r).includes("napvédelem nem kell"));
});
console.log(w + " UV-teszt lefutott.");

// ---- képernyőolvasó-összefoglaló ----
const { timelineSummary, runsText } = api;
let z = 0;
const y = (name, fn) => { fn(); z++; console.log("ok  " + name); };
y("szakaszok: összefüggő órák egy szakaszba kerülnek", () => {
  const hs = [hour("2026-07-10T10:00"), hour("2026-07-10T11:00", { csapadek_mm: 5 }), hour("2026-07-10T12:00", { csapadek_mm: 6 }), hour("2026-07-10T13:00")];
  const r = runsText(hs, (h) => h.csapadek_mm >= 4);
  assert.strictEqual(r.length, 1); assert(r[0].endsWith("11:00–13:00"));
});
y("összefoglaló: soronként a figyelmeztetések és riasztások", () => {
  const hs = [hour("2026-07-10T10:00", { szellokes_kmh: 45 }), hour("2026-07-10T11:00", { kod: 96 })];
  const t = timelineSummary(hs, PROFILES.altalanos);
  assert(t.includes("Zivatar: riasztás")); assert(t.includes("Szél: figyelmeztetés"));
  assert(timelineSummary([hour("2026-07-10T10:00")], PROFILES.altalanos).includes("egyik sor sem"));
});
console.log(z + " összefoglaló-teszt lefutott.");

// Tűzveszély: hideg vagy nedves időben 1-es, nyáron a szél és a szárazság emeli.
{
  const { fireDanger } = api;
  assert.strictEqual(fireDanger({ szellokes_kmh: 60, paratartalom_pct: 88 }, 3, 0).fokozat, 1);
  assert.strictEqual(fireDanger({ szellokes_kmh: 60, paratartalom_pct: 40 }, 8, 10).ok, "hideg");
  assert.strictEqual(fireDanger({ szellokes_kmh: 22, paratartalom_pct: 85 }, 25, 0).ok, "nedves");
  assert.ok(fireDanger({ szellokes_kmh: 50, paratartalom_pct: 25 }, 34, 12).fokozat >= 4);
  console.log("4 tűzveszély-teszt lefutott.");
}

// Ensemble: percentilisek és a fő előrejelzés köré igazított sáv.
{
  const { buildEnsemble, alignEnsemble, ensembleSummary } = api;
  const hourly = { time: ["2026-12-10T12:00"] };
  for (let m = 0; m < 10; m++) { hourly["temperature_2m_member" + m] = [m]; hourly["wind_gusts_10m_member" + m] = [20 + m * 4]; }
  const e = buildEnsemble({ hourly })["2026-12-10T12:00"];
  assert.strictEqual(e.t_lo, 1); assert.strictEqual(e.t_hi, 8);
  const a = alignEnsemble({ homerseklet_c: 10, szellokes_kmh: 30 }, e);
  assert.ok(a.t_lo < 10 && a.t_hi > 10, "a fő előrejelzés a sávban van");
  assert.strictEqual(Math.round(a.t_hi - a.t_lo), 7);
  const txt = ensembleSummary([{ ido: "2026-12-10T12:00", homerseklet_c: 10, szellokes_kmh: 30 }], { "2026-12-10T12:00": e }, 39, "2026-12-10");
  assert.ok(/legbizonytalanabb/.test(txt) && /futások/.test(txt), txt);
  console.log("3 ensemble-teszt lefutott.");
}

// Szokásos értékek (1991–2020) és az eltérés mondata.
{
  const { doy, buildNormals, anomaly, anomalyText } = api;
  assert.strictEqual(doy("2026-01-01"), 0); assert.strictEqual(doy("2024-02-29"), 59); assert.strictEqual(doy("2026-12-31"), 365);
  const time = [], t = [], p = [];
  for (let y = 1991; y <= 2020; y++) for (let k = 0; k < 365; k++) {
    const d = new Date(Date.UTC(y, 0, 1 + k)).toISOString().slice(0, 10); time.push(d); t.push(5); p.push(1);
  }
  const N = buildNormals(Array.from({ length: 30 }, () => ({ daily: { time, temperature_2m_mean: t, precipitation_sum: p } })));
  const R = api.normalRanges("2026-02-29".replace("29", "28"));
  assert.strictEqual(R.length, 30); assert.strictEqual(R[0].start_date, "1991-02-25"); assert.strictEqual(R[0].end_date, "1991-03-09");
  assert.strictEqual(N.t[100], 5); assert.strictEqual(N.p[100], 1);
  const days = [0, 1, 2, 3, 4, 5, 6].map(i => ({ datum: "2026-04-1" + i, kozep_c: 8, csapadek_mm: 0 }));
  const a = anomaly(days, N);
  assert.strictEqual(Math.round(a.homerseklet_elteres), 3);
  const txt = anomalyText(a);
  assert.ok(/3\.0 °C-kal melegebb/.test(txt) && /csapadék nem várható/.test(txt), txt);
  console.log("3 szokásos-teszt lefutott.");
}

// Saját profil: érvényes értékek bekerülnek, ellentmondóak és hibásak nem.
{
  const { customProfile, customValues } = api;
  const p = customProfile({ gustNowWarn: "4", gustNowCrit: 7, rainDayWarn: "abc", heatWarn: 31, heatCrit: 30 });
  assert.strictEqual(p.nev, "Saját"); assert.strictEqual(p.gustNowWarn, 4); assert.strictEqual(p.gustNowCrit, 7);
  assert.strictEqual(p.rainDayWarn, 8);                                   // hibás: alapérték
  assert.strictEqual(p.heatWarn, 30); assert.strictEqual(p.heatCrit, 34); // riaszt ≤ figyelmeztet: alapérték
  assert.strictEqual(Object.keys(customValues(p)).length, 10);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(customValues(customProfile(null)))), JSON.parse(JSON.stringify(customValues(api.PROFILES.altalanos))));
  console.log("5 saját-profil-teszt lefutott.");
}
