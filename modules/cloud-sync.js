// 37°NAV — 三通道私有云同步引擎（Cloudflare R2 对象存储 / Cloudflare KV / GitHub Gist）
import { getVideoBlob, saveVideoBlob, deleteVideoBlob } from './video-store.js';

const SYNC_CFG_KEY = '37nav_cloud_sync_v1';
const GIST_FILENAME = '37nav-sync-backup.json';
const EXTRA_LOCAL_KEYS = [
  '37nav_zen_prefs_v1',
  '37nav_clock_prefs_v1',
  '37nav_custom_engines_v1',
  '37nav_search_history_v1',
  '37nav_daily_wp_v1',
];

export function loadSyncConfig() {
  try {
    const raw = JSON.parse(localStorage.getItem(SYNC_CFG_KEY) || '{}');
    const provider = ['r2', 'cf', 'gist'].includes(raw.provider) ? raw.provider : 'r2';
    return {
      provider,
      token: typeof raw.token === 'string' ? raw.token.trim() : '',
      gistId: typeof raw.gistId === 'string' ? raw.gistId.trim() : '',
      cfSyncKey: typeof raw.cfSyncKey === 'string' ? raw.cfSyncKey.trim() : '',
      cfEndpoint: typeof raw.cfEndpoint === 'string' && raw.cfEndpoint.trim() ? raw.cfEndpoint.trim() : '/api/sync',
      r2Endpoint: typeof raw.r2Endpoint === 'string' && raw.r2Endpoint.trim() ? raw.r2Endpoint.trim() : '/api/r2-sync',
      lastSyncAt: typeof raw.lastSyncAt === 'string' ? raw.lastSyncAt : '',
      lastAction: typeof raw.lastAction === 'string' ? raw.lastAction : '',
    };
  } catch {
    return { provider: 'r2', token: '', gistId: '', cfSyncKey: '', cfEndpoint: '/api/sync', r2Endpoint: '/api/r2-sync', lastSyncAt: '', lastAction: '' };
  }
}

export function generateStrongSyncKey() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const buf = new Uint8Array(16);
  crypto.getRandomValues(buf);
  const seg = (start, len) => Array.from(buf.slice(start, start + len), (b) => chars[b % chars.length]).join('');
  return `37nav-${seg(0, 4)}-${seg(4, 4)}-${seg(8, 4)}-${seg(12, 4)}`;
}

