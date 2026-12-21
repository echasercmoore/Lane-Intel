/* Lane Intel — shared engine (no modules so it runs in content scripts, the service worker and extension pages).
   Exposes globalThis.LaneIntel = { parseCSV, normalizeRows, Geo, matchLane, summarize, laneKey, parsePlace, fmt } */
(function () {
  'use strict';

  // ---------- CSV ----------
  function parseCSV(text) {
    const rows = [];
    let row = [], field = '', inQ = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (inQ) {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; }
          else inQ = false;
        } else field += c;
      } else if (c === '"') inQ = true;
      else if (c === ',') { row.push(field); field = ''; }
      else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
      else if (c === '\r') { /* skip */ }
      else field += c;
    }
    if (field.length || row.length) { row.push(field); rows.push(row); }
    return rows;
  }

  // ---------- header mapping ----------
  // canonical field -> list of acceptable header names (lower-cased, punctuation-insensitive)
  const HEADER_ALIASES = {
    id: ['shipment id', 'shipment #', 'shipment', 'load id', 'load #', 'load'],
    status: ['status'],
    customer: ['customer clean', 'customer'],
    customerRaw: ['customer'],
    oCity: ['origin city', 'pickup city', 'orig city', 'origin', 'o city'],
    oState: ['origin state', 'pickup state', 'orig state', 'o st', 'o state', 'origin st'],
    oZip: ['origin zip', 'pickup zip', 'orig zip', 'origin postal', 'o zip'],
    dCity: ['destination city', 'delivery city', 'dest city', 'dest', 'destination', 'd city'],
    dState: ['destination state', 'delivery state', 'dest state', 'd st', 'd state', 'dest st'],
    dZip: ['destination zip', 'delivery zip', 'dest zip', 'destination postal', 'd zip'],
    carrier: ['carrier', 'carrier name'],
    date: ['pickup actual arrival', 'pickup actual departed', 'pickup date', 'ship date', 'start date', 'week start'],
    delivered: ['delivery actual arrival', 'delivery date', 'del date'],
    miles: ['miles', 'distance'],
    custRev: ['total customer revenue', 'customer revenue', 'customer total', 'total rev'],
    custLH: ['customer linehaul', 'customer lh', 'customer line haul'],
    custFuel: ['customer fuel', 'customer fsc'],
    custAcc: ['customer accessorial', 'customer acc', 'customer accessorials'],
    carrierLH: ['carrier linehaul', 'carrier lh'],
    carrierFuel: ['carrier fuel'],
    carrierAcc: ['carrier accessorial', 'carrier acc'],
    pay: ['carrier pay', 'total carrier pay', 'carrier total', 'carrier cost', 'buy rate'],
    margin: ['margin revenue', 'margin'],
    broker: ['broker', 'carrier account owner', 'rep'],
    group: ['group name', 'group', 'office'],
    tags: ['tags list', 'tags'],
    dat: ['dat'],
    gs: ['gs', 'greenscreens', 'triumph'],
    bench: ['benchmark', 'benchmark rate'],   // Raw Data "Benchmark" (= DAT/GS average) and TFL Data "Benchmark Rate" are the same thing
    equipment: ['equipment', 'equipment type', 'eqp', 'mode'],
    phone: ['carrier phone', 'phone', 'carrier contact', 'contact', 'carrier phone number'],
    mc: ['carrier mc', 'mc', 'mc number', 'mc #', 'mc#']
  };
  const normHeader = h => String(h || '').toLowerCase().replace(/[^a-z0-9#]+/g, ' ').trim();

  function mapHeaders(headers) {
    const nh = headers.map(normHeader);
    const map = {};
    for (const [field, names] of Object.entries(HEADER_ALIASES)) {
      for (const n of names) {
        const i = nh.indexOf(n);
        if (i >= 0) { map[field] = i; break; }
      }
    }
    return map;
  }

  // ---------- value parsing ----------
  const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
  function parseDate(v) {
    if (v == null || v === '') return '';
    if (v instanceof Date) return isoDate(v);
    const s = String(v).trim();
    let m;
    if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})/))) return `${m[1]}-${m[2]}-${m[3]}`;            // ISO
    if ((m = s.match(/^(\d{1,2})[-\/ ]([A-Za-z]{3})[a-z]*[-\/ ](\d{2,4})$/))) {                   // 5-Jan-26
      const mo = MONTHS[m[2].toLowerCase()]; if (mo == null) return '';
      let y = +m[3]; if (y < 100) y += 2000;
      return isoDate(new Date(y, mo, +m[1]));
    }
    if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/))) {                                       // 10/21/2026
      let y = +m[3]; if (y < 100) y += 2000;
      return isoDate(new Date(y, +m[1] - 1, +m[2]));
    }
    if ((m = s.match(/^([A-Za-z]{3})[a-z]* (\d{1,2}),? (\d{4})/))) {                               // Jan 5, 2026
      const mo = MONTHS[m[1].toLowerCase()]; if (mo == null) return '';
      return isoDate(new Date(+m[3], mo, +m[2]));
    }
    const d = new Date(s);
    return isNaN(d) ? '' : isoDate(d);
  }
  function isoDate(d) {
    if (!(d instanceof Date) || isNaN(d) || d.getFullYear() < 2000) return '';
    const p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }
  function num(v) {
    if (v == null || v === '') return null;
    if (typeof v === 'number') return isFinite(v) ? v : null;
    const s = String(v).replace(/[$,\s]/g, '');
    if (s === '' || /^fm/i.test(s)) return null;
    const n = parseFloat(s);
    return isFinite(n) ? n : null;
  }
  function zip5(v) {
    if (v == null || v === '') return '';
    let s = String(v).trim().split('-')[0].replace(/\.0+$/, '');
    if (/^[A-Za-z]\d[A-Za-z]/.test(s)) return s.toUpperCase().replace(/\s+/g, '').slice(0, 6); // Canadian
    s = s.replace(/\D/g, '');
    if (!s) return '';
    if (s.length > 5) s = s.slice(0, 5);
    return s.padStart(5, '0');
  }
  const normCity = c => String(c || '').toUpperCase().replace(/\./g, '').replace(/\s+/g, ' ').replace(/^(SAINT|ST) /, 'ST ').replace(/^(MOUNT|MT) /, 'MT ').replace(/^(FORT|FT) /, 'FT ').trim();
  const normState = s => String(s || '').toUpperCase().trim().slice(0, 2);

  function normalizeRows(rows) {
    // find header row = first row containing "carrier" and an origin column
    let hi = -1;
    for (let i = 0; i < Math.min(rows.length, 10); i++) {
      const nh = rows[i].map(normHeader);
      if (nh.some(h => h.includes('carrier')) && nh.some(h => h.includes('origin') || h.includes('pickup'))) { hi = i; break; }
    }
    if (hi < 0) throw new Error('Could not find a header row with Carrier + Origin columns');
    const map = mapHeaders(rows[hi]);
    const need = ['oCity', 'oState', 'dCity', 'dState', 'carrier', 'pay'];
    const missing = need.filter(k => map[k] == null);
    if (missing.length) throw new Error('Missing required columns: ' + missing.join(', '));
    const get = (r, k) => (map[k] == null ? '' : r[map[k]]);
    const out = [];
    for (let i = hi + 1; i < rows.length; i++) {
      const r = rows[i];
      if (!r || !r.length) continue;
      const oCity = normCity(get(r, 'oCity')), dCity = normCity(get(r, 'dCity'));
      if (!oCity || !dCity) continue;
      const id = String(get(r, 'id') || '').replace(/\.0+$/, '').trim();
      const carrier = String(get(r, 'carrier') || '').trim();
      if (!id && !carrier) continue;
      const tags = String(get(r, 'tags') || '').toUpperCase();
      const date = parseDate(get(r, 'date')) || parseDate(get(r, 'delivered'));
      out.push({
        id, status: String(get(r, 'status') || '').trim(),
        customer: String(get(r, 'customer') || get(r, 'customerRaw') || '').trim(),
        oCity, oState: normState(get(r, 'oState')), oZip: zip5(get(r, 'oZip')),
        dCity, dState: normState(get(r, 'dState')), dZip: zip5(get(r, 'dZip')),
        carrier, date,
        miles: num(get(r, 'miles')),
        custRev: num(get(r, 'custRev')), custLH: num(get(r, 'custLH')), custFuel: num(get(r, 'custFuel')), custAcc: num(get(r, 'custAcc')),
        lh: num(get(r, 'carrierLH')), fuel: num(get(r, 'carrierFuel')), acc: num(get(r, 'carrierAcc')),
        pay: num(get(r, 'pay')),
        margin: num(get(r, 'margin')),
        payTotal: num(get(r, 'pay')), custRevTotal: num(get(r, 'custRev')),   // as the sheet has them, accessorials included
        broker: String(get(r, 'broker') || '').trim(),
        group: String(get(r, 'group') || '').trim(),
        tonu: /\bTONU\b/.test(tags),
        dat: num(get(r, 'dat')), gs: num(get(r, 'gs')), bench: num(get(r, 'bench')),
        equipment: String(get(r, 'equipment') || '').trim(),
        phone: String(get(r, 'phone') || '').trim(), mc: String(get(r, 'mc') || '').replace(/\.0+$/, '').trim()
      });
    }
    // Rates exclude accessorials on both sides (v1.23): `pay` = carrier pay less carrier accessorials, `custRev` = customer
    // revenue less customer accessorials, `margin` recomputed from those. The sheet's totals stay in payTotal / custRevTotal.
    // Both sheet tabs carry the accessorial columns, and pay = LH + fuel + acc holds on every sample row.
    for (const r of out) {
      if (r.acc > 0 && r.pay > 0) r.pay = Math.max(0, Math.round((r.pay - r.acc) * 100) / 100);
      if (r.custAcc > 0 && r.custRev > 0) r.custRev = Math.max(0, Math.round((r.custRev - r.custAcc) * 100) / 100);
      if (r.custRev > 0 && r.pay > 0) r.margin = Math.round((r.custRev - r.pay) * 100) / 100;
    }
    return { records: out, columns: Object.keys(map), headerRow: hi };
  }

  // ---------- Geo ----------
  const Geo = {
    zips: null,        // zip -> [lat, lon, CITY, ST]
    cities: null,      // "CITY|ST" -> [lat, lon]
    load(zipJson) {
      Geo.zips = zipJson;
      const acc = new Map();
      for (const z in zipJson) {
        const [la, lo, c, s] = zipJson[z];
        const k = normCity(c) + '|' + s;
        const a = acc.get(k) || [0, 0, 0];
        a[0] += la; a[1] += lo; a[2]++; acc.set(k, a);
      }
      Geo.cities = new Map();
      for (const [k, a] of acc) Geo.cities.set(k, [a[0] / a[2], a[1] / a[2]]);
      // dominant 3-digit prefix per city, for lanes where the page gives no ZIP
      const z3 = new Map();
      for (const z in zipJson) {
        const [, , c, st] = zipJson[z]; const k = normCity(c) + '|' + st;
        const m = z3.get(k) || new Map(); m.set(z.slice(0, 3), (m.get(z.slice(0, 3)) || 0) + 1); z3.set(k, m);
      }
      Geo.cityZip3 = new Map();
      for (const [k, m] of z3) Geo.cityZip3.set(k, [...m.entries()].sort((a, b) => b[1] - a[1])[0][0]);
    },
    zip3(p) {
      if (p.zip3) return p.zip3;
      if (p.zip) return String(p.zip).slice(0, 3).toUpperCase();
      if (!Geo.cityZip3) return '';
      return Geo.cityZip3.get(normCity(p.city) + '|' + normState(p.state)) || '';
    },
    ready() { return !!Geo.cities; },
    locate(p) {
      if (!Geo.ready()) return null;
      if (p.zip && Geo.zips[p.zip]) { const z = Geo.zips[p.zip]; return [z[0], z[1]]; }
      const k = normCity(p.city) + '|' + normState(p.state);
      return Geo.cities.get(k) || null;
    },
    dist(a, b) {
      if (!a || !b) return Infinity;
      const R = 3958.8, toR = Math.PI / 180;
      const dLat = (b[0] - a[0]) * toR, dLon = (b[1] - a[1]) * toR;
      const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * toR) * Math.cos(b[0] * toR) * Math.sin(dLon / 2) ** 2;
      return 2 * R * Math.asin(Math.sqrt(h));
    },
    // attach lat/lon to records in place (run once after refresh)
    geocodeRecords(records) {
      let hit = 0;
      for (const r of records) {
        const o = Geo.locate({ zip: r.oZip, city: r.oCity, state: r.oState });
        const d = Geo.locate({ zip: r.dZip, city: r.dCity, state: r.dState });
        if (o) { r.oLat = o[0]; r.oLon = o[1]; }
        if (d) { r.dLat = d[0]; r.dLon = d[1]; }
        if (o && d) hit++;
      }
      return hit;
    }
  };

  // ---------- lane parsing / matching ----------
  // "Calgary, AB, CA" | "Hollis Center, ME, US" | "Hollis Center, ME 04042" -> {city,state,zip,country}
  function parsePlace(text) {
    const s = String(text || '').replace(/\s+/g, ' ').trim();
    if (!s) return null;
    const parts = s.split(',').map(x => x.trim()).filter(Boolean);
    if (parts.length < 2) return null;
    const city = parts[0];
    let state = parts[1], zip = '', country = parts[2] || '';
    const m = state.match(/^([A-Za-z]{2})\s*(\d{5}(?:-\d{4})?|[A-Za-z]\d[A-Za-z]\s?\d[A-Za-z]\d)?$/);
    if (m) { state = m[1]; zip = m[2] ? zip5(m[2]) : ''; }
    else state = state.slice(0, 2);
    if (/^\d{5}/.test(country)) { zip = zip5(country); country = parts[3] || ''; }
    return { city: normCity(city), state: normState(state), zip, country: country.toUpperCase(), label: `${city}, ${state.toUpperCase()}` };
  }
  const laneKey = lane => `${lane.o.city}|${lane.o.state}>${lane.d.city}|${lane.d.state}`;

  function withinDays(rec, days, today) {
    if (!days) return true;
    if (!rec.date) return false;
    const t = today || new Date();
    const d = new Date(rec.date + 'T00:00:00');
    return (t - d) / 86400000 <= days;
  }

  /**
   * lane: {o:{city,state,zip}, d:{city,state,zip}}
   * opts: {radius: 0|25|50|100 (mi, 0 = exact city/state), days: 0|30|90|180|365, customer?: string}
   */
  function matchLane(records, lane, opts = {}) {
    const radius = opts.radius || 0, days = opts.days || 0;
    const zip3Mode = radius === 'zip3';
    const oLoc = radius && !zip3Mode ? Geo.locate(lane.o) : null, dLoc = radius && !zip3Mode ? Geo.locate(lane.d) : null;
    const o3 = zip3Mode ? Geo.zip3(lane.o) : '', d3 = zip3Mode ? Geo.zip3(lane.d) : '';
    const out = [];
    for (const r of records) {
      if (!withinDays(r, days)) continue;
      let oDist = 0, dDist = 0;
      if (!radius) {
        if (r.oCity !== lane.o.city || r.oState !== lane.o.state || r.dCity !== lane.d.city || r.dState !== lane.d.state) continue;
      } else if (zip3Mode) {
        if (!o3 || !d3 || r.oZip.slice(0, 3) !== o3 || r.dZip.slice(0, 3) !== d3) continue;
      } else {
        if (!oLoc || !dLoc || r.oLat == null || r.dLat == null) continue;
        oDist = Geo.dist(oLoc, [r.oLat, r.oLon]); if (oDist > radius) continue;
        dDist = Geo.dist(dLoc, [r.dLat, r.dLon]); if (dDist > radius) continue;
      }
      out.push(Object.assign({ oDist: Math.round(oDist), dDist: Math.round(dDist) }, r));
    }
    out.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    return out;
  }

  function radiusCounts(records, lane, days) {
    const res = {};
    for (const rad of [0, 'zip3', 25, 50, 100]) res[rad] = (rad && !Geo.ready()) ? null : matchLane(records, lane, { radius: rad, days }).length;
    return res;
  }

  // ---------- stats ----------
  const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
  const pct = (a, q) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const i = (s.length - 1) * q; const lo = Math.floor(i), hi = Math.ceil(i); return s[lo] + (s[hi] - s[lo]) * (i - lo); };
  const median = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

  function summarize(matches) {
    const rated = matches.filter(r => r.pay > 0 && !r.tonu);
    const pays = rated.map(r => r.pay);
    const rpm = rated.filter(r => r.miles > 0).map(r => r.pay / r.miles);
    const dat = rated.filter(r => r.dat > 0).map(r => r.dat);
    const gs = rated.filter(r => r.gs > 0).map(r => r.gs);
    const bench = rated.filter(r => r.bench > 0).map(r => r.bench);
    const marginPct = rated.filter(r => r.custRev > 0 && r.margin != null).map(r => r.margin / r.custRev);
    // ---- sell side (customer revenue) ----
    // linehaul-only sell: the Customer LH column when present, else total minus fuel and accessorials when those are known
    const sellLH = r => r.custLH > 0 ? r.custLH : (r.custFuel > 0 || r.custAcc > 0) ? r.custRev - (r.custFuel || 0) - (r.custAcc || 0) : null;
    const sold = rated.filter(r => r.custRev > 0);
    const sellAll = sold.map(r => r.custRev), sellLHs = sold.map(sellLH).filter(v => v > 0);
    const avgSell = avg(sellAll), nSell = sold.length, medianSell = median(sellAll);
    const minSell = sellAll.length ? Math.min(...sellAll) : null, maxSell = sellAll.length ? Math.max(...sellAll) : null;
    const avgSellLH = avg(sellLHs), nSellLH = sellLHs.length;
    const avgSellRpm = avg(sold.filter(r => r.miles > 0).map(r => r.custRev / r.miles));
    const lastSell = sold.reduce((best, r) => (!best || (r.date || '') > (best.date || '')) ? r : best, null);
    const sold90 = sold.filter(r => withinDays(r, 91));
    const avgSell90 = avg(sold90.map(r => r.custRev)), nSell90 = sold90.length;
    // per customer: all-in and linehaul averages, last sale
    const cust = new Map();
    for (const r of sold) {
      const k = r.customer || '(no customer)';
      const c = cust.get(k) || { name: k, loads: 0, all: [], lh: [], margins: [], last: null, lastLH: null, lastDate: '' };
      c.loads++; c.all.push(r.custRev); const l = sellLH(r); if (l > 0) c.lh.push(l);
      if (r.pay > 0) c.margins.push(r.custRev - r.pay);
      if (!c.lastDate || (r.date || '') > c.lastDate) { c.lastDate = r.date || ''; c.last = r.custRev; c.lastLH = l > 0 ? l : null; }
      cust.set(k, c);
    }
    const customers = [...cust.values()].map(c => ({
      name: c.name, loads: c.loads, avg: avg(c.all), avgLH: avg(c.lh), min: Math.min(...c.all), max: Math.max(...c.all),
      avgMargin: avg(c.margins), last: c.last, lastLH: c.lastLH, lastDate: c.lastDate
    })).sort((a, b) => (b.lastDate || '').localeCompare(a.lastDate || '') || b.loads - a.loads);
    const last = rated[0] || null; // matches are sorted desc by date
    const last30 = rated.filter(r => withinDays(r, 30)).map(r => r.pay);
    const last90 = rated.filter(r => withinDays(r, 90)).map(r => r.pay);

    // short-term windows (7 / 15 / 30 days) + coach facts
    const win = days => {
      const rs = rated.filter(r => withinDays(r, days));
      const p = rs.map(r => r.pay);
      let lo = null, hi = null;
      for (const r of rs) { if (!lo || r.pay < lo.pay) lo = r; if (!hi || r.pay > hi.pay) hi = r; }
      return { days, n: rs.length, avg: avg(p), min: p.length ? Math.min(...p) : null, max: p.length ? Math.max(...p) : null, low: lo, high: hi };
    };
    const short = [win(7), win(15), win(30)];
    const coach30 = short[2].n ? short[2] : (rated.length ? Object.assign(win(100000), { days: 0 }) : null);

    // carriers
    const cmap = new Map();
    for (const r of rated) {
      const c = cmap.get(r.carrier) || { name: r.carrier, loads: 0, pays: [], last: null, lastDate: '', phone: '', mc: '' };
      c.loads++; c.pays.push(r.pay); if (!c.phone && r.phone) c.phone = r.phone; if (!c.mc && r.mc) c.mc = r.mc;
      if (!c.lastDate || r.date > c.lastDate) { c.lastDate = r.date; c.last = r.pay; }
      cmap.set(r.carrier, c);
    }
    const carriers = [...cmap.values()].map(c => ({
      name: c.name, loads: c.loads, avg: avg(c.pays), min: Math.min(...c.pays), max: Math.max(...c.pays), last: c.last, lastDate: c.lastDate, phone: c.phone, mc: c.mc
    })).sort((a, b) => b.loads - a.loads || (b.lastDate || '').localeCompare(a.lastDate || ''));

    // last 13 weeks: most-used and lowest-cost carriers
    const recent13 = rated.filter(r => withinDays(r, 91));
    const c13 = new Map();
    for (const r of recent13) {
      const c = c13.get(r.carrier) || { name: r.carrier, loads: 0, pays: [], last: null, lastDate: '', phone: '', mc: '' };
      c.loads++; c.pays.push(r.pay); if (!c.lastDate || r.date > c.lastDate) { c.lastDate = r.date; c.last = r.pay; }
      if (!c.phone && r.phone) c.phone = r.phone; if (!c.mc && r.mc) c.mc = r.mc;
      c13.set(r.carrier, c);
    }
    const list13 = [...c13.values()].map(c => ({ name: c.name, loads: c.loads, avg: avg(c.pays), min: Math.min(...c.pays), max: Math.max(...c.pays), last: c.last, lastDate: c.lastDate, phone: c.phone, mc: c.mc }));
    const byVolume = [...list13].sort((a, b) => b.loads - a.loads || a.avg - b.avg || (b.lastDate || '').localeCompare(a.lastDate || '')).slice(0, 3);
    const multi = list13.filter(c => c.loads >= 2);
    const byCost = [...(multi.length >= 3 ? multi : list13)].sort((a, b) => a.avg - b.avg || b.loads - a.loads).slice(0, 3);

    // suggested carriers: composite of cost (50%), volume (30%) and recency (20%)
    const suggest = (list, window) => {
      if (!list.length) return [];
      const avgs = list.map(c => c.avg), lo = pct(avgs, 0.1), hi = pct(avgs, 0.9);
      const maxLoads = Math.max(...list.map(c => c.loads));
      const laneMed = median(list.flatMap(c => Array(c.loads).fill(c.avg)));
      const today = new Date();
      return list.map(c => {
        const cost = hi === lo ? 1 : Math.max(0, Math.min(1, (hi - c.avg) / (hi - lo)));
        const vol = Math.sqrt(c.loads / maxLoads);
        const days = c.lastDate ? (today - new Date(c.lastDate + 'T00:00:00')) / 86400000 : window;
        const rec = Math.max(0, 1 - days / window);
        const fit = 0.5 * cost + 0.3 * vol + 0.2 * rec;
        const why = [];
        if (cost >= 0.75) why.push('low cost'); else if (cost >= 0.5) why.push('fair cost');
        if (c.loads === maxLoads && maxLoads > 1) why.push('most used'); else if (vol >= 0.6) why.push('steady volume');
        if (days <= 14) why.push('hauled it recently');
        return Object.assign({}, c, { fit: Math.round(fit * 100), cost, vol, rec, vsMedian: c.avg - laneMed, why: why.join(' · ') || 'balanced' });
      }).sort((a, b) => b.fit - a.fit || b.loads - a.loads).slice(0, 3);
    };
    const useRecent = list13.length >= 2;
    const suggested = useRecent ? suggest(list13, 91) : suggest(carriers, 365);

    // monthly trend (last 12 months with data): avg, min, max, benchmark avg (Benchmark column first, else GS/Triumph, else DAT)
    const mm = new Map();
    for (const r of rated) {
      if (!r.date) continue;
      const k = r.date.slice(0, 7); const m = mm.get(k) || { ym: k, pays: [], bench: [], sells: [] };
      m.pays.push(r.pay); const b = r.bench > 0 ? r.bench : r.gs > 0 ? r.gs : (r.dat > 0 ? r.dat : null); if (b) m.bench.push(b);
      if (r.custRev > 0) m.sells.push(r.custLH > 0 ? r.custLH + (r.custFuel || 0) : r.custRev - (r.custAcc || 0));   // sell = LH + fuel, accessorials excluded
      mm.set(k, m);
    }
    const byMonth = [...mm.values()].sort((a, b) => a.ym.localeCompare(b.ym)).slice(-12)
      .map(m => ({ ym: m.ym, avg: avg(m.pays), min: Math.min(...m.pays), max: Math.max(...m.pays), p10: pct(m.pays, 0.1), p90: pct(m.pays, 0.9), n: m.pays.length, bench: avg(m.bench), sell: m.sells.length ? avg(m.sells) : null, nSell: m.sells.length }));

    return {
      total: matches.length, rated: rated.length, excluded: matches.length - rated.length,
      avgPay: avg(pays), medianPay: median(pays), minPay: pays.length ? Math.min(...pays) : null, maxPay: pays.length ? Math.max(...pays) : null,
      avg30: avg(last30), n30: last30.length, avg90: avg(last90), n90: last90.length,
      avgRpm: avg(rpm), avgMiles: avg(rated.filter(r => r.miles > 0).map(r => r.miles)),
      avgDat: avg(dat), nDat: dat.length, avgGs: avg(gs), nGs: gs.length, avgBench: avg(bench), nBench: bench.length,
      avgSell, nSell, medianSell, minSell, maxSell, avgSellLH, nSellLH, avgSellRpm, lastSell, lastSellLH: lastSell ? sellLH(lastSell) : null, avgSell90, nSell90, customers,
      avgMarginPct: avg(marginPct), avgMargin: avg(rated.filter(r => r.margin != null).map(r => r.margin)),
      lastPay: last ? last.pay : null, lastDate: last ? last.date : '', lastCarrier: last ? last.carrier : '', last,
      short, coach30, carriers, byVolume, byCost, n13: recent13.length, carriers13: list13.length, suggested, suggestedWindow: useRecent ? '13 weeks' : 'all time', byMonth, recent: rated,
      tender: tenderScore(rated)
    };
  }

  // ---------- formatting ----------
  const fmt = {
    money: v => v == null ? '—' : '$' + Math.round(v).toLocaleString('en-US'),
    money2: v => v == null ? '—' : '$' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    pct: v => v == null ? '—' : (v * 100).toFixed(1) + '%',
    int: v => v == null ? '—' : Math.round(v).toLocaleString('en-US'),
    date: iso => { if (!iso) return '—'; const [y, m, d] = iso.split('-'); return `${+m}/${+d}/${y.slice(2)}`; },
    month: ym => { const [y, m] = ym.split('-'); return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m - 1] + ' ' + y.slice(2); },
    ago: ts => { if (!ts) return 'never'; const m = Math.round((Date.now() - ts) / 60000); if (m < 2) return 'just now'; if (m < 60) return m + ' min ago'; const h = Math.round(m / 60); if (h < 36) return h + ' hr ago'; return Math.round(h / 24) + ' days ago'; },
    title: s => String(s || '').toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase())
  };

  // ---------- tender scoring (Parade: Book Now vs waterfall) ----------
  // Looks at the last 10 bookings on the exact lane (rated, non-TONU, newest first).
  //   bookNow:   the lowest-cost carrier (lowest average pay among those 10) ran >= 5 of them.
  //   waterfall: >= 2 carriers whose average pay is within $200 of the lowest; tiers ranked by pay ascending.
  //   otherwise: not a candidate yet, with the reason.
  const TENDER_WINDOW = 10, TENDER_SPREAD = 200, BOOK_NOW_MIN = 5;
  function tenderScore(rated) {
    const last = rated.slice(0, TENDER_WINDOW);
    if (last.length < 3) return { verdict: 'none', reason: `only ${last.length} rated booking${last.length === 1 ? '' : 's'} on this lane; need at least 3 to judge`, window: last.length, carriers: [], inBand: [], excluded: [] };
    const m = new Map();
    for (const r of last) {
      const k = r.carrier || '(unknown)';
      const c = m.get(k) || { name: k, runs: 0, pays: [], last: '', lastPay: 0, phone: r.phone || '', mc: r.mc || '' };
      c.runs++; c.pays.push(r.pay);
      if (!c.last || (r.date || '') > c.last) { c.last = r.date || ''; c.lastPay = r.pay; }
      m.set(k, c);
    }
    // carriers ranked by the lowest rate they've taken (within the active window: 90 days by default); the lane's lowest paid
    // rate in that window is the Book Now / waterfall starting rate
    const laneLow = Math.min(...rated.map(r => r.pay));
    const carriers = [...m.values()].map(c => ({ ...c, avg: avg(c.pays), min: Math.min(...c.pays) })).sort((a, b) => a.min - b.min || b.runs - a.runs);
    const low = carriers[0], lowest = Math.min(low.min, laneLow);
    const inBand = carriers.filter(c => c.min <= lowest + TENDER_SPREAD);
    const excluded = carriers.filter(c => c.min > lowest + TENDER_SPREAD);
    const base = { window: last.length, lowest, lowCarrier: low, carriers, inBand, excluded, spread: TENDER_SPREAD, rate: Math.round(lowest) };
    if (low.runs >= BOOK_NOW_MIN) {
      return { ...base, verdict: 'booknow', rate: Math.round(lowest), reason: `${low.name} is the lowest-cost carrier and ran ${low.runs} of the last ${last.length} bookings` };
    }
    if (inBand.length >= 2) {
      return { ...base, verdict: 'waterfall', reason: `${inBand.length} carriers within $${TENDER_SPREAD} of the lowest rate${excluded.length ? `; ${excluded.length} left out for pricing more than $${TENDER_SPREAD} above it` : ''}` };
    }
    // one carrier in band (alone, or the rest price > $200 above): Book Now is the path, once they have enough runs
    return { ...base, verdict: 'none', reason: carriers.length === 1
      ? `${low.name} has every booking but only ${low.runs} of the last ${last.length}; Book Now once they reach ${BOOK_NOW_MIN}`
      : `${low.name} is the lowest-cost carrier with ${low.runs} of the last ${last.length}; Book Now once they reach ${BOOK_NOW_MIN} (the other ${carriers.length - 1} price more than $${TENDER_SPREAD} above, so no waterfall)` };
  }

  // ---------- quote builder: sell-rate bands from a buy rate ----------
  // margin % is margin on the sell (the brokerage convention): sell = buy × 1/(1 − m), with the multiplier rounded to 2 places
  // so 15 / 18 / 20 % come out as 1.18 / 1.22 / 1.25 — the same numbers as the pricing sheet.
  // fuel = miles × fuel $/mi; linehaul-only sell = all-in sell − fuel.
  function parseBands(text) {
    const b = String(text || '').split(/[,\s]+/).map(x => parseFloat(x)).filter(x => x > 0 && x < 100);
    return b.length ? b : [15, 18, 20];
  }
  function quoteBands({ buy, miles, fuelPm, bands }) {
    buy = +buy || 0; miles = +miles || 0; fuelPm = +fuelPm || 0;
    const fuel = Math.round(miles * fuelPm * 100) / 100;
    const rows = (bands || [15, 18, 20]).map(m => {
      const mult = Math.round(100 / (1 - m / 100)) / 100;
      const allIn = Math.round(buy * mult * 100) / 100;
      const lh = Math.round((allIn - fuel) * 100) / 100;
      return { pct: m, mult, allIn, allInPm: miles ? allIn / miles : null, lh, lhPm: miles ? lh / miles : null, margin: allIn - buy };
    });
    return { buy, miles, fuelPm, fuel, rows };
  }

  // ---------- nearby carriers: ran lanes within `radius` mi of both ends (in the window) but never this exact lane ----------
  function nearbyCarriers(records, lane, opts = {}, limit = 5) {
    const radius = opts.radius || 25, days = opts.days || 0;
    if (!Geo.ready()) return null;   // caller loads the geo index and recomputes
    const exact = new Set(matchLane(records, lane, { radius: 0, days }).filter(r => r.carrier).map(r => r.carrier));
    const near = matchLane(records, lane, { radius, days }).filter(r => r.pay > 0 && !r.tonu && r.carrier && !exact.has(r.carrier));
    const m = new Map();
    for (const r of near) {
      const c = m.get(r.carrier) || { name: r.carrier, loads: 0, pays: [], lanes: new Map(), last: '', lastPay: 0, phone: r.phone || '', mc: r.mc || '' };
      const lk = `${r.oCity}, ${r.oState} → ${r.dCity}, ${r.dState}`;
      c.loads++; c.pays.push(r.pay); c.lanes.set(lk, (c.lanes.get(lk) || 0) + 1);
      if (!c.last || (r.date || '') > c.last) { c.last = r.date || ''; c.lastPay = r.pay; }
      if (!c.phone && r.phone) c.phone = r.phone; if (!c.mc && r.mc) c.mc = r.mc;
      m.set(r.carrier, c);
    }
    return [...m.values()].map(c => ({ name: c.name, loads: c.loads, lanes: c.lanes.size,
        laneList: [...c.lanes.entries()].sort((a, b) => b[1] - a[1]).map(([lane, n]) => ({ lane, n })),   // most-run first
        min: Math.min(...c.pays), avg: avg(c.pays), last: c.last, lastPay: c.lastPay, phone: c.phone, mc: c.mc }))
      .sort((a, b) => b.loads - a.loads || a.min - b.min || (b.last || '').localeCompare(a.last || '')).slice(0, limit);
  }

  // ---------- fallback when the exact lane has no history: the smallest radius (25 → 50 → 100 mi) with loads in the window ----------
  function fallbackSummary(records, lane, days) {
    if (!Geo.ready()) return null;
    for (const radius of [25, 50, 100]) {
      const m = matchLane(records, lane, { radius, days });
      const s = summarize(m);
      if (s.rated) return { radius, summary: s };
    }
    return undefined;   // nothing within 100 mi either
  }

  // ---------- target buy ----------
  // The number a buying broker should aim for: the lowest we've paid on the lane (current match / window), or the buy that
  // leaves the target margin on the customer bill rate (most recent sell, else average sell), whichever is LOWER.
  function targetBuy(s, marginPct = 15) {
    const low = s.minPay > 0 ? s.minPay : null;
    const bill = s.lastSell && s.lastSell.custRev > 0 ? s.lastSell.custRev : (s.avgSell > 0 ? s.avgSell : null);
    const onBill = bill ? Math.round(bill * (1 - marginPct / 100)) : null;
    if (low == null && onBill == null) return null;
    const useBill = onBill != null && (low == null || onBill < low);
    return { value: useBill ? onBill : low, basis: useBill ? 'bill' : 'low', low, onBill, bill, marginPct,
      billSrc: s.lastSell && s.lastSell.custRev > 0 ? 'last sell' : 'avg sell' };
  }


  // ---------- bid log (e.g. the "Stateside Bids" tab: Bid Date, O City, O St, D City, D St, Rate, W/L) ----------
  // Dates may lack a year ("28-Oct"): assumed to be the most recent such date not more than 7 days in the future.
  function parseBidDate(v, now) {
    const s = String(v == null ? '' : v).trim();
    const m = s.match(/^(\d{1,2})[-\/ ]([A-Za-z]{3})[a-z]*$/);
    if (m) {
      const mo = MONTHS[m[2].toLowerCase()]; if (mo == null) return '';
      const t = now || new Date(); let d = new Date(t.getFullYear(), mo, +m[1]);
      if (d.getTime() - t.getTime() > 7 * 86400000) d = new Date(t.getFullYear() - 1, mo, +m[1]);
      return isoDate(d);
    }
    return parseDate(v);
  }
  function normalizeBids(rows, now) {
    if (!rows || !rows.length) return [];
    let hi = -1;
    for (let i = 0; i < Math.min(rows.length, 10); i++) {
      const nh = rows[i].map(normHeader);
      if (nh.some(h => /rate|bid/.test(h)) && nh.some(h => /^o\s?(city|st)|origin/.test(h))) { hi = i; break; }
    }
    if (hi < 0) throw new Error('Could not find a header row with Rate + O City columns in the bid tab');
    const h = rows[hi].map(normHeader);
    const col = (...names) => { for (const n of names) { const i = h.findIndex(x => x === n); if (i >= 0) return i; } for (const n of names) { const i = h.findIndex(x => x.startsWith(n)); if (i >= 0) return i; } return -1; };
    const c = { date: col('bid date', 'date'), oCity: col('o city', 'origin city', 'origin'), oState: col('o st', 'o state', 'origin state'), dCity: col('d city', 'dest city', 'destination city', 'dest', 'destination'), dState: col('d st', 'd state', 'destination state', 'dest state'), rate: col('rate', 'bid', 'bid rate'), result: col('w l', 'wl', 'result', 'won lost', 'outcome', 'status') };
    const out = [];
    for (let i = hi + 1; i < rows.length; i++) {
      const r = rows[i]; if (!r || !r.length) continue;
      const g = k => c[k] >= 0 ? r[c[k]] : '';
      const rate = +String(g('rate')).replace(/[^\d.-]/g, '');
      const oCity = normCity(g('oCity')), dCity = normCity(g('dCity'));
      if (!oCity || !dCity || !(rate > 0)) continue;
      const res = String(g('result') || '').trim().toUpperCase();
      out.push({ date: parseBidDate(g('date'), now), oCity, oState: normState(g('oState')), dCity, dState: normState(g('dState')), rate,
        result: /^W/.test(res) ? 'W' : /^L/.test(res) ? 'L' : '', note: /^[WL]/.test(res) || !res ? '' : String(g('result')).trim() });
    }
    return out;
  }
  // Bids on the exact lane, newest first, plus the headline the spot board shows: highest won rate if any bid won, else lowest lost rate.
  function matchBids(bids, lane) {
    if (!bids || !lane) return { list: [], won: null, lost: null };
    const oc = normCity(lane.o.city), os = normState(lane.o.state), dc = normCity(lane.d.city), ds = normState(lane.d.state);
    const list = bids.filter(b => b.oCity === oc && b.oState === os && b.dCity === dc && b.dState === ds).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    const w = list.filter(b => b.result === 'W'), l = list.filter(b => b.result === 'L');
    const won = w.length ? w.reduce((a, b) => b.rate > a.rate ? b : a) : null;
    const lost = l.length ? l.reduce((a, b) => b.rate < a.rate ? b : a) : null;
    return { list, won, lost };
  }

  globalThis.LaneIntel = { parseCSV, normalizeRows, normalizeBids, matchBids, Geo, parsePlace, laneKey, matchLane, radiusCounts, summarize, fmt, normCity, normState, zip5, parseBands, quoteBands, tenderScore, targetBuy, nearbyCarriers, fallbackSummary };
})();
