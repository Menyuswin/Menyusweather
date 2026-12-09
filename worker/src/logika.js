// Időjárás-ügyelet – hivatalos figyelmeztetések közvetítője.
// A MeteoAlarm magyar hírfolyamát (HungaroMet) tömöríti, és egy koordinátához megadja az érvényes
// figyelmeztetéseket. A böngésző közvetlenül nem hívhatja a hírfolyamot (nincs CORS-fejléc).
//
// MeteoAlarm feltételek (Terms and Conditions, 5. pont): a kiadás ideje, az országos szolgálat neve,
// a www.meteoalarm.org link és a késésről szóló nyilatkozat megjelenítése kötelező; a késés átlagosan
// 5 perc alatt, legfeljebb 10 perc. Ezért a gyorsítótár rövid (CACHE_SECONDS), a szövegek változatlanok.

import { REGIONS, REGION_NAMES } from "./regiok.js";

export const FEED_URL = "https://feeds.meteoalarm.org/api/v1/warnings/feeds-hungary";

const LEVELS = { 2: "sárga", 3: "narancs", 4: "piros" };
const TYPES = { 1: "szél", 2: "hó-jég", 3: "zivatar", 4: "köd", 5: "hőség", 6: "hideg", 7: "part", 8: "erdőtűz",
  9: "lavina", 10: "eső", 12: "árvíz", 13: "eső-árvíz" };

// ---------- régió keresése (sugárkövetés) ----------
function inRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
export function regionAt(lat, lon) {
  for (const [code, polygons] of Object.entries(REGIONS)) {
    for (const [outer, ...holes] of polygons) {
      if (inRing(lon, lat, outer) && !holes.some(h => inRing(lon, lat, h))) return code;
    }
  }
  return null;
}

// ---------- a hírfolyam tömörítése ----------
function params(info) {
  const out = {};
  for (const p of info.parameter || []) out[p.valueName] = p.value;
  return out;
}
// Csak az érvényes, legalább sárga, magyar nyelvű figyelmeztetések; a szövegek változatlanul.
export function compactFeed(feed, now = Date.now()) {
  const out = [];
  for (const w of feed?.warnings || []) {
    const a = w.alert || {};
    if (a.status !== "Actual" || a.msgType === "Cancel") continue;
    for (const info of a.info || []) {
      if (!String(info.language || "").startsWith("hu")) continue;
      const p = params(info);
      const level = parseInt(p.awareness_level, 10);
      if (!(level >= 2)) continue;
      if (info.expires && Date.parse(info.expires) <= now) continue;
      const type = parseInt(p.awareness_type, 10);
      for (const area of info.area || []) {
        const code = (area.geocode || []).find(g => g.valueName === "NUTS2")?.value;
        if (!code) continue;
        out.push({
          id: a.identifier, regio: code, regio_nev: area.areaDesc || REGION_NAMES[code] || code,
          szint: level, szin: LEVELS[level] || "", tipus: TYPES[type] || "", tipus_kod: type || null,
          esemeny: info.event || "", cim: info.headline || "", leiras: info.description || "", teendo: info.instruction || "",
          kezdet: info.onset || info.effective || null, veg: info.expires || null, kiadva: a.sent || null,
          web: info.web || "https://www.met.hu/idojaras/veszelyjelzes/"
        });
      }
    }
  }
  out.sort((x, y) => y.szint - x.szint || String(x.kezdet).localeCompare(String(y.kezdet)));
  return out;
}

export function forPoint(list, lat, lon) {
  const regio = regionAt(lat, lon);
  return { regio, regio_nev: regio ? REGION_NAMES[regio] : null, figyelmeztetesek: regio ? list.filter(w => w.regio === regio) : [] };
}

