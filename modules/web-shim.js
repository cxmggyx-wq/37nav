// 37°NAV — Web 环境存储与运行时轻量化垫片（内置内存读通缓存，O(1) 零重复解析）
const APP_VERSION = '2.0.0';

function createStorageArea(namespace) {
  const prefix = `acrylic:${namespace}:`;
  const listeners = new Set();
  const cache = new Map();
  let hydrated = false;

  const safeParse = (raw) => {
    if (raw === null || raw === undefined) return undefined;
    try { return JSON.parse(raw); } catch { return undefined; }
  };

  const hydrateAll = () => {
    if (hydrated) return;
    hydrated = true;
    for (let i = 0; i < localStorage.length; i++) {
      const fk = localStorage.key(i);
      if (fk && fk.startsWith(prefix)) {
        const v = safeParse(localStorage.getItem(fk));
        if (v !== undefined) cache.set(fk.slice(prefix.length), v);
      }
    }
  };

  const emitChanges = (changes) => {
    if (!changes || !Object.keys(changes).length) return;
    for (const fn of listeners) {
      try { fn(changes, namespace); } catch { /* ignore */ }
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('storage', (e) => {
      if (!e.key || !e.key.startsWith(prefix)) return;
      const key = e.key.slice(prefix.length);
      const nextVal = safeParse(e.newValue);
      if (nextVal === undefined) cache.delete(key);
      else cache.set(key, nextVal);
      emitChanges({ [key]: { oldValue: safeParse(e.oldValue), newValue: nextVal } });
    });
  }

  const readKey = (k) => {
    if (cache.has(k)) return cache.get(k);
    if (hydrated) return undefined;
    const v = safeParse(localStorage.getItem(prefix + k));
    if (v !== undefined) cache.set(k, v);
    return v;
  };

  return {
    async get(keys) {
      if (keys === null || keys === undefined) {
        hydrateAll();
        return Object.fromEntries(cache.entries());
      }
      if (typeof keys === 'string') {
        const v = readKey(keys);
        return v === undefined ? {} : { [keys]: v };
      }
      if (Array.isArray(keys)) {
        const out = {};
        for (const k of keys) { const v = readKey(k); if (v !== undefined) out[k] = v; }
        return out;
      }
      if (typeof keys === 'object') {
        const out = {};
        for (const [k, fb] of Object.entries(keys)) { const v = readKey(k); out[k] = v === undefined ? fb : v; }
        return out;
      }
      return {};
    },
    async set(items) {
      if (!items || typeof items !== 'object') return;
      const changes = {};
      for (const [k, v] of Object.entries(items)) {
        const oldValue = readKey(k);
        if (v === undefined) {
          cache.delete(k);
          localStorage.removeItem(prefix + k);
        } else {
          cache.set(k, v);
          localStorage.setItem(prefix + k, JSON.stringify(v));
        }
        changes[k] = { oldValue, newValue: v };
      }
      emitChanges(changes);
    },
    async remove(keys) {
      const changes = {};
      for (const k of (Array.isArray(keys) ? keys : [keys])) {
        const oldValue = readKey(k);
        if (oldValue !== undefined) {
          cache.delete(k);
          localStorage.removeItem(prefix + k);
          changes[k] = { oldValue, newValue: undefined };
        }
      }
      emitChanges(changes);
    },
    async clear() {
      hydrateAll();
      const changes = {};
      for (const [k, oldValue] of cache.entries()) {
        changes[k] = { oldValue, newValue: undefined };
        localStorage.removeItem(prefix + k);
      }
      cache.clear();
      emitChanges(changes);
    },
    onChanged: {
      addListener(fn) { if (typeof fn === 'function') listeners.add(fn); },
      removeListener(fn) { listeners.delete(fn); },
    },
  };
}

if (!(typeof globalThis.chrome !== 'undefined' && globalThis.chrome?.storage?.local)) {
  globalThis.chrome = {
    storage: { local: createStorageArea('local'), sync: createStorageArea('sync') },
    runtime: {
      id: '37nav-web',
      getManifest: () => ({ version: APP_VERSION, name: '37°NAV' }),
      getURL: (p) => `./${String(p || '').replace(/^\/+/, '')}`,
      sendMessage: async () => ({ status: 'ok' }),
    },
  };
}
