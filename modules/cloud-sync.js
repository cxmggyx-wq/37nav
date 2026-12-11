// 37°NAV — 全量配置快照收集与恢复（供本地备份导入导出与实时云同步共用）

const EXTRA_LOCAL_KEYS = [
  '37nav_zen_prefs_v1',
  '37nav_clock_prefs_v1',
  '37nav_custom_engines_v1',
  '37nav_search_history_v1',
  '37nav_daily_wp_v1',
];

export async function collectFullSnapshot() {
  const [preferences, localData] = await Promise.all([
    chrome.storage.sync.get(null),
    chrome.storage.local.get(null),
  ]);
  const extraPrefs = {};
  EXTRA_LOCAL_KEYS.forEach((k) => {
    const v = localStorage.getItem(k);
    if (v !== null) extraPrefs[k] = v;
  });
  return {
    _meta: {
      app: '37°NAV',
      version: chrome.runtime?.getManifest?.().version || '2.0.0',
      exportedAt: new Date().toISOString(),
    },
    preferences,
    localData,
    extraPrefs,
  };
}

export async function applyFullSnapshot(data) {
  if (!data?._meta || (data._meta.app !== '37°NAV' && data._meta.app !== 'Acrylic')) {
    throw new Error('云端备份格式无效，不是 37°NAV 同步数据');
  }
  if (data.preferences && typeof data.preferences === 'object') {
    await chrome.storage.sync.clear();
    await chrome.storage.sync.set(data.preferences);
  }
  if (data.localData && typeof data.localData === 'object') {
    await chrome.storage.local.clear();
    await chrome.storage.local.set(data.localData);
  }
  if (data.extraPrefs && typeof data.extraPrefs === 'object') {
    EXTRA_LOCAL_KEYS.forEach((k) => {
      try {
        if (typeof data.extraPrefs[k] === 'string') localStorage.setItem(k, data.extraPrefs[k]);
        else localStorage.removeItem(k);
      } catch { /* ignore */ }
    });
  }
}
