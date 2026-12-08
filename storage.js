// Spielstände in IndexedDB, mit localStorage als Rückfall
export const store = {
  db: null,
  open() { if (this.db) return Promise.resolve(this.db); return new Promise((res, rej) => { try { const r = indexedDB.open('pixel-rts', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(this.db = r.result); r.onerror = () => rej(r.error); } catch (e) { rej(e); } }); },
  async tx(mode, fn) { const db = await this.open(); return new Promise((res, rej) => { const t = db.transaction('kv', mode), q = fn(t.objectStore('kv')); t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error); }); },
  async get(k) {
    const fromLocal = () => { try { const v = localStorage.getItem('pixelrts-' + k); return v ? JSON.parse(v) : null; } catch (_) { return null; } };
    try { const v = await this.tx('readonly', s => s.get(k)); return v === undefined ? fromLocal() : v; } catch (_) { return fromLocal(); } // ging das Schreiben in IndexedDB schief, liegt der Stand im Rückfall
  },
  async put(k, v) { try { await this.tx('readwrite', s => s.put(v, k)); return true; } catch (_) { try { localStorage.setItem('pixelrts-' + k, JSON.stringify(v, (key, x) => x instanceof Uint8Array ? Array.from(x) : x)); return true; } catch (_) { return false; } } },
  async del(k) { try { await this.tx('readwrite', s => s.delete(k)); } catch (_) {} try { localStorage.removeItem('pixelrts-' + k); } catch (_) {} }
};