export function saveSyncConfig(patch) {
  const next = { ...loadSyncConfig(), ...patch };
  try { localStorage.setItem(SYNC_CFG_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  return next;
}

function authHeaders(token) {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

function explainGitHubError(status) {
  if (status === 401) return 'GitHub Token 无效或已过期，请检查后重试';
  if (status === 403) return '权限不足或触发限流，请确认 Token 已勾选 gist 权限';
  if (status === 404) return '未找到对应的 Gist，请检查 Gist ID 或留空自动创建';
  return `GitHub 同步请求失败（HTTP ${status}）`;
}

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

async function discoverExistingGistId(token) {
  const res = await fetch('https://api.github.com/gists?per_page=30', {
    headers: authHeaders(token),
  });
  if (!res.ok) throw new Error(explainGitHubError(res.status));
  const list = await res.json();
  if (!Array.isArray(list)) return '';
  const hit = list.find((g) => g?.files && Object.prototype.hasOwnProperty.call(g.files, GIST_FILENAME));
  return hit?.id || '';
}

export async function pushToGist({ token, gistId }) {
  const cleanToken = String(token || '').trim();
  if (!cleanToken) throw new Error('请先填写 GitHub Personal Access Token（需勾选 gist 权限）');

  let targetId = String(gistId || '').trim();
  if (!targetId) {
    targetId = await discoverExistingGistId(cleanToken);
  }

  const snapshot = await collectFullSnapshot();
  const body = JSON.stringify({
    description: '37°NAV 个人桌面导航私有同步备份',
    public: false,
    files: {
      [GIST_FILENAME]: {
        content: JSON.stringify(snapshot, null, 2),
      },
    },
  });

  const url = targetId
    ? `https://api.github.com/gists/${encodeURIComponent(targetId)}`
    : 'https://api.github.com/gists';

  const res = await fetch(url, {
    method: targetId ? 'PATCH' : 'POST',
    headers: authHeaders(cleanToken),
    body,
  });
  if (!res.ok) throw new Error(explainGitHubError(res.status));
  const result = await res.json();

  const saved = saveSyncConfig({
    token: cleanToken,
    gistId: result.id || targetId,
    lastSyncAt: snapshot._meta.exportedAt,
    lastAction: 'push',
  });
  return { gistId: saved.gistId, syncedAt: saved.lastSyncAt, created: !targetId };
}

export async function fetchFromGist({ token, gistId }) {
  const cleanToken = String(token || '').trim();
  if (!cleanToken) throw new Error('请先填写 GitHub Personal Access Token');

  let targetId = String(gistId || '').trim();
  if (!targetId) {
    targetId = await discoverExistingGistId(cleanToken);
    if (!targetId) throw new Error('未在你的账号下找到 37°NAV 云端备份，请先在原设备点击「上传到云端」');
  }

  const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(targetId)}`, {
    headers: authHeaders(cleanToken),
  });
  if (!res.ok) throw new Error(explainGitHubError(res.status));
  const gist = await res.json();
  const fileObj = gist?.files?.[GIST_FILENAME];
  if (!fileObj) throw new Error(`该 Gist 中不包含 ${GIST_FILENAME} 备份文件`);

  let rawText = fileObj.content || '';
  if (fileObj.truncated && fileObj.raw_url) {
    const rawRes = await fetch(fileObj.raw_url);
    if (!rawRes.ok) throw new Error('拉取大体积备份文件失败');
    rawText = await rawRes.text();
  }

  let snapshot;
  try {
    snapshot = JSON.parse(rawText);
  } catch {
    throw new Error('云端备份文件 JSON 格式已损坏，无法解析');
  }
  if (!snapshot?._meta || (snapshot._meta.app !== '37°NAV' && snapshot._meta.app !== 'Acrylic')) {
    throw new Error('云端文件内容不是有效的 37°NAV 备份');
  }

  saveSyncConfig({ token: cleanToken, gistId: targetId });
  return { gistId: targetId, snapshot, exportedAt: snapshot._meta.exportedAt || gist.updated_at || '' };
}

export async function restoreFromGistSnapshot(gistId, snapshot) {
  await applyFullSnapshot(snapshot);
  saveSyncConfig({
    provider: 'gist',
    gistId,
    lastSyncAt: new Date().toISOString(),
    lastAction: 'pull',
  });
}

function normalizeCfEndpoint(raw) {
  const s = String(raw || '').trim();
  return s || '/api/sync';
}

async function parseAuthJson(res) {
  const ct = res.headers.get('content-type') || '';
  if (!ct.includes('application/json')) {
    throw new Error('当前环境未启用 Cloudflare Pages Function（请访问线上站点使用邮箱免密登录）');
  }
  const data = await res.json();
  if (!res.ok || data?.ok === false) {
    throw new Error(data?.error || `认证请求失败（HTTP ${res.status}）`);
  }
  return data;
}

export async function getAuthSession() {
  try {
    const res = await fetch('/api/auth', { method: 'GET', credentials: 'same-origin' });
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('application/json')) return { available: false, loggedIn: false, email: '', mailConfigured: false };
    const data = await res.json();
    return {
      available: true,
      loggedIn: Boolean(data?.loggedIn),
      email: typeof data?.email === 'string' ? data.email : '',
      mailConfigured: Boolean(data?.mailConfigured),
    };
  } catch {
    return { available: false, loggedIn: false, email: '', mailConfigured: false };
  }
}

export async function sendEmailOtp(email) {
  const clean = String(email || '').trim();
  if (!clean) throw new Error('请先输入邮箱地址');
  const res = await fetch('/api/auth', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'send', email: clean }),
  });
  return parseAuthJson(res);
}

export async function verifyEmailOtp(email, code) {
  const cleanEmail = String(email || '').trim();
  const cleanCode = String(code || '').trim();
  if (!cleanEmail) throw new Error('请先输入邮箱地址');
  if (!/^\d{6}$/.test(cleanCode)) throw new Error('请输入 6 位数字验证码');
  const res = await fetch('/api/auth', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'verify', email: cleanEmail, code: cleanCode }),
  });
  return parseAuthJson(res);
}

export async function logoutEmailSession() {
  const res = await fetch('/api/auth', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'logout' }),
  });
  return parseAuthJson(res);
}

async function parseCfJson(res) {
  const ct = res.headers.get('content-type') || '';
  if (!ct.includes('application/json')) {
    throw new Error('当前环境未启用 Cloudflare Pages Function（部署到 Cloudflare Pages 并绑定 NAV_SYNC_KV 后即可使用）');
  }
  const data = await res.json();
  if (!res.ok || data?.ok === false) {
    throw new Error(data?.error || `Cloudflare KV 请求失败（HTTP ${res.status}）`);
  }
  return data;
}

function buildCfHeaders({ syncKey, useSession = false, contentType = '' }) {
  const headers = {};
  if (contentType) headers['Content-Type'] = contentType;
  if (!useSession) {
    const cleanKey = String(syncKey || '').trim();
    if (cleanKey.length < 8) throw new Error('请先登录邮箱，或填写 8 位以上的个人同步码');
    headers['X-Sync-Key'] = cleanKey;
  }
  return headers;
}

export async function pushToCloudflareKv({ syncKey, endpoint, useSession = false }) {
  const headers = buildCfHeaders({ syncKey, useSession, contentType: 'application/json' });
  const url = normalizeCfEndpoint(endpoint);
  const snapshot = await collectFullSnapshot();
  const res = await fetch(url, {
    method: 'PUT',
    credentials: 'same-origin',
    headers,
    body: JSON.stringify(snapshot),
  });
  const data = await parseCfJson(res);
  const syncedAt = data.updatedAt || snapshot._meta.exportedAt;
  saveSyncConfig({
    provider: 'cf',
    ...(useSession ? {} : { cfSyncKey: String(syncKey || '').trim() }),
    cfEndpoint: url,
    lastSyncAt: syncedAt,
    lastAction: 'push',
  });
  return { syncedAt };
}

export async function fetchFromCloudflareKv({ syncKey, endpoint, useSession = false }) {
  const headers = buildCfHeaders({ syncKey, useSession });
  const url = normalizeCfEndpoint(endpoint);
  const res = await fetch(url, {
    method: 'GET',
    credentials: 'same-origin',
    headers,
  });
  const data = await parseCfJson(res);
  const snapshot = data.snapshot;
  if (!snapshot?._meta || (snapshot._meta.app !== '37°NAV' && snapshot._meta.app !== 'Acrylic')) {
    throw new Error('云端数据格式无效，不是 37°NAV 备份');
  }
  saveSyncConfig({
    provider: 'cf',
    ...(useSession ? {} : { cfSyncKey: String(syncKey || '').trim() }),
    cfEndpoint: url,
  });
  return { snapshot, exportedAt: data.updatedAt || snapshot._meta.exportedAt || '' };
}

export async function restoreFromCloudflareSnapshot(snapshot) {
  await applyFullSnapshot(snapshot);
  saveSyncConfig({
    provider: 'cf',
    lastSyncAt: new Date().toISOString(),
    lastAction: 'pull',
  });
}

function normalizeR2Endpoint(raw) {
  const s = String(raw || '').trim();
  return s || '/api/r2-sync';
}

function appendQuery(url, pair) {
  return url.includes('?') ? `${url}&${pair}` : `${url}?${pair}`;
}

export async function pushToCloudflareR2({ syncKey, endpoint, includeMedia = true, useSession = false }) {
  const headers = buildCfHeaders({ syncKey, useSession, contentType: 'application/json' });
  const url = normalizeR2Endpoint(endpoint);
  const snapshot = await collectFullSnapshot();
  const res = await fetch(url, {
    method: 'PUT',
    credentials: 'same-origin',
    headers,
    body: JSON.stringify(snapshot),
  });
  const data = await parseCfJson(res);

  let mediaUploaded = false;
  let mediaSize = 0;
  if (includeMedia) {
    const blob = await getVideoBlob();
    const usesLocalMedia = snapshot.preferences?.wallpaperUrl === '__local_video__';
    if (blob && usesLocalMedia) {
      const mRes = await fetch(appendQuery(url, 'type=media'), {
        method: 'PUT',
        credentials: 'same-origin',
        headers: buildCfHeaders({ syncKey, useSession, contentType: blob.type || 'application/octet-stream' }),
        body: blob,
      });
      const mData = await parseCfJson(mRes);
      mediaUploaded = true;
      mediaSize = mData.mediaSize || blob.size || 0;
    } else {
      await fetch(appendQuery(url, 'type=media'), {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: buildCfHeaders({ syncKey, useSession }),
      }).catch(() => {});
    }
  }

  const syncedAt = data.updatedAt || snapshot._meta.exportedAt;
  saveSyncConfig({
    provider: 'r2',
    ...(useSession ? {} : { cfSyncKey: String(syncKey || '').trim() }),
    r2Endpoint: url,
    lastSyncAt: syncedAt,
    lastAction: 'push',
  });
  return { syncedAt, mediaUploaded, mediaSize };
}

export async function fetchFromCloudflareR2({ syncKey, endpoint, useSession = false }) {
  const headers = buildCfHeaders({ syncKey, useSession });
  const url = normalizeR2Endpoint(endpoint);
  const res = await fetch(url, {
    method: 'GET',
    credentials: 'same-origin',
    headers,
  });
  const data = await parseCfJson(res);
  const snapshot = data.snapshot;
  if (!snapshot?._meta || (snapshot._meta.app !== '37°NAV' && snapshot._meta.app !== 'Acrylic')) {
    throw new Error('云端数据格式无效，不是 37°NAV 备份');
  }
  saveSyncConfig({
    provider: 'r2',
    ...(useSession ? {} : { cfSyncKey: String(syncKey || '').trim() }),
    r2Endpoint: url,
  });
  return {
    snapshot,
    exportedAt: data.updatedAt || snapshot._meta.exportedAt || '',
    hasMedia: Boolean(data.hasMedia),
    mediaSize: data.mediaSize || 0,
  };
}

export async function restoreFromCloudflareR2({ syncKey, endpoint, snapshot, hasMedia, useSession = false }) {
  await applyFullSnapshot(snapshot);
  const url = normalizeR2Endpoint(endpoint);
  if (hasMedia && snapshot.preferences?.wallpaperUrl === '__local_video__') {
    const mRes = await fetch(appendQuery(url, 'type=media'), {
      method: 'GET',
      credentials: 'same-origin',
      headers: buildCfHeaders({ syncKey, useSession }),
    });
    if (mRes.ok) {
      const blob = await mRes.blob();
      if (blob.size > 0) await saveVideoBlob(blob);
    }
  } else {
    await deleteVideoBlob();
  }
  saveSyncConfig({
    provider: 'r2',
    lastSyncAt: new Date().toISOString(),
    lastAction: 'pull',
  });
}