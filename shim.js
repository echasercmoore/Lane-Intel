/* Lane Intel mobile — stands in for the chrome.* APIs the popup scripts use, so popup.js and render.js run unchanged in a plain
   browser tab. storage.local → IndexedDB (the lane history is too big for localStorage); storage.sync → localStorage;
   runtime.sendMessage → the in-page data service (service.js); openOptionsPage → the settings sheet in index.html. */
(function () {
  const listeners = [];
  const emit = (changes, area) => { for (const fn of listeners) { try { fn(changes, area); } catch (_) { } } };

  // ---- IndexedDB key/value store ----
  let dbp = null;
  function db() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      const rq = indexedDB.open('lane-intel', 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore('kv');
      rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error);
    });
    return dbp;
  }
  const tx = async (mode, fn) => { const d = await db(); return new Promise((res, rej) => { const t = d.transaction('kv', mode), s = t.objectStore('kv'); const out = fn(s); t.oncomplete = () => res(out && out.result !== undefined ? out.result : out); t.onerror = () => rej(t.error); }); };
  const local = {
    async get(keys) {
      const ks = Array.isArray(keys) ? keys : typeof keys === 'string' ? [keys] : Object.keys(keys || {});
      const defaults = keys && !Array.isArray(keys) && typeof keys === 'object' ? keys : {};
      const d = await db(); const out = Object.assign({}, defaults);
      await Promise.all(ks.map(k => new Promise(res => { const rq = d.transaction('kv').objectStore('kv').get(k); rq.onsuccess = () => { if (rq.result !== undefined) out[k] = rq.result; res(); }; rq.onerror = () => res(); })));
      return out;
    },
    async set(obj) { await tx('readwrite', s => { for (const k of Object.keys(obj)) s.put(obj[k], k); }); emit(Object.fromEntries(Object.keys(obj).map(k => [k, { newValue: obj[k] }])), 'local'); },
    async remove(keys) { const ks = Array.isArray(keys) ? keys : [keys]; await tx('readwrite', s => { for (const k of ks) s.delete(k); }); emit(Object.fromEntries(ks.map(k => [k, {}])), 'local'); },
    async clear() { await tx('readwrite', s => s.clear()); emit({}, 'local'); }
  };

  // ---- localStorage-backed "sync" ----
  const PFX = 'li.';
  const readAll = () => { const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith(PFX)) { try { o[k.slice(PFX.length)] = JSON.parse(localStorage.getItem(k)); } catch (_) { } } } return o; };
  const sync = {
    async get(keys) {
      const all = readAll();
      if (keys == null) return all;
      if (typeof keys === 'string') return keys in all ? { [keys]: all[keys] } : {};
      if (Array.isArray(keys)) { const o = {}; for (const k of keys) if (k in all) o[k] = all[k]; return o; }
      const o = Object.assign({}, keys); for (const k of Object.keys(keys)) if (k in all) o[k] = all[k]; return o;
    },
    async set(obj) { for (const k of Object.keys(obj)) localStorage.setItem(PFX + k, JSON.stringify(obj[k])); emit(Object.fromEntries(Object.keys(obj).map(k => [k, { newValue: obj[k] }])), 'sync'); },
    async remove(keys) { for (const k of (Array.isArray(keys) ? keys : [keys])) localStorage.removeItem(PFX + k); emit({}, 'sync'); }
  };

  const session = { _m: {}, async get(k) { const d = typeof k === 'object' && !Array.isArray(k) ? k : {}; return Object.assign({}, d, session._m); }, async set(o) { Object.assign(session._m, o); } };

  globalThis.chrome = {
    storage: { local, sync, session, onChanged: { addListener: fn => listeners.push(fn) } },
    runtime: {
      id: 'lane-intel-mobile',
      getURL: p => p,
      openOptionsPage() { document.dispatchEvent(new CustomEvent('li-open-settings')); },
      async sendMessage(msg) { const h = globalThis.LaneIntelService; if (!h) return { error: 'service not loaded' }; return h.handle(msg); },
      onMessage: { addListener() { } }
    }
  };
})();
