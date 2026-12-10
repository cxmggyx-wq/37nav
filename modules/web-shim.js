// 37°NAV — Web 环境存储与运行时轻量化垫片（兼容 chrome.storage.local / sync）
const APP_VERSION = '2.0.0';

function createStorageArea(namespace) {
  const prefix = `acrylic:${namespace}:`;
  const listeners = new Set();

  const safeParse = (raw) => {
    if (raw === null || raw === undefined) return undefined;
    try { return JSON.parse(raw); } catch { return undefined; }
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
      emitChanges({ [key]: { oldValue: safeParse(e.oldValue), newValue: safeParse(e.newValue) } });
    });
  }

  const readKey = (k) => safeParse(localStorage.getItem(prefix + k));
  const readAll = () => {
    const out = {};
    for (let i = 0; i < localStorage.length; i++) {
      const fk = localStorage.key(i);
      if (fk && fk.startsWith(prefix)) {
        const v = safeParse(localStorage.getItem(fk));
        if (v !== undefined) out[fk.slice(prefix.length)] = v;
      }
    }
    return out;
  };

  return {
    async get(keys) {
      if (keys === null || keys === undefined) return readAll();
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
        if (v === undefined) localStorage.removeItem(prefix + k);
        else localStorage.setItem(prefix + k, JSON.stringify(v));
        changes[k] = { oldValue, newValue: v };
      }
      emitChanges(changes);
    },
    async remove(keys) {
      const changes = {};
      for (const k of (Array.isArray(keys) ? keys : [keys])) {
        const oldValue = readKey(k);
        if (oldValue !== undefined) { localStorage.removeItem(prefix + k); changes[k] = { oldValue, newValue: undefined }; }
      }
      emitChanges(changes);
    },
    async clear() {
      const changes = {};
      const keys = [];
      for (let i = 0; i < localStorage.length; i++) {
        const fk = localStorage.key(i);
        if (fk && fk.startsWith(prefix)) keys.push(fk);
      }
      for (const fk of keys) {
        const k = fk.slice(prefix.length);
        changes[k] = { oldValue: safeParse(localStorage.getItem(fk)), newValue: undefined };
        localStorage.removeItem(fk);
      }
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
