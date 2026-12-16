// Ironroad · Trasy — IndexedDB: drogi z OSM (osm), ślady (tracks), zapisane trasy (routes), drobiazgi (kv).
// Wszystko zostaje w tej przeglądarce. Ten sam plik ładuje strona i worker.
(function (root) {
  'use strict';
  const NAME = 'ironroad-trasy', STORES = ['osm', 'tracks', 'routes', 'kv'];
  let opening = null;
  const open = () => opening || (opening = new Promise((res, rej) => {
    const r = indexedDB.open(NAME, 1);
    r.onupgradeneeded = () => { for (const s of STORES) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => { opening = null; rej(r.error); };
  }));
  const run = (store, mode, fn) => open().then(db => new Promise((res, rej) => {
    const t = db.transaction(store, mode), q = fn(t.objectStore(store));
    t.oncomplete = () => res(q ? q.result : undefined);
    t.onerror = t.onabort = () => rej(t.error);
  }));
  root.IDB = {
    get: (s, k) => run(s, 'readonly', o => o.get(k)),
    put: (s, k, v) => run(s, 'readwrite', o => o.put(v, k)),
    del: (s, k) => run(s, 'readwrite', o => o.delete(k)),
    all: s => run(s, 'readonly', o => o.getAll()),
    keys: s => run(s, 'readonly', o => o.getAllKeys()),
    clear: s => run(s, 'readwrite', o => o.clear())
  };
})(typeof self !== 'undefined' ? self : this);
