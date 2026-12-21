/* Lane Intel mobile — the sheet pull, in-page. Same logic as the extension's background.js (fetchRows → normalizeRows →
   geocode → cache), minus alarms and tabs. Messages from popup.js arrive via chrome.runtime.sendMessage (see shim.js). */
(function () {
  const LI = globalThis.LaneIntel;
  const DEFAULT_TABS = ['Raw Data', 'TFL Data'];
  const DATA_VERSION = 2;
  const DEFAULTS = { sourceUrl: '', secret: '', spreadsheetId: '', refreshHours: 4, defaultRadius: 0, defaultDays: 0, sheetName: '', bidsTab: 'Stateside Bids', bidsUrl: '' };

  const tabList = s => { const n = String(s.sheetName || '').split(/[,;\n]/).map(x => x.trim()).filter(Boolean); return n.length ? n : DEFAULT_TABS.slice(); };
  const getSettings = async () => Object.assign({}, DEFAULTS, await chrome.storage.sync.get(DEFAULTS));
  let geoLoading = null;
  function ensureGeo() { if (LI.Geo.ready()) return Promise.resolve(); if (!geoLoading) geoLoading = fetch('data/zips.json').then(r => r.json()).then(j => LI.Geo.load(j)); return geoLoading; }
  function parseUrl(url) {
    try { const u = new URL(url); if (!/^https?:$/.test(u.protocol)) throw 0; return u; }
    catch (_) { throw new Error(`"${url.length > 60 ? url.slice(0, 57) + '…' : url}" is not a web address. The data source field should hold only the Apps Script link (https://script.google.com/macros/s/…/exec), one per line; the key goes in the Key box.`); }
  }
  const isAppsScript = url => /script\.google/.test(parseUrl(url).hostname);

  function buildUrl(url, settings, tab) {
    const u = parseUrl(url);
    if (isAppsScript(url)) { if (settings.secret) u.searchParams.set('key', settings.secret); if (tab) u.searchParams.set('sheet', tab); u.searchParams.set('format', 'json'); }
    u.searchParams.set('_t', Date.now());
    return u.toString();
  }
  // Hosted on claude.ai the page cannot fetch other hosts, so it reads the sheet through the viewer's Google Sheets connector
  // (claude.use('mcp')) when a spreadsheet id is set. The self-hosted copy can use the Apps Script / CSV URLs as the extension does.
  const sheetId = s => { const v = String(s.spreadsheetId || '').trim(); const m = v.match(/\/d\/([A-Za-z0-9_-]{20,})/); return m ? m[1] : v; };
  let mcpP = null;
  const mcp = () => mcpP || (mcpP = (globalThis.claude && claude.use ? claude.use('mcp') : Promise.resolve(null)).catch(() => null));
  async function connectorRows(settings, tab) {
    const m = await mcp();
    if (!m) throw new Error('The Google Sheets connector is not available here. Open this page signed in to claude.ai with Google Sheets connected, or set the data source URL on a self-hosted copy.');
    const id = sheetId(settings);
    if (/\/d\/e\//.test(String(settings.spreadsheetId))) throw new Error('That is a published-to-web link. Use the sheet\'s own address from the browser bar when it is open in Google Sheets (…/spreadsheets/d/<id>/edit).');
    if (!/^[A-Za-z0-9_-]{20,}$/.test(id)) throw new Error(`"${id.length > 50 ? id.slice(0, 47) + '…' : id}" is not a Google Sheet id. Paste the sheet's address from the browser bar when it is open in Google Sheets (…/spreadsheets/d/<id>/edit).`);
    let payload;
    try {
      if (typeof m.server === 'function') { const srv = await m.server('Google Sheets'); payload = await srv.get_values({ spreadsheetId: id, range: `'${tab.replace(/'/g, "''")}'!A:ZZ` }); }
      else { const r = await m.callTool('Google Sheets', 'get_values', { spreadsheetId: id, range: `'${tab.replace(/'/g, "''")}'!A:ZZ` }); payload = r && r.payload; }
    } catch (e) { throw new Error(`Google Sheets connector: ${e && e.message || e}`); }
    if (typeof payload === 'string') { try { payload = JSON.parse(payload); } catch (_) { throw new Error('Google Sheets connector returned something other than cell values'); } }
    const values = payload && (payload.values || (payload.result && payload.result.values));
    if (!Array.isArray(values)) throw new Error(`tab "${tab}" returned no rows`);
    return { rows: values, sheet: tab };
  }
  function listSources(settings) {
    if (sheetId(settings)) return tabList(settings).map(tab => ({ name: tab, tab, connector: true }));
    const urls = String(settings.sourceUrl || '').split(/\s+/).map(s => s.trim()).filter(Boolean);
    if (!urls.length) throw new Error('No sheet set. Open settings (⚙) and paste the Google Sheet link.');
    if (urls.length === 1 && isAppsScript(urls[0])) return tabList(settings).map(tab => ({ name: tab, url: urls[0], tab }));
    return urls.map((url, i) => ({ name: urls.length > 1 ? `Link ${i + 1}` : 'Sheet', url, tab: '' }));
  }
  async function fetchRows(src, settings) {
    if (src.connector) return connectorRows(settings, src.tab);
    const url = buildUrl(src.url, settings, src.tab);
    let res;
    try { res = await fetch(url, { redirect: 'follow', credentials: 'omit' }); }
    catch (e) { throw new Error('Could not reach the sheet endpoint (network or cross-origin block). Make sure the Apps Script deployment is set to "Anyone" and try again.'); }
    if (!res.ok) throw new Error(`Fetch failed: HTTP ${res.status}`);
    const text = await res.text(), trimmed = text.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      const j = JSON.parse(trimmed);
      if (j.error) throw new Error('Sheet endpoint error: ' + j.error);
      if (Array.isArray(j)) return { rows: j };
      if (j.headers && j.rows) return { rows: [j.headers, ...j.rows], sheet: j.sheet };
      if (j.values) return { rows: j.values };
      throw new Error('Unrecognized JSON shape from data source');
    }
    if (trimmed.startsWith('<')) throw new Error('Data source returned a web page instead of data — check the URL is the published CSV link or the Apps Script /exec URL, and that access is set to "Anyone".');
    return { rows: LI.parseCSV(text) };
  }
  async function fetchAll(settings) {
    const sources = listSources(settings);
    const results = await Promise.all(sources.map(async src => {
      try {
        const { rows, sheet } = await fetchRows(src, settings);
        if (src.tab && sheet && sheet.trim().toLowerCase() !== src.tab.trim().toLowerCase()) return { name: src.name, error: `tab "${src.tab}" not found in the sheet (endpoint served "${sheet}")` };
        const { records, columns } = LI.normalizeRows(rows);
        for (const r of records) r.source = src.name;
        return { name: src.name, records, columns };
      } catch (e) { return { name: src.name, error: String(e && e.message || e) }; }
    }));
    const ok = results.filter(r => !r.error);
    if (!ok.length) throw new Error(results.map(r => `${r.name}: ${r.error}`).join(' · '));
    const seen = new Set(); let duplicates = 0; const records = [];
    for (const r of ok) for (const rec of r.records) { if (rec.id) { if (seen.has(rec.id)) { duplicates++; continue; } seen.add(rec.id); } records.push(rec); }
    const columns = [...new Set(ok.flatMap(r => r.columns))];
    return { records, columns, sources: results.map(r => ({ name: r.name, rows: r.records ? r.records.length : 0, error: r.error || '' })), duplicates };
  }
  async function fetchBids(settings) {
    const urls = String(settings.sourceUrl || '').split(/\s+/).map(s => s.trim()).filter(Boolean);
    let src = null;
    if (sheetId(settings) && settings.bidsTab) src = { name: settings.bidsTab, tab: settings.bidsTab, connector: true };
    else if (settings.bidsUrl) src = { name: 'Bids', url: settings.bidsUrl.trim(), tab: '' };
    else if (urls.length === 1 && isAppsScript(urls[0]) && settings.bidsTab) src = { name: settings.bidsTab, url: urls[0], tab: settings.bidsTab };
    if (!src) return { bids: [], info: { name: '', rows: 0, error: '' } };
    try {
      const { rows, sheet } = await fetchRows(src, settings);
      if (src.tab && sheet && sheet.trim().toLowerCase() !== src.tab.trim().toLowerCase()) throw new Error(`tab "${src.tab}" not found in the sheet`);
      const bids = LI.normalizeBids(rows);
      return { bids, info: { name: src.name, rows: bids.length, error: '' } };
    } catch (e) { return { bids: [], info: { name: src.name, rows: 0, error: String(e && e.message || e) } }; }
  }
  let inFlight = null;
  function refreshData(reason = 'manual') {
    if (inFlight) return inFlight;
    inFlight = (async () => {
      const settings = await getSettings();
      await chrome.storage.local.set({ status: { refreshing: true, lastAttempt: Date.now(), reason } });
      try {
        const [{ records, columns, sources, duplicates }, { bids, info: bidsInfo }] = await Promise.all([fetchAll(settings), fetchBids(settings)]);
        await ensureGeo();
        const geocoded = LI.Geo.geocodeRecords(records);
        const dates = records.map(r => r.date).filter(Boolean).sort();
        const meta = { dataVersion: DATA_VERSION, fetchedAt: Date.now(), rowCount: records.length, geocoded, columns, sources, duplicates, bids: bidsInfo,
          minDate: dates[0] || '', maxDate: dates[dates.length - 1] || '',
          lanes: new Set(records.map(r => `${r.oCity}|${r.oState}>${r.dCity}|${r.dState}`)).size, carriers: new Set(records.map(r => r.carrier)).size };
        await chrome.storage.local.set({ records, bids, meta, status: { refreshing: false, lastAttempt: Date.now(), ok: true, reason } });
        return { ok: true, meta };
      } catch (e) {
        const err = String(e && e.message || e);
        await chrome.storage.local.set({ status: { refreshing: false, lastAttempt: Date.now(), ok: false, error: err, reason } });
        return { ok: false, error: err };
      } finally { inFlight = null; }
    })();
    return inFlight;
  }
  async function handle(msg) {
    switch (msg && msg.type) {
      case 'refresh': return refreshData(msg.reason || 'manual');
      case 'refreshBids': { const s = await getSettings(); const { bids, info } = await fetchBids(s); const cur = await chrome.storage.local.get(['meta']); const meta = Object.assign({}, cur.meta || {}, { bids: Object.assign({}, info, { fetchedAt: Date.now() }) }); await chrome.storage.local.set(info.error ? { meta } : { bids, meta }); return { ok: !info.error, error: info.error }; }
      case 'geocode': await ensureGeo(); return { o: LI.Geo.locate(msg.lane.o), d: LI.Geo.locate(msg.lane.d) };
      case 'ensureFresh': {
        const s = await getSettings(); const { meta } = await chrome.storage.local.get(['meta']);
        const stale = !meta || meta.dataVersion !== DATA_VERSION || Date.now() - meta.fetchedAt > (+s.refreshHours || 4) * 3600e3;
        const configured = !!(s.sourceUrl || sheetId(s));
        if (configured && stale) refreshData('stale');
        return { stale, configured };
      }
      case 'openOptions': chrome.runtime.openOptionsPage(); return { ok: true };
      default: return { error: 'unknown message' };
    }
  }
  globalThis.LaneIntelService = { handle, refreshData, getSettings, DEFAULTS };
})();
