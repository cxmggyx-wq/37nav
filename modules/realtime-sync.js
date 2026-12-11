// 37°NAV — 基于 Cloudflare Durable Objects（SQLite + WebSocket）的后台全自动实时云同步引擎
import { bus } from './event-bus.js';
import { toast } from './toast.js';
import {
  loadSyncConfig,
  saveSyncConfig,
  getAuthSession,
  collectFullSnapshot,
  applyFullSnapshot,
} from './cloud-sync.js';
import { getVideoBlob, saveVideoBlob, deleteVideoBlob } from './video-store.js';

const RT_META_KEY = '37nav_rt_sync_meta_v1';
const CLIENT_ID = `tab_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

let ws = null;
let reconnectTimer = 0;
let pushDebounceTimer = 0;
let heartbeatTimer = 0;
let reconnectDelay = 2000;
let applyingRemote = false;
let initialized = false;
let lastUploadedMediaSize = -1;
let pendingReload = false;

const state = {
  status: 'idle', // idle | connecting | synced | syncing | offline
  mode: '',       // email | synckey | ''
  email: '',
  syncKey: '',
  rev: 0,
  lastSyncAt: '',
  error: '',
};

function loadRtMeta() {
  try {
    const raw = JSON.parse(localStorage.getItem(RT_META_KEY) || '{}');
    return {
      rev: Math.max(0, Number(raw.rev) || 0),
      lastSyncAt: typeof raw.lastSyncAt === 'string' ? raw.lastSyncAt : '',
    };
  } catch {
    return { rev: 0, lastSyncAt: '' };
  }
}

function saveRtMeta(rev, lastSyncAt) {
  state.rev = Math.max(0, Number(rev) || 0);
  if (lastSyncAt) state.lastSyncAt = lastSyncAt;
  try {
    localStorage.setItem(RT_META_KEY, JSON.stringify({ rev: state.rev, lastSyncAt: state.lastSyncAt }));
  } catch { /* ignore */ }
}

function setStatus(nextStatus, extra = {}) {
  state.status = nextStatus;
  if ('error' in extra) state.error = extra.error || '';
  if (extra.lastSyncAt) state.lastSyncAt = extra.lastSyncAt;
  bus.dispatchEvent(new CustomEvent('sync:state', { detail: { ...state } }));
}

export function getRealtimeSyncState() {
  return { ...state };
}

function isUserTyping() {
  const el = document.activeElement;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || el.isContentEditable;
}

function scheduleSafeReload() {
  if (pendingReload) return;
  pendingReload = true;
  const doReload = () => window.setTimeout(() => location.reload(), 350);
  if (!isUserTyping()) {
    toast.info('已从其他设备实时同步最新数据');
    doReload();
    return;
  }
  toast.info('收到其他设备同步更新，输入完成后自动刷新');
  const onBlur = () => {
    window.removeEventListener('focusout', onBlur, true);
    if (!isUserTyping()) doReload();
  };
  window.addEventListener('focusout', onBlur, true);
}

function buildMediaHeaders(contentType = '') {
  const headers = {};
  if (contentType) headers['Content-Type'] = contentType;
  if (state.mode === 'synckey' && state.syncKey) {
    headers['X-Sync-Key'] = state.syncKey;
  }
  return headers;
}

async function syncLocalMediaToR2(snapshot) {
  const usesLocalMedia = snapshot?.preferences?.wallpaperUrl === '__local_video__';
  try {
    if (usesLocalMedia) {
      const blob = await getVideoBlob();
      if (!blob || blob.size === 0 || blob.size === lastUploadedMediaSize) return;
      const res = await fetch('/api/r2-sync?type=media', {
        method: 'PUT',
        credentials: 'same-origin',
        headers: buildMediaHeaders(blob.type || 'application/octet-stream'),
        body: blob,
      });
      if (res.ok) lastUploadedMediaSize = blob.size;
    } else if (lastUploadedMediaSize > 0) {
      lastUploadedMediaSize = 0;
      await fetch('/api/r2-sync?type=media', {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: buildMediaHeaders(),
      }).catch(() => {});
    }
  } catch { /* 媒体同步失败不影响主配置实时同步 */ }
}

async function pullLocalMediaFromR2(snapshot) {
  try {
    if (snapshot?.preferences?.wallpaperUrl === '__local_video__') {
      const res = await fetch('/api/r2-sync?type=media', {
        method: 'GET',
        credentials: 'same-origin',
        headers: buildMediaHeaders(),
      });
      if (res.ok) {
        const blob = await res.blob();
        if (blob.size > 0) {
          await saveVideoBlob(blob);
          lastUploadedMediaSize = blob.size;
        }
      }
    } else {
      await deleteVideoBlob();
    }
  } catch { /* ignore */ }
}

async function pushNow() {
  if (applyingRemote || !state.mode) return;
  if (!navigator.onLine) {
    setStatus('offline');
    return;
  }
  setStatus('syncing');
  try {
    const snapshot = await collectFullSnapshot();
    void syncLocalMediaToR2(snapshot);

    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'push', clientId: CLIENT_ID, snapshot }));
      return;
    }

    // WebSocket 尚未就绪时降级走同源 HTTP PUT
    const headers = buildMediaHeaders('application/json');
    headers['X-Client-Id'] = CLIENT_ID;
    const res = await fetch('/api/realtime-sync', {
      method: 'PUT',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify(snapshot),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    saveRtMeta(data.rev, data.updatedAt);
    saveSyncConfig({ lastSyncAt: data.updatedAt, lastAction: 'push' });
    setStatus('synced', { lastSyncAt: data.updatedAt, error: '' });
  } catch (err) {
    setStatus('offline', { error: err?.message || '同步失败' });
  }
}

function scheduleAutoPush() {
  if (applyingRemote || !state.mode) return;
  clearTimeout(pushDebounceTimer);
  pushDebounceTimer = window.setTimeout(() => { void pushNow(); }, 1500);
}

async function handleRemoteSnapshot(msg) {
  if (!msg?.snapshot || applyingRemote) return;
  const incomingRev = Number(msg.rev) || 0;
  if (incomingRev <= state.rev) return;

  applyingRemote = true;
  setStatus('syncing');
  try {
    await applyFullSnapshot(msg.snapshot);
    await pullLocalMediaFromR2(msg.snapshot);
    saveRtMeta(incomingRev, msg.updatedAt || new Date().toISOString());
    saveSyncConfig({ lastSyncAt: state.lastSyncAt, lastAction: 'pull' });
    setStatus('synced', { lastSyncAt: state.lastSyncAt, error: '' });
    scheduleSafeReload();
  } catch (err) {
    setStatus('offline', { error: err?.message || '应用远端数据失败' });
  } finally {
    window.setTimeout(() => { applyingRemote = false; }, 600);
  }
}

function closeSocket() {
  clearTimeout(reconnectTimer);
  clearInterval(heartbeatTimer);
  reconnectTimer = 0;
  heartbeatTimer = 0;
  if (ws) {
    const target = ws;
    ws = null;
    try { target.onclose = null; target.onerror = null; target.onmessage = null; target.close(); } catch { /* ignore */ }
  }
}

function scheduleReconnect() {
  if (!state.mode || !navigator.onLine) {
    setStatus(state.mode ? 'offline' : 'idle');
    return;
  }
  clearTimeout(reconnectTimer);
  reconnectTimer = window.setTimeout(() => { void connectSocket(); }, reconnectDelay);
  reconnectDelay = Math.min(30000, reconnectDelay * 2);
}

function connectSocket() {
  if (!state.mode || typeof location === 'undefined' || location.protocol !== 'https:') return;
  if (!navigator.onLine) { setStatus('offline'); return; }
  closeSocket();
  setStatus('connecting');

  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const params = new URLSearchParams({
    clientId: CLIENT_ID,
    rev: String(state.rev || 0),
  });
  if (state.mode === 'synckey' && state.syncKey) {
    params.set('key', state.syncKey);
  }

  try {
    const socket = new WebSocket(`${proto}//${location.host}/api/realtime-sync?${params.toString()}`);
    ws = socket;

    socket.onopen = () => {
      reconnectDelay = 2000;
      clearInterval(heartbeatTimer);
      heartbeatTimer = window.setInterval(() => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          try { ws.send(JSON.stringify({ type: 'ping' })); } catch { /* ignore */ }
        }
      }, 45000);
    };

    socket.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data || '{}'));
        if (msg.type === 'welcome') {
          if (msg.hasData && Number(msg.rev) > state.rev) {
            socket.send(JSON.stringify({ type: 'pull' }));
          } else if (!msg.hasData) {
            // 新账号首次绑定：自动把本机当前配置初始化到云端
            void pushNow();
          } else {
            saveRtMeta(msg.rev, msg.updatedAt || state.lastSyncAt);
            setStatus('synced', { lastSyncAt: state.lastSyncAt, error: '' });
          }
        } else if (msg.type === 'ack') {
          saveRtMeta(msg.rev, msg.updatedAt || new Date().toISOString());
          saveSyncConfig({ lastSyncAt: state.lastSyncAt, lastAction: 'push' });
          setStatus('synced', { lastSyncAt: state.lastSyncAt, error: '' });
        } else if (msg.type === 'snapshot') {
          void handleRemoteSnapshot(msg);
        }
      } catch { /* ignore */ }
    };

    socket.onclose = () => {
      if (ws === socket) ws = null;
      clearInterval(heartbeatTimer);
      heartbeatTimer = 0;
      setStatus('offline');
      scheduleReconnect();
    };

    socket.onerror = () => {
      try { socket.close(); } catch { /* ignore */ }
    };
  } catch {
    setStatus('offline');
    scheduleReconnect();
  }
}

