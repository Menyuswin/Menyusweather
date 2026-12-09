// Időjárás-ügyelet – Worker belépési pont. A tiszta logika a logika.js-ben és az ertesites.js-ben van (tesztelhető);
// innen csak az alapértelmezett kezelő exportálható (a Workers a többi exportot belépési pontnak venné).
//   GET  /figyelmeztetesek?lat&lon   hivatalos (HungaroMet / MeteoAlarm) figyelmeztetések egy pontra
//   GET  /vapid-public-key           a push-feliratkozáshoz
//   POST /feliratkozas               { id, subscription, helyek, profil, mod } – új vagy módosított feliratkozás
//   POST /leiratkozas                { id }
//   POST /proba                      { id } – próbaértesítés (5 percenként egyszer)
// Ütemezés: 5 percenként a hivatalos figyelmeztetések (a MeteoAlarm feltétele: legfeljebb 10 perc késés),
// óránként egyszer a saját, profil szerinti riasztások is.
import { FEED_URL, compactFeed, forPoint } from "./logika.js";
import { decodeKey, receiverKey, sendPush } from "./webpush.js";
import { cleanSettings, candidates, pending, messages, prune, placeKey, forecastUrls, mergeForecast, ownAlerts, profileOf, profileId } from "./ertesites.js";

const CACHE_SECONDS = 120;
const APP_URL = "https://menyuswin.github.io/Menyusweather/";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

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
  const put = cache.put(key, copy);
  if (ctx?.waitUntil) ctx.waitUntil(put); else await put;
  return { feed, lekerve };
}

function allowedOrigin(origin) {
  if (origin === "https://menyuswin.github.io") return true;
  try {
    const u = new URL(origin);
    return u.origin === origin && u.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  } catch { return false; }
}

function validEndpoint(endpoint) {
  if (typeof endpoint !== "string") return false;
  try {
    const u = new URL(endpoint), host = u.hostname;
    return u.protocol === "https:" && !u.port && !u.username && !u.password && !u.hash
      && (host === "web.push.apple.com" || host === "fcm.googleapis.com"
        || host.endsWith(".push.services.mozilla.com") || host.endsWith(".notify.windows.com"));
  } catch { return false; }
}

async function readJson(request) {
  const text = await request.text();
  if (text.length > 4096) throw new HttpError(413, "Túl nagy kérés");
  try {
    const data = JSON.parse(text);
    if (data && typeof data === "object" && !Array.isArray(data)) return data;
  } catch { /* lent jelezzük */ }
  throw new HttpError(400, "JSON objektum szükséges");
}

async function subscriptionRecord(data) {
  const s = data.subscription;
  if (!validEndpoint(s?.endpoint)) throw new HttpError(400, "Hibás push-végpont");
  const { p256dh, auth } = s.keys ?? {};
  try { decodeKey(auth, 16); await receiverKey(p256dh); } catch { throw new HttpError(400, "Hibás feliratkozási kulcsok"); }
  let settings;
  try { settings = cleanSettings(data); } catch (e) { throw new HttpError(400, e.message); }
  return { subscription: { endpoint: s.endpoint, keys: { p256dh, auth } }, ...settings };
}

// true: kiment; false: a feliratkozás megszűnt (törölve)
async function deliver(env, key, record, message, urgent) {
  const status = await sendPush(record.subscription, env, message, urgent ? "high" : "normal");
  if (status === 404 || status === 410) { await env.SUBS.delete(key); return false; }
  if (status < 200 || status >= 300) throw new Error("push-szolgáltató: " + status);
  return true;
}

