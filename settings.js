/* Lane Intel mobile — settings sheet + first-run state. Keys match the extension's chrome.storage.sync names so popup.js reads them as-is. */
(function () {
  const $ = id => document.getElementById(id);
  const KEYS = ['spreadsheetId', 'sourceUrl', 'secret', 'sheetName', 'bidsTab', 'defaultDays', 'defaultRadius', 'fuelPerMile', 'targetMargin', 'marginBands', 'refreshHours'];
  const DEF = { spreadsheetId: '', sourceUrl: '', secret: '', sheetName: '', bidsTab: 'Stateside Bids', defaultDays: 90, defaultRadius: 0, fuelPerMile: 0.84, targetMargin: 15, marginBands: '15, 18, 20', refreshHours: 4 };
  const sheet = $('settings');
  const HOSTED = /claude/i.test(location.hostname);

  async function open() {
    const s = await chrome.storage.sync.get(DEF);
    for (const k of KEYS) { const el = $('s-' + k); if (el) el.value = s[k] == null ? '' : String(s[k]); }
    // claude.ai copy: reads through the Sheets connector (sheet link). Anywhere else: the Apps Script / CSV source, like the extension.
    document.querySelector('.src-connector').hidden = !HOSTED; document.querySelector('.src-script').hidden = HOSTED;
    sheet.hidden = false;
  }
  function close() { sheet.hidden = true; }

  async function save() {
    const out = {};
    for (const k of KEYS) { const el = $('s-' + k); if (!el) continue; let v = el.value.trim(); if (['defaultDays', 'fuelPerMile', 'targetMargin', 'refreshHours'].includes(k)) v = v === '' ? DEF[k] : +v; if (k === 'defaultRadius') v = v === 'zip3' ? 'zip3' : +v; out[k] = v; }
    // An Apps Script /exec or published-CSV link pasted into the "Google Sheet link" field is a data source URL, not a sheet id.
    if (HOSTED) { out.sourceUrl = ''; out.secret = ''; if (/script\.google|output=csv|\/pub\?/.test(out.spreadsheetId)) { showError('This copy reads the sheet through your Google Sheets connector: paste the sheet\'s own address (…/spreadsheets/d/<id>/edit), not the Apps Script or CSV link.'); return; } }
    else { out.spreadsheetId = ''; if (/docs\.google\.com\/spreadsheets\/d\/(?!e\/)/.test(out.sourceUrl)) { showError('That is the sheet\'s own address, which returns a web page. This copy needs the Apps Script /exec URL and access key from the extension\'s settings (Lane Intel icon → ⚙).'); return; } }
    await chrome.storage.sync.set(out);
    const configured = !!(out.sourceUrl || out.spreadsheetId);
    if (!configured) { showError('Paste the Google Sheet link, or the Apps Script URL under "Self-hosted copy".'); return; }
    const btn = $('settings-save'); btn.disabled = true; btn.textContent = 'Pulling…'; showError('');
    const res = await chrome.runtime.sendMessage({ type: 'refresh', reason: 'settings' });
    btn.disabled = false; btn.textContent = 'Save and pull data';
    if (res && res.ok) { toast(`Pulled ${res.meta.rowCount.toLocaleString()} loads`); setTimeout(() => location.reload(), 700); }   // popup.js re-reads defaults on load
    else showError(res && res.error || 'Pull failed');
  }
  function showError(msg) { let el = $('settings-error'); if (!el) { el = document.createElement('div'); el.id = 'settings-error'; el.className = 'err'; document.querySelector('.sheet-actions').insertAdjacentElement('afterend', el); } el.textContent = msg; el.hidden = !msg; }
  function toast(msg) { const t = document.querySelector('.toast'); t.textContent = msg; t.classList.add('show'); setTimeout(() => t.classList.remove('show'), 2500); }

  $('settings-close').addEventListener('click', close);
  sheet.addEventListener('click', e => { if (e.target === sheet) close(); });
  $('settings-save').addEventListener('click', save);
  $('settings-clear').addEventListener('click', async () => { await chrome.storage.local.clear(); toast('Cached data cleared'); setTimeout(() => location.reload(), 600); });
  document.addEventListener('li-open-settings', open);
  // Look up: drop the keyboard and the suggestion lists so the result is visible at once.
  document.getElementById('lookup').addEventListener('submit', () => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); for (const id of ['o-list', 'd-list']) document.getElementById(id).classList.remove('show'); }, true);

  // First run: nothing configured → open the settings sheet straight away.
  document.addEventListener('DOMContentLoaded', async () => { const s = await chrome.storage.sync.get({ sourceUrl: '', spreadsheetId: '' }); if (!s.sourceUrl && !s.spreadsheetId) open(); });
})();
