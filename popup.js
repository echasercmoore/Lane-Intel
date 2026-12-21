(async function () {
  const LI = globalThis.LaneIntel, R = globalThis.LaneIntelRender;
  const $ = id => document.getElementById(id);
  const st = { lane: null, opts: { radius: 0, days: 0 }, summary: null, counts: null, reverse: null, meta: null, status: null, records: null, expanded: {}, dataMissing: false,
    quote: { over: { buy: '', miles: '', fuelPm: '', offerLH: '' }, auto: {}, bands: [15, 18, 20] }, prefs: { fuelPerMile: 0.84 }, theme: 'dark' };

  async function loadData() {
    histCities = null;
    const d = await chrome.storage.local.get(['records', 'meta', 'status']);
    st.records = d.records || null; st.meta = d.meta || null; st.status = d.status || null;
    st.dataMissing = !st.records || !st.records.length;
  }
  const p = await chrome.storage.sync.get({ defaultRadius: 0, defaultDays: 90, lastLookup: null, marginBands: '15, 18, 20', fuelPerMile: 0.84, theme: 'dark', paradeUrl: 'https://app.parade.ai/smart-lanes', targetMargin: 15 });
  st.prefs.paradeUrl = String(p.paradeUrl || '').trim(); st.prefs.targetMargin = +p.targetMargin || 15;
  st.theme = p.theme === 'light' ? 'light' : 'dark';
  function applyTheme() { const r = document.querySelector('.li-root'); r.classList.toggle('light', st.theme === 'light'); document.body.classList.toggle('light', st.theme === 'light'); const b = document.querySelector('.iconbtn.theme'); if (b) b.textContent = st.theme === 'light' ? '☾' : '☀'; }
  applyTheme();
  st.opts.radius = p.defaultRadius === 'zip3' ? 'zip3' : (+p.defaultRadius || 0); st.opts.days = +p.defaultDays || 0;
  st.quote.bands = LI.parseBands(p.marginBands); st.prefs.fuelPerMile = +p.fuelPerMile || 0.84;

  let geoLoading = null;
  function ensureGeo() {
    if (LI.Geo.ready()) return Promise.resolve();
    if (!geoLoading) geoLoading = fetch(chrome.runtime.getURL('data/zips.json')).then(r => r.json()).then(j => LI.Geo.load(j));
    return geoLoading;
  }
  let geoRetry = null;
  function compute() {
    if (!st.lane || !st.records) { st.summary = null; st.counts = null; st.reverse = null; return; }
    st.summary = LI.summarize(LI.matchLane(st.records, st.lane, st.opts));
    st.counts = LI.radiusCounts(st.records, st.lane, st.opts.days);
    const rs = LI.summarize(LI.matchLane(st.records, { o: st.lane.d, d: st.lane.o }, st.opts));
    st.reverse = { rated: rs.rated, avgPay: rs.avgPay };
    st.nearby = LI.nearbyCarriers(st.records, st.lane, { radius: 25, days: st.opts.days });
    st.fallback = st.summary && st.summary.total ? false : LI.fallbackSummary(st.records, st.lane, st.opts.days);
    const needGeo = st.nearby === null || st.fallback === null;
    if (needGeo && !LI.Geo.ready() && !geoRetry) geoRetry = ensureGeo().then(() => { geoRetry = null; compute(); render(); }).catch(() => { geoRetry = null; });
  }
  function fillQuoteAuto() {
    const s = st.summary, a = {};
    if (s && s.avgPay) { a.buy = Math.round(s.avgPay); a.buySrc = 'our avg'; }
    if (s && s.avgMiles) { a.miles = Math.round(s.avgMiles); a.milesSrc = 'sheet avg'; }
    a.fuelPm = st.prefs.fuelPerMile; a.fuelPmSrc = 'default';
    st.quote.auto = a;
  }
  function render() {
    fillQuoteAuto();
    $('body').innerHTML = st.dataMissing || st.lane ? R.renderBody(st) : '';
    $('foot').innerHTML = R.renderFooter(st);
  }
  function toast(msg) { const t = document.querySelector('.toast'); t.textContent = msg; t.classList.add('show'); setTimeout(() => t.classList.remove('show'), 1200); }

  // ---------- city typeahead ----------
  // Clicking into a field selects its text so typing replaces it. As the user types, a dropdown lists matching "City, ST" —
  // cities from our own lane history first (with their load count), then every US city in the ZIP index (loaded on first use).
  const titleCase = s => String(s || '').toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
  let histCities = null;
  function historyCities() {
    if (histCities) return histCities;
    const m = new Map();
    for (const r of st.records || []) {
      for (const [c, s] of [[r.oCity, r.oState], [r.dCity, r.dState]]) { if (!c || !s) continue; const k = c + '|' + s; m.set(k, (m.get(k) || 0) + 1); }
    }
    histCities = [...m.entries()].map(([k, n]) => { const [c, s] = k.split('|'); return { label: `${titleCase(c)}, ${s}`, key: k, n }; }).sort((a, b) => b.n - a.n);
    return histCities;
  }
  function suggest(q) {
    const raw = String(q || '').trim(); if (raw.length < 2) return [];
    const m = raw.match(/^(.*?)(?:,\s*([A-Za-z]{0,2}))?$/), city = LI.normCity(m[1] || ''), stPart = (m[2] || '').toUpperCase();
    const ok = (c, s) => (c.startsWith(city) || c.split(' ').some(w => w.startsWith(city))) && (!stPart || s.startsWith(stPart));
    const out = [], seen = new Set();
    for (const h of historyCities()) { const [c, s] = h.key.split('|'); if (ok(c, s)) { out.push(h); seen.add(h.key); if (out.length >= 8) return out; } }
    if (LI.Geo.ready()) {
      for (const k of LI.Geo.cities.keys()) {
        if (seen.has(k)) continue; const [c, s] = k.split('|');
        if (c.startsWith(city) && (!stPart || s.startsWith(stPart))) { out.push({ label: `${titleCase(c)}, ${s}`, key: k, n: 0 }); if (out.length >= 8) break; }
      }
    } else ensureGeo().then(() => { const el = document.activeElement; if (el && el.dataset && el.dataset.ac) renderAc(el); });
    return out;
  }
  let acIdx = -1;
  function renderAc(inp) {
    const list = $(inp.id + '-list'), items = suggest(inp.value);
    list.innerHTML = items.map((it, i) => `<div class="ac-item${i === acIdx ? ' on' : ''}" data-v="${it.label.replace(/"/g, '&quot;')}">${it.label}<span class="n">${it.n ? it.n + ' load' + (it.n === 1 ? '' : 's') : ''}</span></div>`).join('');
    list.classList.toggle('show', items.length > 0);
  }
  function closeAc() { for (const id of ['o-list', 'd-list']) $(id).classList.remove('show'); acIdx = -1; }
  for (const id of ['o', 'd']) {
    const inp = $(id); inp.dataset.ac = '1';
    inp.addEventListener('focus', () => { inp.select(); acIdx = -1; renderAc(inp); });
    inp.addEventListener('click', () => { if (inp.selectionStart === inp.selectionEnd) inp.select(); });
    inp.addEventListener('input', () => { acIdx = -1; renderAc(inp); });
    inp.addEventListener('keydown', e => {
      const list = $(id + '-list'), items = list.querySelectorAll('.ac-item'); if (!list.classList.contains('show') || !items.length) return;
      if (e.key === 'ArrowDown') { e.preventDefault(); acIdx = (acIdx + 1) % items.length; renderAc(inp); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); acIdx = (acIdx - 1 + items.length) % items.length; renderAc(inp); }
      else if (e.key === 'Enter' || e.key === 'Tab') { const pick = items[acIdx >= 0 ? acIdx : 0]; if (pick) { if (e.key === 'Enter') e.preventDefault(); inp.value = pick.dataset.v; closeAc(); if (e.key === 'Enter') (id === 'o' ? $('d') : inp).focus(); } }
      else if (e.key === 'Escape') closeAc();
    });
    inp.addEventListener('blur', () => setTimeout(closeAc, 120));   // after a click on an item lands
    $(id + '-list').addEventListener('mousedown', e => { const it = e.target.closest('.ac-item'); if (!it) return; e.preventDefault(); inp.value = it.dataset.v; closeAc(); (id === 'o' ? $('d') : inp).focus(); });
  }

  $('lookup').addEventListener('submit', async e => {
    e.preventDefault();
    const o = LI.parsePlace($('o').value), d = LI.parsePlace($('d').value);
    if (!o || !d) { toast('Enter both ends as City, ST'); return; }
    st.lane = { o, d }; st.expanded = {}; st.quote.over = { buy: '', miles: '', fuelPm: '', offerLH: '' };
    chrome.storage.sync.set({ lastLookup: { o: $('o').value, d: $('d').value } });
    await ensureGeo();
    compute(); render();
  });

  document.body.addEventListener('input', e => {
    const inp = e.target.closest && e.target.closest('[data-q]'); if (!inp) return;
    st.quote.over[inp.dataset.q] = inp.value;
    const q = st.quote, eff = k => q.over[k] !== '' ? q.over[k] : (q.auto[k] != null ? q.auto[k] : '');
    const args = { buy: eff('buy'), miles: eff('miles'), fuelPm: eff('fuelPm'), offerLH: q.over.offerLH, bands: q.bands, ref: R.quoteRef(st) };
    const out = document.querySelector('.q-out'); if (out && inp.dataset.q !== 'offerLH') out.innerHTML = R.quoteTable(args);
    const oo = document.querySelector('.q-offer-out'); if (oo) oo.innerHTML = R.offerOut(args);
    const lab = inp.closest('label') && inp.closest('label').querySelector('.src'); if (lab) lab.textContent = inp.value !== '' ? 'manual' : (q.auto[inp.dataset.q + 'Src'] || '');
  });

  document.body.addEventListener('click', async e => {
    const chip = e.target.closest('.chip');
    if (chip) {
      if (chip.dataset.radius != null) { const v = chip.dataset.radius; st.opts.radius = v === 'zip3' ? 'zip3' : +v; await ensureGeo(); }
      if (chip.dataset.days != null) st.opts.days = +chip.dataset.days;
      st.expanded = {}; compute(); render(); return;
    }
    const more = e.target.closest('[data-more]'); if (more) { const k = more.dataset.more, cur = st.expanded[k] != null ? st.expanded[k] : k === 'permits'; st.expanded[k] = !cur; render(); return; }   // permits card is open by default
    const qa = e.target.closest('[data-action^="q-"]');
    if (qa) {
      const s = st.summary;
      if (qa.dataset.action === 'q-ours' && s && s.avgPay) st.quote.over.buy = String(Math.round(s.avgPay));
      if (qa.dataset.action === 'q-last' && s && s.last && s.last.pay) st.quote.over.buy = String(Math.round(s.last.pay));
      if (qa.dataset.action === 'q-reset') st.quote.over = { buy: '', miles: '', fuelPm: '', offerLH: '' };
      render(); return;
    }
    const cp = e.target.closest('[data-copy]');
    if (cp) { try { await navigator.clipboard.writeText(cp.dataset.copy); toast('Copied'); } catch (_) { } return; }
    const act = e.target.closest('[data-action]'); if (!act) return;
    switch (act.dataset.action) {
      case 'options': chrome.runtime.openOptionsPage(); break;
      case 'theme': st.theme = st.theme === 'light' ? 'dark' : 'light'; chrome.storage.sync.set({ theme: st.theme }); applyTheme(); break;
      case 'flip': if (st.lane) { st.lane = { o: st.lane.d, d: st.lane.o }; $('o').value = st.lane.o.label; $('d').value = st.lane.d.label; st.expanded = {}; compute(); render(); } break;
      case 'refresh': {
        st.status = Object.assign({}, st.status, { refreshing: true }); render();
        const res = await chrome.runtime.sendMessage({ type: 'refresh' });
        await loadData(); compute(); render(); toast(res && res.ok ? 'Data refreshed' : 'Refresh failed: ' + (res && res.error));
        break;
      }
    }
  });

  await loadData();
  if (p.lastLookup) { $('o').value = p.lastLookup.o; $('d').value = p.lastLookup.d; }
  render();
  if (st.dataMissing && !(st.status && st.status.refreshing)) chrome.runtime.sendMessage({ type: 'ensureFresh' }).catch(() => { });
  chrome.storage.onChanged.addListener(async (c, area) => { if (area === 'local') { await loadData(); compute(); render(); } });
})();