// ---------- HTTP ----------
async function handle(request, env, ctx) {
  const url = new URL(request.url), path = url.pathname;
  const headers = { Vary: "Origin", "Cache-Control": "no-store" };
  const json = (body, status = 200, extra = {}) => Response.json(body, { status, headers: { ...headers, ...extra } });
  try {
    if (path === "/figyelmeztetesek") {
      const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS" };
      if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
      if (request.method !== "GET") return json({ error: "Csak GET" }, 405, cors);
      const lat = Number(url.searchParams.get("lat")), lon = Number(url.searchParams.get("lon"));
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180)
        return json({ error: "Hibás koordináta" }, 400, cors);
      try {
        const { feed, lekerve } = await loadFeed(ctx);
        return json({ ...forPoint(compactFeed(feed), lat, lon), lekerve, forras: "HungaroMet", meteoalarm: "https://www.meteoalarm.org" },
          200, { ...cors, "Cache-Control": "public, max-age=60" });
      } catch (e) {
        console.error("Hírfolyam-hiba", e.message);
        return json({ error: "A hivatalos figyelmeztetések most nem érhetők el" }, 502, cors);
      }
    }

    const origin = request.headers.get("Origin");
    if (origin !== null) {
      if (!allowedOrigin(origin)) throw new HttpError(403, "Tiltott origin");
      headers["Access-Control-Allow-Origin"] = origin;
    }
    const method = path === "/vapid-public-key" ? "GET" : ["/feliratkozas", "/leiratkozas", "/proba"].includes(path) ? "POST" : null;
    if (method && request.method === "OPTIONS")
      return new Response(null, { status: 204, headers: { ...headers, "Access-Control-Allow-Methods": method + ", OPTIONS", "Access-Control-Allow-Headers": "Content-Type" } });
    if (!method || method !== request.method) throw new HttpError(404, "Ismeretlen végpont");
    if (method === "GET") return json({ publicKey: env.VAPID_PUBLIC_KEY });

    const data = await readJson(request);
    if (typeof data.id !== "string" || !uuid.test(data.id)) throw new HttpError(400, "Hibás azonosító");
    const key = "sub:" + data.id.toLowerCase(), now = Date.now();
    if (path === "/leiratkozas") { await env.SUBS.delete(key); return json({ ok: true }); }
    if (path === "/feliratkozas") {
      const next = await subscriptionRecord(data), old = await env.SUBS.get(key, "json");
      next.elkuldve = old?.elkuldve ?? {};
      next.proba = old?.proba ?? null;
      // ami a feliratkozáskor már érvényben van, arról ne szóljon: az oldalon úgyis látszik
      if (!old) {
        try {
          const { feed } = await loadFeed(ctx);
          for (const c of candidates(next, compactFeed(feed, now), null)) next.elkuldve[c.key] = c.expires;
        } catch { /* ha nem megy, az első futás szól */ }
      }
      await env.SUBS.put(key, JSON.stringify(next));
      return json({ ok: true });
    }
    // /proba
    const record = await env.SUBS.get(key, "json");
    if (!record) throw new HttpError(404, "Ismeretlen feliratkozás");
    if (record.proba && now - record.proba < 300000) throw new HttpError(429, "Próba ötpercenként egyszer küldhető");
    record.proba = now;
    await env.SUBS.put(key, JSON.stringify(record));
    let ok;
    try {
      ok = await deliver(env, key, record, { title: "Időjárás-ügyelet", body: "Az értesítések működnek.", url: APP_URL, tag: "ugyelet-proba" }, false);
    } catch (e) { console.error("Próba-push hiba", e.message); throw new HttpError(502, "A push-szolgáltató nem fogadta el az üzenetet"); }
    if (!ok) throw new HttpError(410, "Megszűnt feliratkozás");
    return json({ ok: true });
  } catch (error) {
    if (error instanceof HttpError) return json({ error: error.message }, error.status);
    console.error("Worker-hiba", error.name, error.message);
    return json({ error: "Belső kiszolgálóhiba" }, 500);
  }
}

// ---------- ütemezés ----------
async function allSubs(env) {
  const out = [];
  let cursor;
  do {
    const page = await env.SUBS.list({ prefix: "sub:", cursor });
    for (const { name } of page.keys) {
      const rec = await env.SUBS.get(name, "json");
      if (rec) out.push([name, rec]);
    }
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return out;
}

// profil -> placeKey -> riasztássorok; Open-Meteo kérésenként legfeljebb 50 hely
async function ownAlertsFor(subs) {
  const places = new Map();
  for (const [, r] of subs) {
    if (r.mod === "hivatalos") continue;
    for (const p of r.helyek) {
      const k = placeKey(p);
      if (!places.has(k)) places.set(k, { place: p, profilok: new Map() });
      places.get(k).profilok.set(profileId(r), profileOf(r));
    }
  }
  const byProfile = {}, list = [...places.values()];
  for (let i = 0; i < list.length; i += 50) {
    const chunk = list.slice(i, i + 50), u = forecastUrls(chunk.map(c => c.place));
    try {
      const [d, h] = await Promise.all([fetch(u.daily).then(r => r.json()), fetch(u.hourly).then(r => r.json())]);
      mergeForecast(d, h).forEach((om, j) => {
        const c = chunk[j];
        for (const [id, prof] of c.profilok) {
          try { (byProfile[id] ||= {})[placeKey(c.place)] = ownAlerts(om, c.place, prof); }
          catch (e) { console.error("Riasztásszámítás", e.message); }
        }
      });
    } catch (e) { console.error("Open-Meteo hiba", e.message); }
  }
  return byProfile;
}

async function runScheduled(env, now, ctx) {
  const subs = await allSubs(env);
  if (!subs.length) return;
  let official = [];
  try { official = compactFeed((await loadFeed(ctx)).feed, now); } catch (e) { console.error("Hírfolyam-hiba", e.message); }
  const hourly = new Date(now).getUTCMinutes() < 5;
  const own = hourly ? await ownAlertsFor(subs) : null;
  for (const [key, rec] of subs) {
    try {
      const list = pending(rec, candidates(rec, official, own ? own[profileId(rec)] || {} : null), now);
      const before = JSON.stringify(rec.elkuldve || {});
      rec.elkuldve = prune(rec.elkuldve, now);
      let gone = false;
      for (const m of messages(list, APP_URL)) {
        if (!await deliver(env, key, rec, m.message, m.urgent)) { gone = true; break; }
        for (const [k, exp] of m.keys) rec.elkuldve[k] = exp;
      }
      if (!gone && JSON.stringify(rec.elkuldve) !== before) await env.SUBS.put(key, JSON.stringify(rec));
    } catch (e) { console.error("Értesítési hiba", e.message); }
  }
}

export default {
  fetch: handle,
  async scheduled(controller, env, ctx) { await runScheduled(env, controller.scheduledTime, ctx); }
};
