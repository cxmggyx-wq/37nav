// 37°NAV — 本地壁纸媒体（视频/图片）IndexedDB 持久化存储
const DB_NAME = '37nav_media_store';
const STORE_NAME = 'wallpapers';
const MEDIA_KEY = 'active_media';
const REMOTE_WP_KEY = 'remote_wp_cache';

function openMediaDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE_NAME)) {
        req.result.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function runTx(mode, action) {
  const db = await openMediaDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, mode);
    const req = action(tx.objectStore(STORE_NAME));
    tx.oncomplete = () => { db.close(); resolve(req?.result ?? null); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

export async function saveVideoBlob(blob) {
  await runTx('readwrite', (store) => store.put(blob, MEDIA_KEY));
}

export async function getVideoBlob() {
  try {
    return (await runTx('readonly', (store) => store.get(MEDIA_KEY))) || null;
  } catch {
    return null;
  }
}

export async function deleteVideoBlob() {
  try {
    await runTx('readwrite', (store) => store.delete(MEDIA_KEY));
  } catch {
    // 忽略清理异常
  }
}

export async function saveCachedWallpaper(url, blob) {
  if (!url || !blob) return;
  try {
    await runTx('readwrite', (store) => store.put({ url, blob }, REMOTE_WP_KEY));
  } catch {
    // 忽略配额或隐私模式异常
  }
}

export async function getCachedWallpaper(url) {
  if (!url) return null;
  try {
    const rec = await runTx('readonly', (store) => store.get(REMOTE_WP_KEY));
    return rec && rec.url === url && rec.blob instanceof Blob ? rec.blob : null;
  } catch {
    return null;
  }
}

export async function clearCachedWallpaper() {
  try {
    await runTx('readwrite', (store) => store.delete(REMOTE_WP_KEY));
  } catch {
    // 忽略清理异常
  }
}