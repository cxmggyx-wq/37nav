const DB_NAME = '37nav-icon-cache-v1';
const DB_VERSION = 1;
const STORE_NAME = 'icons';
export const MAX_ENTRY_BYTES = 512 * 1024;          // 512KB per entry
export const MAX_TOTAL_BYTES = 20 * 1024 * 1024;    // 20MB total
export const MAX_TOTAL_ENTRIES = 1000;              // 1000 entries max
export const SOFT_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 days SWR
export const NEGATIVE_TTL_MS = 24 * 60 * 60 * 1000;  // 24 hours
export const MAX_NEGATIVE_ENTRIES = 200;
let dbPromise = null;
const negativeCache = new Map(); // cacheKey -> expiresAt
const objectUrlPool = new Map(); // cacheKey -> { url, cachedAt }
const cleanupTimers = new Map(); // cacheKey -> timerId
function openDB() {
  if (dbPromise) return dbPromise;
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'cacheKey' });
          store.createIndex('lastAccessedAt', 'lastAccessedAt', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}
export function getOriginCacheKey(pageUrl) {
  try {
    const u = new URL(pageUrl);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return `origin:${u.origin.toLowerCase()}`;
  } catch {
    return null;
  }
}
export function getCustomIconCacheKey(iconUrl) {
  try {
    const u = new URL(iconUrl);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return `custom:${u.href}`;
  } catch {
    return null;
  }
}
export function isNegativelyCached(cacheKey) {
  if (!cacheKey) return false;
  const exp = negativeCache.get(cacheKey);
  if (!exp) return false;
  if (Date.now() > exp) {
    negativeCache.delete(cacheKey);
    return false;
  }
  return true;
}
export function markNegativeCache(cacheKey) {
  if (!cacheKey) return;
  if (negativeCache.size >= MAX_NEGATIVE_ENTRIES) {
    const oldestKey = negativeCache.keys().next().value;
    if (oldestKey) negativeCache.delete(oldestKey);
  }
  negativeCache.set(cacheKey, Date.now() + NEGATIVE_TTL_MS);
}
export function clearNegativeCache(cacheKey) {
  if (cacheKey) negativeCache.delete(cacheKey);
}
export function getCachedObjectUrl(entry) {
  if (!entry) return '';
  if (entry.blob instanceof Blob) {
    const existing = objectUrlPool.get(entry.cacheKey);
    if (existing && existing.cachedAt === entry.cachedAt) {
      return existing.url;
    }
    if (existing) {
      try { URL.revokeObjectURL(existing.url); } catch { /* ignore */ }
    }
    const url = URL.createObjectURL(entry.blob);
    objectUrlPool.set(entry.cacheKey, { url, cachedAt: entry.cachedAt });
    return url;
  }
  return entry.sourceUrl || '';
}
function revokeCachedObjectUrl(cacheKey) {
  const existing = objectUrlPool.get(cacheKey);
  if (existing) {
    try { URL.revokeObjectURL(existing.url); } catch { /* ignore */ }
    objectUrlPool.delete(cacheKey);
  }
}
export async function getCachedIcon(cacheKey) {
  if (!cacheKey) return null;
  const db = await openDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(cacheKey);
      req.onsuccess = () => {
        const record = req.result;
        if (!record) {
          resolve(null);
          return;
        }
        const now = Date.now();
        record.lastAccessedAt = now;
        try { store.put(record); } catch { /* ignore */ }
        const isStale = (now - (record.cachedAt || 0)) > SOFT_TTL_MS;
        resolve({
          ...record,
          isStale,
          objectUrl: getCachedObjectUrl(record),
        });
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}
async function enforceQuota(db) {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const all = req.result || [];
        let totalBytes = all.reduce((sum, r) => sum + (Number(r.sizeBytes) || 0), 0);
        if (all.length <= MAX_TOTAL_ENTRIES && totalBytes <= MAX_TOTAL_BYTES) {
          resolve();
          return;
        }
        all.sort((a, b) => (a.lastAccessedAt || 0) - (b.lastAccessedAt || 0));
        let remaining = all.length;
        for (const item of all) {
          if (remaining <= MAX_TOTAL_ENTRIES && totalBytes <= MAX_TOTAL_BYTES) break;
          store.delete(item.cacheKey);
          revokeCachedObjectUrl(item.cacheKey);
          remaining -= 1;
          totalBytes -= (Number(item.sizeBytes) || 0);
        }
        resolve();
      };
      req.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
export async function putCachedIcon(cacheKey, payload) {
  if (!cacheKey || !payload) return null;
  const blob = payload.blob instanceof Blob ? payload.blob : null;
  const sizeBytes = blob ? blob.size : 0;
  if (blob && sizeBytes > MAX_ENTRY_BYTES) {
    payload = { ...payload, blob: null };
  }
  clearNegativeCache(cacheKey);
  const db = await openDB();
  const now = Date.now();
  const record = {
    cacheKey,
    blob: payload.blob instanceof Blob ? payload.blob : null,
    sizeBytes: payload.blob instanceof Blob ? payload.blob.size : 0,
    sourceUrl: payload.sourceUrl || '',
    sourceKind: payload.sourceKind || 'unknown',
    format: payload.format || 'png',
    width: Number(payload.width) || 0,
    height: Number(payload.height) || 0,
    score: Number(payload.score) || 0,
    isMaskable: Boolean(payload.isMaskable),
    isFullBleed: Boolean(payload.isFullBleed),
    isMonochromeExtreme: payload.isMonochromeExtreme || null, // 'dark' | 'light' | null
    etag: payload.etag || '',
    lastModified: payload.lastModified || '',
    cachedAt: now,
    lastAccessedAt: now,
  };
  if (!db) {
    return { ...record, isStale: false, objectUrl: getCachedObjectUrl(record) };
  }
  await new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
  await enforceQuota(db);
  return { ...record, isStale: false, objectUrl: getCachedObjectUrl(record) };
}
export async function deleteCachedIcon(cacheKey) {
  if (!cacheKey) return;
  revokeCachedObjectUrl(cacheKey);
  clearNegativeCache(cacheKey);
  const db = await openDB();
  if (!db) return;
  await new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(cacheKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
export function scheduleOrphanCleanup(cacheKey, isStillUsedFn, delayMs = 5000) {
  if (!cacheKey) return;
  const prev = cleanupTimers.get(cacheKey);
  if (prev) clearTimeout(prev);
  const timer = window.setTimeout(async () => {
    cleanupTimers.delete(cacheKey);
    try {
      if (typeof isStillUsedFn === 'function' && isStillUsedFn(cacheKey)) return;
    } catch {
      return;
    }
    await deleteCachedIcon(cacheKey);
  }, delayMs);
  cleanupTimers.set(cacheKey, timer);
}