export async function refreshRealtimeSyncIdentity() {
  if (typeof location === 'undefined' || location.protocol !== 'https:') {
    state.mode = '';
    setStatus('idle');
    return;
  }

  const meta = loadRtMeta();
  state.rev = meta.rev;
  state.lastSyncAt = meta.lastSyncAt;

  const session = await getAuthSession();
  const cfg = loadSyncConfig();
  if (session.loggedIn && session.email) {
    state.mode = 'email';
    state.email = session.email;
    state.syncKey = '';
    connectSocket();
    return;
  }

  if (cfg.cfSyncKey && cfg.cfSyncKey.length >= 8) {
    state.mode = 'synckey';
    state.email = '';
    state.syncKey = cfg.cfSyncKey;
    connectSocket();
    return;
  }

  state.mode = '';
  state.email = '';
  state.syncKey = '';
  closeSocket();
  setStatus('idle');
}

export async function initRealtimeSync() {
  if (initialized) return;
  initialized = true;

  chrome?.storage?.sync?.onChanged?.addListener?.(() => scheduleAutoPush());
  chrome?.storage?.local?.onChanged?.addListener?.(() => scheduleAutoPush());

  bus.addEventListener('sync:identity-changed', () => {
    saveRtMeta(0, '');
    void refreshRealtimeSyncIdentity();
  });

  window.addEventListener('online', () => {
    if (state.mode) {
      reconnectDelay = 2000;
      connectSocket();
    }
  });
  window.addEventListener('offline', () => {
    closeSocket();
    if (state.mode) setStatus('offline');
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.mode && (!ws || ws.readyState !== WebSocket.OPEN)) {
      reconnectDelay = 2000;
      connectSocket();
    }
  });

  await refreshRealtimeSyncIdentity();
}