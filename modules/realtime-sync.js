// 37°NAV — 单人零配置后台全自动实时云同步引擎（Cloudflare Durable Objects SQLite + WebSocket + R2）
import { bus } from './event-bus.js';
import { toast } from './toast.js';
import { collectFullSnapshot, applyFullSnapshot } from './cloud-sync.js';
import { getVideoBlob, saveVideoBlob, deleteVideoBlob } from './video-store.js';

const RT_META_KEY = '37nav_rt_sync_meta_v2';
const CLIENT_ID = `tab_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

let ws = null;
let reconnectTimer = 0;
let pushDebounceTimer = 0;
let heartbeatTimer = 0;
let reconnectDelay = 2000;
let applyingRemote = false;
let initialized = false;
let hasHandshaked = false;
let lastUploadedMediaSize = -1;
let pendingReload = false;

const isRealtimeEligible = () => typeof location !== 'undefined' && location.protocol === 'https:';

const state = {
  status: 'idle', // idle | connecting | synced | syncing | offline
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

async function syncLocalMediaToR2(snapshot) {
  const usesLocalMedia = snapshot?.preferences?.wallpaperUrl === '__local_video__';
  try {
    if (usesLocalMedia) {
      const blob = await getVideoBlob();
      if (!blob || blob.size === 0 || blob.size === lastUploadedMediaSize) return;
      const res = await fetch('/api/r2-sync?type=media', {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'Content-Type': blob.type || 'application/octet-stream' },
        body: blob,
      });
      if (res.ok) lastUploadedMediaSize = blob.size;
    } else if (lastUploadedMediaSize > 0) {
      lastUploadedMediaSize = 0;
      await fetch('/api/r2-sync?type=media', {
        method: 'DELETE',
        credentials: 'same-origin',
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
  if (applyingRemote || !isRealtimeEligible()) return;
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

    const res = await fetch('/api/realtime-sync', {
      method: 'PUT',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Client-Id': CLIENT_ID,
      },
      body: JSON.stringify(snapshot),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    saveRtMeta(data.rev, data.updatedAt);
    setStatus('synced', { lastSyncAt: data.updatedAt, error: '' });
  } catch (err) {
    setStatus('offline', { error: err?.message || '同步失败' });
  }
}

function scheduleAutoPush() {
  if (applyingRemote || !hasHandshaked || !isRealtimeEligible()) return;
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
    hasHandshaked = true;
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
  if (!isRealtimeEligible() || !navigator.onLine) {
    setStatus(isRealtimeEligible() ? 'offline' : 'idle');
    return;
  }
  clearTimeout(reconnectTimer);
  reconnectTimer = window.setTimeout(() => { connectSocket(); }, reconnectDelay);
  reconnectDelay = Math.min(30000, reconnectDelay * 2);
}

function connectSocket() {
  if (!isRealtimeEligible()) { setStatus('idle'); return; }
  if (!navigator.onLine) { setStatus('offline'); return; }
  closeSocket();
  setStatus('connecting');

  const params = new URLSearchParams({
    clientId: CLIENT_ID,
    rev: String(state.rev || 0),
  });

  try {
    const socket = new WebSocket(`wss://${location.host}/api/realtime-sync?${params.toString()}`);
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
            hasHandshaked = true;
            void pushNow();
          } else {
            hasHandshaked = true;
            saveRtMeta(msg.rev, msg.updatedAt || state.lastSyncAt);
            setStatus('synced', { lastSyncAt: state.lastSyncAt, error: '' });
          }
        } else if (msg.type === 'ack') {
          saveRtMeta(msg.rev, msg.updatedAt || new Date().toISOString());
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

export async function initRealtimeSync() {
  if (initialized) return;
  initialized = true;

  chrome?.storage?.sync?.onChanged?.addListener?.(() => scheduleAutoPush());
  chrome?.storage?.local?.onChanged?.addListener?.(() => scheduleAutoPush());

  if (!isRealtimeEligible()) {
    setStatus('idle');
    return;
  }

  const meta = loadRtMeta();
  state.rev = meta.rev;
  state.lastSyncAt = meta.lastSyncAt;

  window.addEventListener('online', () => {
    reconnectDelay = 2000;
    connectSocket();
  });
  window.addEventListener('offline', () => {
    closeSocket();
    setStatus('offline');
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && (!ws || ws.readyState !== WebSocket.OPEN)) {
      reconnectDelay = 2000;
      connectSocket();
    }
  });

  connectSocket();
}
