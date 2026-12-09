// Időjárás-ügyelet – Worker belépési pont. A tiszta logika a logika.js-ben van (tesztelhető);
// innen csak az alapértelmezett kezelő exportálható.
import { FEED_URL, compactFeed, forPoint } from "./logika.js";

const CACHE_SECONDS = 120;

// ---------- hálózat ----------
async function loadFeed(ctx) {
  const cache = caches.default, key = new Request(FEED_URL);
  const hit = await cache.match(key);
  if (hit) return { feed: await hit.json(), lekerve: Number(hit.headers.get("X-Lekerve")) || Date.now() };
  const res = await fetch(FEED_URL, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error("hírfolyam HTTP " + res.status);
  const feed = await res.json(), lekerve = Date.now();
  const copy = new Response(JSON.stringify(feed), { headers: { "Content-Type": "application/json",
    "Cache-Control": "max-age=" + CACHE_SECONDS, "X-Lekerve": String(lekerve) } });
  ctx?.waitUntil?.(cache.put(key, copy));
  return { feed, lekerve };
}

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS" };
function json(body, status = 200, extra = {}) {
  return Response.json(body, { status, headers: { ...CORS, "Cache-Control": "public, max-age=60", ...extra } });
}

async function handle(request, env, ctx) {
  const url = new URL(request.url);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (request.method !== "GET" || url.pathname !== "/figyelmeztetesek") return json({ error: "Ismeretlen végpont" }, 404);
  const lat = Number(url.searchParams.get("lat")), lon = Number(url.searchParams.get("lon"));
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180)
    return json({ error: "Hibás koordináta" }, 400);
  try {
    const { feed, lekerve } = await loadFeed(ctx);
    return json({ ...forPoint(compactFeed(feed), lat, lon), lekerve, forras: "HungaroMet", meteoalarm: "https://www.meteoalarm.org" });
  } catch (e) {
    console.error("Hírfolyam-hiba", e.message);
    return json({ error: "A hivatalos figyelmeztetések most nem érhetők el" }, 502, { "Cache-Control": "no-store" });
  }
}

export default { fetch: handle };
