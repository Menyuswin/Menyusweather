// Időjárás-ügyelet – push-értesítések tiszta logikája (tesztelhető, nincs hálózat és KV).
// Ki mit kap: a hivatalos (HungaroMet) figyelmeztetéseket mindenki, a saját profil szerinti riasztásokat
// a „riasztas” módban csak a pirosat, a „mind” módban a sárgát is. Egy eseményről egyszer szól;
// súlyosbodáskor (sárga → piros) újra. Este 10 és reggel 7 között csak a sürgős jelzés megy ki.

import "../../ugyelet-logika.js";
import { regionAt } from "./logika.js";

export const L = globalThis.UgyeletLogika;
export const MAX_PLACES = 8;
export const MODES = ["hivatalos", "riasztas", "mind"];
const DAY = 86400000;
const ZONE = "Europe/Budapest";

// A koordináták ~1 km-re kerekítve kerülnek a szerverre.
export function round2(v) { return Math.round(v * 100) / 100; }
export function placeKey(p) { return p.lat.toFixed(2) + "," + p.lon.toFixed(2); }

export function cleanSettings(data) {
  if (!Array.isArray(data.helyek) || !data.helyek.length) throw new Error("Legalább egy hely kell");
  const helyek = data.helyek.slice(0, MAX_PLACES).map(h => {
    const lat = Number(h?.lat), lon = Number(h?.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) throw new Error("Hibás hely");
    return { nev: String(h.nev || "").trim().slice(0, 60) || "Hely", lat: round2(lat), lon: round2(lon) };
  });
  const profil = data.profil === "sajat" || L.PROFILES[data.profil] ? data.profil : "altalanos";
  const out = { helyek, profil, mod: MODES.includes(data.mod) ? data.mod : "riasztas" };
  // saját profilnál a (korlátok közé szorított) küszöbök is mennek; a szerver nem bízik a kliens értékeiben
  if (profil === "sajat") out.kuszobok = L.customValues(L.customProfile(data.kuszobok));
  return out;
}

// A feliratkozás küszöbprofilja és egy azonosító a csoportosításhoz (azonos küszöbű feliratkozók közös számítása).
export function profileOf(sub) {
  if (sub.profil === "sajat") return L.customProfile(sub.kuszobok);
  return L.PROFILES[sub.profil] || L.PROFILES.altalanos;
}
export function profileId(sub) {
  return sub.profil === "sajat" ? "sajat:" + JSON.stringify(L.customValues(L.customProfile(sub.kuszobok))) : sub.profil;
}

export function budapestHour(now) {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: ZONE, hour: "2-digit", hourCycle: "h23" }).format(now));
}
export function quietHours(now) { const h = budapestHour(now); return h >= 22 || h < 7; }

const fmt = new Intl.DateTimeFormat("hu-HU", { timeZone: ZONE, month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
function when(iso) { const t = Date.parse(iso); return Number.isFinite(t) ? fmt.format(t) : "–"; }

// Egy feliratkozó összes lehetséges értesítése.
// official: compactFeed lista; own: placeKey -> computeAlerts-sorok (csak az óránkénti futásban van).
export function candidates(sub, official, own) {
  const out = [], seenOfficial = new Set();
  for (const p of sub.helyek) {
    const region = regionAt(p.lat, p.lon);
    for (const w of official) {
      if (w.regio !== region || seenOfficial.has(w.id)) continue;
      seenOfficial.add(w.id);
      out.push({ key: "o:" + w.id, hely: p, urgent: w.szint >= 3, expires: Date.parse(w.veg) || Date.now() + 2 * DAY,
        line: "Hivatalos: " + w.esemeny + " (" + w.regio_nev + "), " + when(w.kezdet) + " – " + when(w.veg) });
    }
    if (sub.mod === "hivatalos" || !own) continue;
    for (const a of own[placeKey(p)] || []) {
      if (sub.mod === "riasztas" && a[0] !== "crit") continue;
      out.push({ key: "s:" + placeKey(p) + ":" + a[1] + ":" + a[4] + ":" + a[0], hely: p, urgent: a[0] === "crit" && /^(ma|most|\d)/.test(a[3]),
        expires: Date.parse(a[4] + "T23:59:59Z") + DAY || Date.now() + 2 * DAY,
        line: a[1] + ": " + a[2] + " — " + a[3] });
    }
  }
  return out;
}

// Ami még nem ment ki; csendes órákban csak a sürgős.
export function pending(sub, list, now) {
  const sent = sub.elkuldve || {}, quiet = quietHours(now);
  return list.filter(c => !sent[c.key] && (!quiet || c.urgent));
}

// Helyenként egy értesítés (a „tag” miatt az újabb felülírja a régit), legfeljebb három sorral.
export function messages(list, appUrl) {
  const byPlace = new Map();
  for (const c of list) {
    const k = placeKey(c.hely);
    if (!byPlace.has(k)) byPlace.set(k, { hely: c.hely, items: [] });
    byPlace.get(k).items.push(c);
  }
  return [...byPlace.values()].map(({ hely, items }) => {
    const lines = items.slice(0, 3).map(c => c.line);
    if (items.length > 3) lines.push("és még " + (items.length - 3) + " jelzés");
    const q = hely.nev === "Helyzetem"
      ? "?lat=" + hely.lat + "&lon=" + hely.lon + "&nev=" + encodeURIComponent(hely.nev)
      : "?hely=" + encodeURIComponent(hely.nev);
    return { message: { title: "Időjárás-ügyelet · " + hely.nev, body: lines.join("\n"), url: appUrl + q, tag: "ugyelet-" + placeKey(hely) },
      keys: items.map(c => [c.key, c.expires]), urgent: items.some(c => c.urgent) };
  });
}

export function prune(sent, now) {
  const out = {};
  for (const [k, exp] of Object.entries(sent || {})) if (exp > now) out[k] = exp;
  return out;
}

// Az óránkénti saját riasztásokhoz: két kicsi kérés (napi adat 14 nap visszamenőleg; óránkénti csak 4 napra),
// hogy a Worker kevés CPU-t használjon. Az eredmény ugyanaz az alak, mint amit az oldal kap.
export function forecastUrls(places) {
  const Q = L.FORECAST_QUERY, base = "https://api.open-meteo.com/v1/forecast?";
  const coords = { latitude: places.map(p => p.lat).join(","), longitude: places.map(p => p.lon).join(",") };
  const qs = o => Object.entries(o).map(([k, v]) => k + "=" + encodeURIComponent(v)).join("&");
  return {
    daily: base + qs({ ...coords, daily: Q.daily, timezone: Q.timezone, past_days: Q.past_days, forecast_days: Q.forecast_days }),
    hourly: base + qs({ ...coords, current: Q.current, hourly: Q.hourly, timezone: Q.timezone, forecast_days: 4, wind_speed_unit: Q.wind_speed_unit })
  };
}
export function mergeForecast(dailyRes, hourlyRes) {
  const D = Array.isArray(dailyRes) ? dailyRes : [dailyRes], H = Array.isArray(hourlyRes) ? hourlyRes : [hourlyRes];
  return D.map((d, i) => ({ current: H[i]?.current, hourly: H[i]?.hourly, daily: d.daily, elevation: d.elevation }));
}
export function ownAlerts(om, place, profile) {
  const d = L.assemble({ lat: place.lat, lon: place.lon, magassag_m: null, feloldva: { nev: place.nev, tovabbi_talalatok: [] } }, om);
  return L.computeAlerts(d, profile);
}
