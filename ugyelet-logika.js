/* Időjárás-ügyelet – közös, tiszta logika: adat-összeállítás és riasztási szabályok.
   Az oldal sima <script>-ként tölti be (fájlból megnyitva is működik), a Worker importálja.
   Nincs benne DOM- vagy hálózati hívás; a felület az index.html-ben van. */
(function (root) {
  "use strict";

  var PAST_DAYS = 14, FORECAST_DAYS = 7, HOURS = 12, TL_HOURS = 72;
  // Az Open-Meteo előrejelzés-kérés mezői: ezekből épül fel minden, amit az oldal és a Worker számol.
  var FORECAST_QUERY = {
    current: "temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m",
    hourly: "wind_speed_10m,wind_gusts_10m,wind_direction_10m,precipitation,precipitation_probability,weather_code,temperature_2m,apparent_temperature,uv_index,is_day",
    daily: "weather_code,temperature_2m_max,temperature_2m_min,temperature_2m_mean,sunrise,sunset,precipitation_sum,wind_speed_10m_max,wind_gusts_10m_max,uv_index_max",
    timezone: "auto", past_days: PAST_DAYS, forecast_days: FORECAST_DAYS, wind_speed_unit: "kmh"
  };
  function num(v, d) {
    if (v == null || isNaN(v)) return "–";
    var t = Number(v).toFixed(d == null ? 0 : d);
    return /^-0(\.0+)?$/.test(t) ? t.slice(1) : t;
  }
  function clamp01(v) { return Math.max(0, Math.min(1, v)); }
  function beaufort(kmh) {
    if (kmh == null || isNaN(kmh)) return null;
    var t = [1, 6, 12, 20, 29, 39, 50, 62, 75, 89, 103, 118];
    for (var i = 0; i < t.length; i++) if (kmh < t[i]) return i;
    return 12;
  }
  function wxText(code) { return code == null ? "" : (WX_TXT[code] || "változó"); }
  function hhmm(iso) { return (iso || "").slice(11, 16); }
  function compassDir(deg) {
    if (deg == null || isNaN(deg)) return null;
    var i = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
    return COMPASS[i];
  }
  // Európai levegőminőségi index (EAQI) sávjai
  function aqiLevel(v) {
    if (v < 20) return { txt: "jó", sev: "ok", i: 1 };
    if (v < 40) return { txt: "elfogadható", sev: "ok", i: 2 };
    if (v < 60) return { txt: "közepes", sev: "warn", i: 3 };
    if (v < 80) return { txt: "rossz", sev: "warn", i: 4 };
    if (v < 100) return { txt: "nagyon rossz", sev: "crit", i: 5 };
    return { txt: "rendkívül rossz", sev: "crit", i: 6 };
  }
  // Pollen: az Open-Meteo nem ad fajonkénti határt, ezért egy durva, közös skála (szem/m³)
  function pollenLevel(v) { return v < 10 ? "alacsony" : v < 50 ? "közepes" : v < 200 ? "magas" : "nagyon magas"; }
  function buildAir(om) {
    var c = om && om.current;
    if (!c) return null;
    var pollen = [];
    POLLEN.forEach(function (p) { if (c[p[0]] != null && c[p[0]] > 0) pollen.push({ nev: p[1], ertek: c[p[0]] }); });
    pollen.sort(function (a, b) { return b.ertek - a.ertek; });
    var hasPollenData = POLLEN.some(function (p) { return c[p[0]] != null; });
    return { aqi: c.european_aqi, pm10: c.pm10, pm25: c.pm2_5, pollen: pollen, pollen_adat: hasPollenData };
  }
  function buildNow(om) {
    var c = om.current || {};
    var wb = beaufort(c.wind_speed_10m), gb = beaufort(c.wind_gusts_10m);
    return {
      homerseklet_c: c.temperature_2m, hoerzet_c: c.apparent_temperature,
      paratartalom_pct: c.relative_humidity_2m, csapadek_mm: c.precipitation,
      szel_kmh: c.wind_speed_10m, szellokes_kmh: c.wind_gusts_10m,
      szel_irany_fok: c.wind_direction_10m, szel_irany: compassDir(c.wind_direction_10m),
      szel_beaufort: wb, szellokes_beaufort: gb, szel_beaufort_cimke: wb != null ? BF[wb] : null,
      kod: c.weather_code
    };
  }
  function todayIndex(om) {
    var todayStr = (om.current && om.current.time || "").slice(0, 10);
    var idx = om.daily.time.indexOf(todayStr);
    return idx >= 0 ? idx : Math.min(PAST_DAYS, om.daily.time.length - 1);
  }
  function buildDays(om, idx) {
    var t = om.daily.time, out = [];
    for (var i = idx; i < Math.min(idx + FORECAST_DAYS, t.length); i++) {
      out.push({
        datum: t[i], min_c: om.daily.temperature_2m_min[i], max_c: om.daily.temperature_2m_max[i],
        kozep_c: om.daily.temperature_2m_mean ? om.daily.temperature_2m_mean[i] : null,
        csapadek_mm: om.daily.precipitation_sum[i], szel_max_kmh: om.daily.wind_speed_10m_max[i],
        szellokes_max_kmh: om.daily.wind_gusts_10m_max[i], uv_max: om.daily.uv_index_max[i],
        kod: om.daily.weather_code ? om.daily.weather_code[i] : null,
        napkelte: om.daily.sunrise ? om.daily.sunrise[i] : null, napnyugta: om.daily.sunset ? om.daily.sunset[i] : null
      });
    }
    return out;
  }
  // az elmúlt (legfeljebb) 14 nap napi adata, a mai nap nélkül
  function buildPast(om, idx) {
    var out = [];
    for (var i = Math.max(0, idx - PAST_DAYS); i < idx; i++) {
      out.push({ datum: om.daily.time[i], csapadek_mm: om.daily.precipitation_sum[i], max_c: om.daily.temperature_2m_max[i], min_c: om.daily.temperature_2m_min[i] });
    }
    return out;
  }
  function drySpell(om, idx) {
    var p = om.daily.precipitation_sum, n = 0;
    for (var i = idx - 1; i >= 0; i--) {
      if (p[i] != null && p[i] < 0.2) n++; else break;
    }
    return n;
  }
  function hourStart(om) {
    var times = om.hourly.time, nowIso = om.current && om.current.time;
    var start = times.indexOf(nowIso);
    if (start < 0) {
      var nowMs = Date.now();
      start = times.length;
      for (var i = 0; i < times.length; i++) { if (new Date(times[i]).getTime() >= nowMs) { start = i; break; } }
    }
    return start;
  }
  // 72 órás idővonal: óránként az összes riasztáshoz szükséges mező
  function buildTimeline(om) {
    var H = om.hourly, start = hourStart(om), out = [];
    for (var j = start; j < Math.min(start + TL_HOURS, H.time.length); j++) {
      out.push({
        ido: H.time[j], kod: H.weather_code ? H.weather_code[j] : null,
        homerseklet_c: H.temperature_2m ? H.temperature_2m[j] : null,
        hoerzet_c: H.apparent_temperature ? H.apparent_temperature[j] : null,
        szel_irany_fok: H.wind_direction_10m ? H.wind_direction_10m[j] : null,
        csapadek_mm: H.precipitation ? H.precipitation[j] : null,
        esely_pct: H.precipitation_probability ? H.precipitation_probability[j] : null,
        szel_kmh: H.wind_speed_10m ? H.wind_speed_10m[j] : null, szellokes_kmh: H.wind_gusts_10m ? H.wind_gusts_10m[j] : null,
        uv: H.uv_index ? H.uv_index[j] : null, nappal: H.is_day ? H.is_day[j] : 1
      });
    }
    return out;
  }
  function buildHours(om) {
    var times = om.hourly.time;
    var start = hourStart(om);
    var out = [];
    for (var j = start; j < Math.min(start + HOURS, times.length); j++) {
      out.push({
        ido: times[j], szel_kmh: om.hourly.wind_speed_10m[j], szellokes_kmh: om.hourly.wind_gusts_10m[j],
        szel_irany_fok: om.hourly.wind_direction_10m[j], szel_irany: compassDir(om.hourly.wind_direction_10m[j]),
        szel_beaufort: beaufort(om.hourly.wind_speed_10m[j]), szellokes_beaufort: beaufort(om.hourly.wind_gusts_10m[j]),
        csapadek_mm: om.hourly.precipitation ? om.hourly.precipitation[j] : null,
        esely_pct: om.hourly.precipitation_probability ? om.hourly.precipitation_probability[j] : null,
        kod: om.hourly.weather_code ? om.hourly.weather_code[j] : null
      });
    }
    return out;
  }
  function fireDanger(now, todayMax, dryDays) {
    if (todayMax == null) return null;
    var tScore = clamp01((todayMax - 15) / (36 - 15));
    var wScore = clamp01((now.szellokes_kmh || 0) / 60);
    var hScore = clamp01((100 - (now.paratartalom_pct == null ? 50 : now.paratartalom_pct)) / 70);
    var dScore = clamp01(dryDays / 14);
    var avg = tScore * 0.3 + wScore * 0.25 + hScore * 0.25 + dScore * 0.2;
    var fokozat = Math.max(1, Math.min(5, 1 + Math.round(avg * 4)));
    // Hideg vagy nedves időben a növényzet nem gyullad könnyen: ilyenkor a szél önmagában nem emeli az indexet.
    var humid = now.paratartalom_pct != null && now.paratartalom_pct >= 70;
    var hideg = todayMax < 10, nedves = dryDays === 0 && humid;
    if (hideg || nedves) fokozat = 1;
    return { fokozat: fokozat, cimke: FIRE_LABEL[fokozat], biztos: true, ok: hideg ? "hideg" : nedves ? "nedves" : null,
      reszek: { homerseklet: tScore, szel: wScore, szarazsag: hScore, szaraz_napok: dScore } };
  }
  function assemble(place, om) {
    var idx = todayIndex(om);
    var now = buildNow(om);
    var days = buildDays(om, idx);
    var dry = drySpell(om, idx);
    return {
      hely: place, most: now, napok: days, orak: buildHours(om), idovonal: buildTimeline(om),
      tuzveszely: fireDanger(now, days.length ? days[0].max_c : null, dry),
      csapadekmentes_napok: dry, mult: buildPast(om, idx),
      ma: String((om.current && om.current.time) || "").slice(0, 10) || null
    };
  }
  // „holnap 11:00–14:00” formájú szakaszok egy feltételre
  function runsText(hours, test) {
    var out = [], i = 0;
    while (i < hours.length) {
      if (test(hours[i])) {
        var j = i;
        while (j + 1 < hours.length && test(hours[j + 1])) j++;
        var dn = dayName(hours[i].ido.slice(0, 10)), endH = (+hours[j].ido.slice(11, 13) + 1) % 24;
        out.push(dn + " " + hhmm(hours[i].ido) + "–" + String(endH).padStart(2, "0") + ":00");
        i = j + 1;
      } else i++;
    }
    return out;
  }
  function timelineSummary(hours, th) {
    var parts = [];
    TL_ROWS.forEach(function (row) {
      var lv = function (h) { return timelineCells(h, th)[row[0]][0]; };
      var crit = runsText(hours, function (h) { return lv(h) === 3; });
      var warn = runsText(hours, function (h) { return lv(h) === 2; });
      var bits = [];
      if (crit.length) bits.push("riasztás " + crit.join(", "));
      if (warn.length) bits.push("figyelmeztetés " + warn.join(", "));
      if (bits.length) parts.push(row[1] + ": " + bits.join("; ") + ".");
    });
    return parts.length ? parts.join(" ") : "A megjelenített órákban egyik sor sem lépi át a " + th.nev + " profil küszöbeit.";
  }
  // UV-ablak: mikor 3 feletti az UV (a WHO szerint ettől kell napvédelem) ma, vagy ha ma már nem, holnap
  function uvWindow(hours, th) {
    if (!hours.length) return null;
    var d0 = hours[0].ido.slice(0, 10), d1 = null;
    for (var k = 0; k < hours.length; k++) { if (hours[k].ido.slice(0, 10) !== d0) { d1 = hours[k].ido.slice(0, 10); break; } }
    function win(date) {
      var hs = hours.filter(function (h) { return h.ido.slice(0, 10) === date && h.uv != null && h.uv >= 3; });
      if (!hs.length) return null;
      var peak = hs.reduce(function (a, b) { return b.uv > a.uv ? b : a; });
      return { datum: date, tol: hs[0].ido, ig: hs[hs.length - 1].ido, csucs: peak.uv, csucs_ido: peak.ido, eros: peak.uv >= th.uvWarn, most: hs[0].ido === hours[0].ido };
    }
    var w = win(d0);
    if (w) { w.nap = "ma"; return w; }
    w = d1 && win(d1);
    if (w) { w.nap = "holnap"; return w; }
    return { nincs: true };
  }
  function uvText(w) {
    if (!w) return "";
    if (w.nincs) return "Az UV sem ma, sem holnap nem éri el a 3-at, napvédelem nem kell.";
    var hEnd = (+w.ig.slice(11, 13) + 1) + " óráig";
    var span = w.most ? (w.nap === "ma" ? "Ma " : "Holnap ") + hEnd : (w.nap === "ma" ? "Ma " : "Holnap ") + (+w.tol.slice(11, 13)) + " és " + (+w.ig.slice(11, 13) + 1) + " óra között";
    return span + " 3 feletti az UV (csúcs " + num(w.csucs, 1) + ", " + hhmm(w.csucs_ido) + "): " +
      (w.eros ? "erős, napvédelem és árnyék kell." : "napvédelem javasolt.");
  }
  function rainNote(hours) {
    if (!hours.length) return "";
    var tot = 0, first = -1;
    hours.forEach(function (h, i) { var m = h.csapadek_mm || 0; tot += m; if (first < 0 && m >= 0.2) first = i; });
    if (first < 0) return "a következő " + hours.length + " órában nem várható csapadék";
    var dn = dayName(hours[first].ido.slice(0, 10));
    return (first === 0 ? "most is esik" : "eső legközelebb " + (dn === "ma" ? "" : dn + " ") + hhmm(hours[first].ido) + "-kor") +
      " · " + num(tot, 1) + " mm " + hours.length + " óra alatt";
  }
  // today: a hely saját mai dátuma ("ÉÉÉÉ-HH-NN"), ha ismert; különben a futtató gép mai napja
  function dayName(datum, today) {
    var dt = new Date(datum + "T12:00:00");
    today = today ? new Date(today + "T12:00:00") : new Date();
    if (dt.toDateString() === today.toDateString()) return "ma";
    var tomorrow = new Date(today.getTime() + 864e5);
    if (dt.toDateString() === tomorrow.toDateString()) return "holnap";
    return HU_DAY[dt.getDay()] + " " + (dt.getMonth() + 1) + "." + dt.getDate() + ".";
  }
  // tiszta függvény: a küszöbök alapján a riasztások listája, súlyosság szerint rendezve (üres, ha nincs)
  // Országos hőségriasztás (NNGYK): a napi középhőmérséklet alapján. 1. fokozat: legalább 1 nap ≥ 25 °C;
  // 2. fokozat: legalább 3 egymást követő nap ≥ 25 °C; 3. fokozat (hőségriadó): legalább 3 egymást követő nap ≥ 27 °C.
  // Közelítés: itt az Open-Meteo 24 órás napi közepe szerepel, a hivatalos érték négy mérés átlaga.
  function nnkHeat(days) {
    function run(limit) {
      var best = null, i = 0;
      while (i < days.length) {
        if (days[i].kozep_c != null && days[i].kozep_c >= limit) {
          var j = i;
          while (j + 1 < days.length && days[j + 1].kozep_c != null && days[j + 1].kozep_c >= limit) j++;
          if (!best || j - i + 1 > best.len) best = { start: i, len: j - i + 1 };
          i = j + 1;
        } else i++;
      }
      return best;
    }
    var r27 = run(27), r25 = run(25);
    if (r27 && r27.len >= 3) return { fokozat: 3, nap: days[r27.start], hossz: r27.len };
    if (r25 && r25.len >= 3) return { fokozat: 2, nap: days[r25.start], hossz: r25.len };
    if (r25) return { fokozat: 1, nap: days[r25.start], hossz: r25.len };
    return null;
  }
  function timelineCells(h, th) {
    var mm = h.csapadek_mm || 0, gbf = beaufort(h.szellokes_kmh), tc = h.homerseklet_c, uv = h.uv, r = {};
    r.eso = mm >= th.rainHourCrit ? [3, 1] : mm >= th.rainHourWarn ? [2, 1] : mm >= 0.1 ? [1, clamp01(mm / th.rainHourWarn)] : [0, 0];
    r.zivatar = h.kod >= 96 ? [3, 1] : h.kod >= 95 ? [2, 1] : [0, 0];
    r.szel = gbf == null ? [0, 0] : gbf >= th.gustNowCrit ? [3, 1] : gbf >= th.gustNowWarn ? [2, 1] :
      gbf >= 4 ? [1, clamp01((gbf - 3) / (th.gustNowWarn - 3))] : [0, 0];
    r.hom = tc == null ? [0, 0] : tc >= th.heatCrit ? [3, 1] : tc >= th.heatWarn ? [2, 1] :
      tc >= 22 ? [1, clamp01((tc - 20) / (th.heatWarn - 20))] : tc <= 0 ? [-1, clamp01(0.3 - tc / 10)] : [0, 0];
    r.uv = uv == null ? [0, 0] : uv >= th.uvCrit ? [3, 1] : uv >= th.uvWarn ? [2, 1] : uv >= 3 ? [1, clamp01((uv - 2) / (th.uvWarn - 2))] : [0, 0];
    return r;
  }
  // az első óra, ahol bármelyik sor figyelmeztet vagy riaszt: { i, sor, szint } vagy null
  function firstTimelineAlert(hours, th) {
    for (var i = 0; i < hours.length; i++) {
      var c = timelineCells(hours[i], th), best = null;
      TL_ROWS.forEach(function (row) { var v = c[row[0]]; if (v[0] >= 2 && (!best || v[0] > best.szint)) best = { i: i, sor: row[2], szint: v[0] }; });
      if (best) return best;
    }
    return null;
  }
  // Egy riasztás: [súlyosság, fajta, mi, mikor (szöveg), az esemény napja ÉÉÉÉ-HH-NN].
  // tiszta függvény: a küszöbök (th) alapján a riasztások listája, súlyosság szerint rendezve (üres, ha nincs)
  function computeAlerts(d, th) {
    th = th || PROFILES.altalanos;
    var out = [], now = d.most || {}, days = d.napok || [];
    // óránkénti adat: az idővonal (72 óra), tartaléknak a 12 órás sor; ezen túl a napi összesítők dolgoznak
    var hours = (d.idovonal && d.idovonal.length) ? d.idovonal : (d.orak || []);
    var hoursDays = hours.length ? Math.ceil(hours.length / 24) : 0;
    function whenHour(ido) {
      var dn = dayName(String(ido).slice(0, 10), d.ma);
      return (dn === "ma" ? "" : dn + " ") + hhmm(ido) + " körül";
    }
    var thunder = null, heavy = null, gustWarn = null, gustPeak = null;
    hours.forEach(function (h) {
      if (h.kod >= 95 && (!thunder || h.kod > thunder.kod)) thunder = h;
      if ((h.csapadek_mm || 0) >= th.rainHourWarn && (!heavy || h.csapadek_mm > heavy.csapadek_mm)) heavy = h;
      var gb = beaufort(h.szellokes_kmh);
      if (gb != null && gb >= th.gustNowWarn) { if (!gustWarn) gustWarn = h; if (!gustPeak || h.szellokes_kmh > gustPeak.szellokes_kmh) gustPeak = h; }
    });
    if (thunder) out.push([thunder.kod >= 96 ? "crit" : "warn", "Zivatar", wxText(thunder.kod), whenHour(thunder.ido), String(thunder.ido).slice(0, 10)]);
    if (heavy) out.push([heavy.csapadek_mm >= th.rainHourCrit ? "crit" : "warn", "Heves eső", "óránként " + num(heavy.csapadek_mm, 1) + " mm", whenHour(heavy.ido), String(heavy.ido).slice(0, 10)]);
    if (now.szellokes_beaufort >= th.gustNowWarn) {
      out.push([now.szellokes_beaufort >= th.gustNowCrit ? "crit" : "warn", "Széllökés",
        num(now.szellokes_kmh) + " km/h — " + now.szellokes_beaufort + " Beaufort, " + (now.szel_irany || "") + " irányból", "most", d.ma]);
    } else if (gustWarn) {
      var pbf = beaufort(gustPeak.szellokes_kmh);
      out.push([pbf >= th.gustNowCrit ? "crit" : "warn", "Széllökés",
        "legfeljebb " + num(gustPeak.szellokes_kmh) + " km/h — " + pbf + " Beaufort", whenHour(gustWarn.ido), String(gustWarn.ido).slice(0, 10)]);
    }
    var fire = d.tuzveszely;
    if (fire && fire.fokozat >= 3) {
      out.push([fire.fokozat >= 4 ? "crit" : "warn", "Tűzveszély",
        fire.cimke + " fokozat (" + fire.fokozat + "/5), " + (d.csapadekmentes_napok || 0) + " csapadékmentes nap", "most", d.ma]);
    }
    var air = d.levego;
    if (air && air.aqi != null && air.aqi >= 60) {
      out.push([air.aqi >= 80 ? "crit" : "warn", "Levegőminőség", aqiLevel(air.aqi).txt + " (EAQI " + Math.round(air.aqi) + ")", "most", d.ma]);
    }
    var nnk = nnkHeat(days.slice(0, 5));
    if (nnk) {
      out.push([nnk.fokozat >= 2 ? "crit" : "warn", "Hőségriasztás",
        nnk.fokozat + ". fokozat (" + NNK_TXT[nnk.fokozat] + "): napi közép " + num(nnk.nap.kozep_c, 1) + " °C" +
        (nnk.hossz > 1 ? ", " + nnk.hossz + " napon át" : ""), dayName(nnk.nap.datum, d.ma), nnk.nap.datum]);
    }
    days.slice(0, 5).forEach(function (day, di) {
      if (di >= Math.max(1, hoursDays) && day.kod >= 95) out.push([day.kod >= 96 ? "crit" : "warn", "Zivatar", wxText(day.kod), dayName(day.datum, d.ma), day.datum]);
      if (day.csapadek_mm >= th.rainDayWarn) out.push([day.csapadek_mm >= th.rainDayCrit ? "crit" : "warn", "Csapadék", num(day.csapadek_mm, 1) + " mm várható", dayName(day.datum, d.ma), day.datum]);
      if (di >= hoursDays && day.szellokes_max_kmh >= th.gustDayWarn) out.push([day.szellokes_max_kmh >= th.gustDayCrit ? "crit" : "warn", "Viharos szél", "lökésmaximum " + num(day.szellokes_max_kmh) + " km/h", dayName(day.datum, d.ma), day.datum]);
      // ha az országos hőségriasztás már jelzi a hőséget, a napi maximum csak a súlyos esetben ad külön sort
      if (day.max_c >= th.heatWarn && (day.max_c >= th.heatCrit || !nnk)) out.push([day.max_c >= th.heatCrit ? "crit" : "warn", "Hőség", "napi maximum " + num(day.max_c, 1) + " °C", dayName(day.datum, d.ma), day.datum]);
      if (day.max_c <= 0) out.push([day.max_c <= -5 ? "crit" : "warn", "Fagy", "a maximum is " + num(day.max_c, 1) + " °C", dayName(day.datum, d.ma), day.datum]);
      var mon = +String(day.datum).slice(5, 7);
      if (th.frostMin != null && mon >= 4 && mon <= 10 && day.min_c != null && day.min_c <= th.frostMin) {
        out.push([day.min_c <= th.frostMin - 3 ? "crit" : "warn", "Fagyveszély", "a minimum " + num(day.min_c, 1) + " °C", dayName(day.datum, d.ma), day.datum]);
      }
      if (day.uv_max >= th.uvWarn) out.push([day.uv_max >= th.uvCrit ? "crit" : "warn", "UV-terhelés", "index " + num(day.uv_max, 1), dayName(day.datum, d.ma), day.datum]);
    });
    out.sort(function (a, b) { return (a[0] === "crit" ? 0 : 1) - (b[0] === "crit" ? 0 : 1); });
    return out;
  }
  var HU_DAY = ["vas", "hét", "ked", "sze", "csü", "pén", "szo"];
  var BF = ["szélcsend","alig érezhető","gyenge szellő","gyenge szél","mérsékelt szél","élénk szél","erős szél","viharos szél","viharos erejű szél","vihar","erős vihar","hevesvihar","orkán"];
  var COMPASS = ["É","ÉK","K","DK","D","DNy","Ny","ÉNy"];
  var FIRE_LABEL = ["", "alacsony", "mérsékelt", "közepes", "magas", "rendkívüli"];
  var PROFILES = {
    altalanos: { nev: "Általános", gustNowWarn: 6, gustNowCrit: 8, gustDayWarn: 62, gustDayCrit: 75, rainDayWarn: 8, rainDayCrit: 15,
      rainHourWarn: 4, rainHourCrit: 10, heatWarn: 30, heatCrit: 34, uvWarn: 6, uvCrit: 8, frostMin: null },
    kert: { nev: "Kert", gustNowWarn: 6, gustNowCrit: 8, gustDayWarn: 62, gustDayCrit: 75, rainDayWarn: 15, rainDayCrit: 30,
      rainHourWarn: 6, rainHourCrit: 15, heatWarn: 32, heatCrit: 36, uvWarn: 8, uvCrit: 11, frostMin: 0 },
    kerekpar: { nev: "Kerékpár", gustNowWarn: 5, gustNowCrit: 7, gustDayWarn: 50, gustDayCrit: 62, rainDayWarn: 3, rainDayCrit: 10,
      rainHourWarn: 1, rainHourCrit: 4, heatWarn: 28, heatCrit: 33, uvWarn: 6, uvCrit: 8, frostMin: null }
  };
  var WX_TXT = { 0: "derült", 1: "túlnyomóan derült", 2: "részben felhős", 3: "borult", 45: "köd", 48: "zúzmarás köd",
    51: "gyenge szitálás", 53: "szitálás", 55: "erős szitálás", 56: "ónos szitálás", 57: "erős ónos szitálás",
    61: "gyenge eső", 63: "eső", 65: "erős eső", 66: "ónos eső", 67: "erős ónos eső",
    71: "gyenge havazás", 73: "havazás", 75: "erős havazás", 77: "hódara",
    80: "gyenge zápor", 81: "zápor", 82: "heves zápor", 85: "hózápor", 86: "heves hózápor",
    95: "zivatar", 96: "zivatar jégesővel", 99: "heves zivatar jégesővel" };
  var POLLEN = [["ragweed_pollen", "parlagfű"], ["grass_pollen", "fű"], ["mugwort_pollen", "üröm"], ["birch_pollen", "nyír"], ["alder_pollen", "éger"], ["olive_pollen", "olajfa"]];
  var NNK_TXT = { 1: "figyelmeztető jelzés", 2: "riasztás", 3: "hőségriadó" };
  // Idővonal-cellák: soronként [szint, intenzitás]. Szint: 0 nincs, 1 jelen van (halvány), 2 figyelmeztetés,
  // 3 riasztás, −1 hideg (halvány). Az intenzitás (0–1) csak a halvány szint árnyalatát adja.
  var TL_ROWS = [["eso", "Eső", "eső"], ["zivatar", "Zivatar", "zivatar"], ["szel", "Szél", "széllökés"], ["hom", "Hőmérs.", "hőség"], ["uv", "UV", "UV"]];

  // ---------- ensemble: a DWD ICON-EPS 40 futása (Open-Meteo ensemble API) ----------
  var ENSEMBLE_QUERY = { hourly: "temperature_2m,wind_gusts_10m", models: "icon_seamless", forecast_days: 3,
    timezone: "auto", wind_speed_unit: "kmh" };
  function pct(sorted, q) { return sorted.length ? sorted[Math.round(q * (sorted.length - 1))] : null; }
  // ido -> { t_lo, t_hi, g_lo, g_hi, g_tagok: a lökésértékek rendezve } ; 10. és 90. percentilis
  function buildEnsemble(ens) {
    var h = ens && ens.hourly, out = {};
    if (!h || !h.time) return null;
    var tk = Object.keys(h).filter(function (k) { return k.indexOf("temperature_2m") === 0; });
    var gk = Object.keys(h).filter(function (k) { return k.indexOf("wind_gusts_10m") === 0; });
    if (tk.length < 5) return null;
    h.time.forEach(function (ido, i) {
      var t = tk.map(function (k) { return h[k][i]; }).filter(function (v) { return v != null; }).sort(function (a, b) { return a - b; });
      var g = gk.map(function (k) { return h[k][i]; }).filter(function (v) { return v != null; }).sort(function (a, b) { return a - b; });
      if (t.length < 5) return;
      var ok = g.length >= 5;
      out[ido] = { t_lo: pct(t, 0.1), t_med: pct(t, 0.5), t_hi: pct(t, 0.9),
        g_lo: ok ? pct(g, 0.1) : null, g_med: ok ? pct(g, 0.5) : null, g_hi: ok ? pct(g, 0.9) : null, g_tagok: g };
    });
    return out;
  }
  // A sávot az oldalon látható előrejelzés köré igazítja: a futások szórását (10–90%) a medián helyett a fő
  // előrejelzéshez méri, így a vonal mindig a sávban marad, és a sáv szélessége a bizonytalanság mértéke.
  function alignEnsemble(h, e) {
    if (!e) return null;
    var dt = h.homerseklet_c != null ? h.homerseklet_c - e.t_med : 0;
    var dg = h.szellokes_kmh != null && e.g_med != null ? h.szellokes_kmh - e.g_med : 0;
    return { t_lo: e.t_lo + dt, t_hi: e.t_hi + dt,
      g_lo: e.g_lo == null ? null : Math.max(0, e.g_lo + dg), g_hi: e.g_hi == null ? null : Math.max(0, e.g_hi + dg),
      g_tagok: e.g_tagok.map(function (v) { return Math.max(0, v + dg); }) };
  }
  // Egy mondat arról, mennyire biztos a következő órák előrejelzése; gustWarn: a profil lökésküszöbe km/h-ban.
  function ensembleSummary(hours, ens, gustWarn, today) {
    if (!ens) return "";
    var worstT = null, worstG = null, gustRisk = null;
    hours.forEach(function (hh) {
      var e = hh.ens || alignEnsemble(hh, ens[hh.ido]);
      if (!e) return;
      if (!worstT || e.t_hi - e.t_lo > worstT.e.t_hi - worstT.e.t_lo) worstT = { h: hh, e: e };
      if (e.g_hi != null && (!worstG || e.g_hi - e.g_lo > worstG.e.g_hi - worstG.e.g_lo)) worstG = { h: hh, e: e };
      if (gustWarn && e.g_tagok.length && (hh.szellokes_kmh || 0) < gustWarn) {
        var share = e.g_tagok.filter(function (v) { return v >= gustWarn; }).length / e.g_tagok.length;
        if (share >= 0.2 && (!gustRisk || share > gustRisk.share)) gustRisk = { h: hh, share: share };
      }
    });
    if (!worstT) return "";
    var when = function (hh) { return dayName(hh.ido.slice(0, 10), today) + " " + hh.ido.slice(11, 16) + " körül"; };
    var tSpread = worstT.e.t_hi - worstT.e.t_lo, gSpread = worstG ? worstG.e.g_hi - worstG.e.g_lo : 0, parts = [];
    if (tSpread < 3 && gSpread < 20) parts.push("Az előrejelzés megbízható: a modellfutások legfeljebb " + num(tSpread, 0) + " °C-kal térnek el egymástól");
    else {
      if (tSpread >= 3) parts.push("A hőmérséklet " + when(worstT.h) + " a legbizonytalanabb: " + num(worstT.e.t_lo, 0) + " és " + num(worstT.e.t_hi, 0) + " °C között lehet");
      if (gSpread >= 20) parts.push("a lökés " + when(worstG.h) + " " + num(worstG.e.g_lo) + " és " + num(worstG.e.g_hi) + " km/h között");
    }
    if (gustRisk) parts.push("a futások " + Math.round(gustRisk.share * 100) + "%-a " +
      (gSpread >= 20 && gustRisk.h === worstG.h ? "ekkor" : when(gustRisk.h)) + " a figyelmeztetési küszöb feletti lökést mutat");
    var txt = parts.join("; ");
    return txt.charAt(0).toUpperCase() + txt.slice(1) + ".";
  }

  // ---------- eltérés a szokásostól: ERA5, 1991–2020 (Open-Meteo archív API) ----------
  // Takarékosan: évente csak egy 13 napos ablak (ma−3 … ma+9), mert az Open-Meteo a hosszú időszakot sok hívásnak számolja.
  var NORMAL_DAILY = "temperature_2m_mean,precipitation_sum", NORMAL_YEARS = [1991, 2020];
  // a nap sorszáma egy szökőévben (2000): 0..365, a február 29. is külön nap
  function doy(datum) {
    var m = +datum.slice(5, 7), d = +datum.slice(8, 10);
    return Math.round((Date.UTC(2000, m - 1, d) - Date.UTC(2000, 0, 1)) / 86400000);
  }
  // az évenkénti lekérések időszakai a "today" (ÉÉÉÉ-HH-NN) körüli ablakhoz
  function normalRanges(today) {
    var m = +today.slice(5, 7), d = +today.slice(8, 10), out = [];
    var iso = function (t) { return new Date(t).toISOString().slice(0, 10); };
    for (var y = NORMAL_YEARS[0]; y <= NORMAL_YEARS[1]; y++) {
      var c = Date.UTC(y, m - 1, Math.min(d, m === 2 && d === 29 ? 28 : d));
      out.push({ start_date: iso(c - 3 * 86400000), end_date: iso(c + 9 * 86400000) });
    }
    return out;
  }
  // napi átlag a lekért évekből (hőmérséklet °C, csapadék mm/nap), ±3 napos simítással; ahol nincs adat: null
  function buildNormals(list) {
    list = Array.isArray(list) ? list : [list];
    var tS = [], tN = [], pS = [], pN = [], i;
    for (i = 0; i < 366; i++) { tS[i] = 0; tN[i] = 0; pS[i] = 0; pN[i] = 0; }
    var years = 0;
    list.forEach(function (arc) {
      var d = arc && arc.daily;
      if (!d || !d.time) return;
      years++;
      d.time.forEach(function (day, k) {
        var j = doy(day), t = d.temperature_2m_mean[k], p = d.precipitation_sum[k];
        if (t != null) { tS[j] += t; tN[j]++; }
        if (p != null) { pS[j] += p; pN[j]++; }
      });
    });
    if (years < NORMAL_YEARS[1] - NORMAL_YEARS[0] + 1) return null;  // hiányos évekkel torzítana: inkább semmi
    var t = [], p = [];
    for (i = 0; i < 366; i++) {
      var a = 0, an = 0, b = 0, bn = 0;
      if (tN[i]) for (var w = -3; w <= 3; w++) { var j = (i + w + 366) % 366; a += tS[j]; an += tN[j]; b += pS[j]; bn += pN[j]; }
      t.push(an ? Math.round(a / an * 10) / 10 : null);
      p.push(bn ? Math.round(b / bn * 100) / 100 : null);
    }
    return { t: t, p: p };
  }
  // a következő napok (az előrejelzés napi sorai) összevetése a szokásossal
  function anomaly(days, normals) {
    if (!normals || !days || !days.length) return null;
    var dt = 0, n = 0, pf = 0, pn = 0, pk = 0;
    days.forEach(function (day) {
      var j = doy(day.datum), nt = normals.t[j], np = normals.p[j];
      if (day.kozep_c != null && nt != null) { dt += day.kozep_c - nt; n++; }
      if (day.csapadek_mm != null && np != null) { pf += day.csapadek_mm; pn += np; pk++; }
    });
    if (!n) return null;
    return { napok: days.length, homerseklet_elteres: dt / n, csapadek_mm: pk ? pf : null, csapadek_szokasos_mm: pk ? pn : null };
  }
  function anomalyText(a) {
    if (!a) return "";
    var d = Math.round(a.homerseklet_elteres * 10) / 10, abs = Math.abs(d), parts = [];
    parts.push(abs < 1 ? "A következő " + a.napok + " nap hőmérséklete nagyjából a szokásos"
      : "A következő " + a.napok + " nap átlagosan " + num(abs, 1) + " °C-kal " + (d > 0 ? "melegebb" : "hidegebb") + " a szokásosnál");
    if (a.csapadek_mm != null) {
      var f = a.csapadek_mm, sz = a.csapadek_szokasos_mm, mm = function (v) { return num(v, v < 10 ? 1 : 0) + " mm"; };
      parts.push(f < 0.5 ? "csapadék nem várható (szokásos: " + mm(sz) + ")" : "csapadékból " + mm(f) + " várható a szokásos " + mm(sz) + " helyett");
    }
    return parts.join("; ") + " (az 1991–2020-as átlaghoz képest).";
  }

  // ---------- saját profil: a szerkeszthető küszöbök ----------
  // kulcs, felirat, egység, alsó és felső korlát, lépés
  var CUSTOM_FIELDS = [
    ["gustNowWarn", "Széllökés: figyelmeztet", "Bf", 1, 11, 1], ["gustNowCrit", "Széllökés: riaszt", "Bf", 2, 12, 1],
    ["gustDayWarn", "Napi lökésmaximum: figyelmeztet", "km/h", 20, 200, 1], ["gustDayCrit", "Napi lökésmaximum: riaszt", "km/h", 25, 250, 1],
    ["rainHourWarn", "Óránkénti eső: figyelmeztet", "mm", 0.5, 100, 0.5], ["rainHourCrit", "Óránkénti eső: riaszt", "mm", 1, 150, 0.5],
    ["rainDayWarn", "Napi eső: figyelmeztet", "mm", 1, 300, 1], ["rainDayCrit", "Napi eső: riaszt", "mm", 2, 400, 1],
    ["heatWarn", "Napi maximum: figyelmeztet", "°C", 15, 45, 1], ["heatCrit", "Napi maximum: riaszt", "°C", 16, 50, 1]
  ];
  // Az Általános profilból indul; érvénytelen vagy ellentmondó (riaszt ≤ figyelmeztet) értéknél az alapérték marad.
  function customProfile(values) {
    var base = PROFILES.altalanos, out = {};
    Object.keys(base).forEach(function (k) { out[k] = base[k]; });
    out.nev = "Saját";
    var v = values && typeof values === "object" ? values : {};
    CUSTOM_FIELDS.forEach(function (f) {
      var x = Number(v[f[0]]);
      if (v[f[0]] != null && v[f[0]] !== "" && isFinite(x) && x >= f[3] && x <= f[4]) out[f[0]] = Math.round(x / f[5]) * f[5];
    });
    [["gustNowWarn", "gustNowCrit"], ["gustDayWarn", "gustDayCrit"], ["rainHourWarn", "rainHourCrit"], ["rainDayWarn", "rainDayCrit"], ["heatWarn", "heatCrit"]].forEach(function (pr) {
      if (out[pr[1]] <= out[pr[0]]) { out[pr[0]] = base[pr[0]]; out[pr[1]] = base[pr[1]]; }
    });
    return out;
  }
  function customValues(profile) {
    var o = {};
    CUSTOM_FIELDS.forEach(function (f) { o[f[0]] = profile[f[0]]; });
    return o;
  }

  root.UgyeletLogika = {
    CUSTOM_FIELDS: CUSTOM_FIELDS,
    customProfile: customProfile,
    customValues: customValues,
    NORMAL_DAILY: NORMAL_DAILY,
    normalRanges: normalRanges,
    doy: doy,
    buildNormals: buildNormals,
    anomaly: anomaly,
    anomalyText: anomalyText,
    ENSEMBLE_QUERY: ENSEMBLE_QUERY,
    buildEnsemble: buildEnsemble,
    alignEnsemble: alignEnsemble,
    ensembleSummary: ensembleSummary,
    FORECAST_QUERY: FORECAST_QUERY,
    PAST_DAYS: PAST_DAYS,
    FORECAST_DAYS: FORECAST_DAYS,
    HOURS: HOURS,
    TL_HOURS: TL_HOURS,
    HU_DAY: HU_DAY,
    BF: BF,
    COMPASS: COMPASS,
    FIRE_LABEL: FIRE_LABEL,
    PROFILES: PROFILES,
    WX_TXT: WX_TXT,
    POLLEN: POLLEN,
    NNK_TXT: NNK_TXT,
    TL_ROWS: TL_ROWS,
    num: num,
    clamp01: clamp01,
    beaufort: beaufort,
    wxText: wxText,
    hhmm: hhmm,
    compassDir: compassDir,
    aqiLevel: aqiLevel,
    pollenLevel: pollenLevel,
    buildAir: buildAir,
    buildNow: buildNow,
    todayIndex: todayIndex,
    buildDays: buildDays,
    buildPast: buildPast,
    drySpell: drySpell,
    hourStart: hourStart,
    buildTimeline: buildTimeline,
    buildHours: buildHours,
    fireDanger: fireDanger,
    assemble: assemble,
    runsText: runsText,
    timelineSummary: timelineSummary,
    uvWindow: uvWindow,
    uvText: uvText,
    rainNote: rainNote,
    dayName: dayName,
    nnkHeat: nnkHeat,
    timelineCells: timelineCells,
    firstTimelineAlert: firstTimelineAlert,
    computeAlerts: computeAlerts
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
