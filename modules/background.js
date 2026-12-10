// 37°NAV — 背景壁纸引擎（主题渐变、图片/视频/YouTube/本地媒体壁纸、模糊与暗度控制）
import { Prefs } from './storage.js';
import { bus } from './event-bus.js';
import { detectAndApplyBrightness, clearBrightnessAdaptation } from './brightness.js';
import { sanitizeUrl, isValidUrl } from './utils.js';
import { getVideoBlob } from './video-store.js';

export const LOCAL_VIDEO_SENTINEL = '__local_video__';

const THEMES = [
  { id: 'carbon',    label: '曜石黑' },
  { id: 'midnight',  label: '午夜蓝' },
  { id: 'deep-blue', label: '深海蓝' },
  { id: 'aurora',    label: '极光青' },
  { id: 'rose-noir', label: '暗夜玫' },
  { id: 'espresso',  label: '浓缩咖' },
  { id: 'forest',    label: '秘境森' },
  { id: 'synthwave', label: '赛博紫' },
];

let activeTheme = 'carbon';
let activeBlobUrl = '';
let requestSeq = 0;

export const getAvailableThemes = () => THEMES;
export const getCurrentTheme = () => activeTheme;

function getLayers() {
  return {
    body: document.body,
    bgLayer: document.getElementById('bg-layer'),
    bgOverlay: document.getElementById('bg-overlay'),
  };
}

function revokeActiveBlob() {
  if (activeBlobUrl) {
    URL.revokeObjectURL(activeBlobUrl);
    activeBlobUrl = '';
  }
}

function clearMediaChildren(bgLayer) {
  if (!bgLayer) return;
  bgLayer.querySelectorAll('.wallpaper-media, .youtube-wallpaper-container, .acrylic-video-mask').forEach((n) => n.remove());
}

function extractYouTubeId(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.hostname.includes('youtu.be')) return u.pathname.slice(1).split('/')[0] || '';
    if (u.hostname.includes('youtube.com')) {
      return u.searchParams.get('v') || u.pathname.match(/\/(?:embed|shorts)\/([^/?]+)/)?.[1] || '';
    }
  } catch { /* ignore */ }
  return '';
}

function preloadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(url);
    img.onerror = () => reject(new Error('图片加载失败，请检查链接是否可访问'));
    img.src = url;
  });
}

export function setWallpaperAppearance(blur = 0, darken = 0.3) {
  const root = document.documentElement.style;
  root.setProperty('--bg-blur-amount', `${Math.max(0, Math.min(24, Number(blur) || 0))}px`);
  root.setProperty('--bg-darken', String(Math.max(0, Math.min(0.9, Number(darken) ?? 0.3))));
}

export function setGrain(opacity = 0.035) {
  const val = Math.max(0, Math.min(0.15, Number(opacity) || 0));
  document.documentElement.style.setProperty('--bg-grain-opacity', String(val));
  Prefs.set('grainOpacity', val);
}

export function setTheme(themeId, { persist = true } = {}) {
  const valid = THEMES.some((t) => t.id === themeId) ? themeId : 'carbon';
  const { body } = getLayers();
  if (body) {
    THEMES.forEach((t) => body.classList.remove(`theme-${t.id}`));
    body.classList.add(`theme-${valid}`);
  }
  activeTheme = valid;
  if (persist) Prefs.set('theme', valid);
  bus.dispatchEvent(new CustomEvent('themeChanged', { detail: valid }));
}

export function clearWallpaper({ persist = true } = {}) {
  requestSeq += 1;
  revokeActiveBlob();
  const { body, bgLayer } = getLayers();
  clearMediaChildren(bgLayer);
  document.documentElement.style.setProperty('--bg-image', 'none');
  body?.classList.remove('has-wallpaper');
  clearBrightnessAdaptation();
  if (persist) Prefs.set('wallpaperUrl', '');
}

async function renderLocalMedia(blur, darken, token) {
  const blob = await getVideoBlob();
  if (token !== requestSeq) throw new Error('Wallpaper request was superseded');
  if (!blob) {
    clearWallpaper({ persist: false });
    return '';
  }
  revokeActiveBlob();
  const objUrl = URL.createObjectURL(blob);
  activeBlobUrl = objUrl;
  const { body, bgLayer } = getLayers();
  clearMediaChildren(bgLayer);
  setWallpaperAppearance(blur, darken);

  if (String(blob.type || '').startsWith('video/')) {
    document.documentElement.style.setProperty('--bg-image', 'none');
    const vid = document.createElement('video');
    vid.className = 'wallpaper-media wallpaper-media-video';
    vid.src = objUrl;
    vid.autoplay = true;
    vid.loop = true;
    vid.muted = true;
    vid.playsInline = true;
    bgLayer?.appendChild(vid);
    clearBrightnessAdaptation();
  } else {
    document.documentElement.style.setProperty('--bg-image', `url("${objUrl}")`);
    detectAndApplyBrightness(objUrl, darken);
  }
  body?.classList.add('has-wallpaper');
  return LOCAL_VIDEO_SENTINEL;
}

export async function setWallpaper(rawUrl, blur = 0, darken = 0.3, { persist = true } = {}) {
  const token = ++requestSeq;
  const input = String(rawUrl || '').trim();
  if (!input) {
    clearWallpaper({ persist });
    return '';
  }

  if (input === LOCAL_VIDEO_SENTINEL) {
    const res = await renderLocalMedia(blur, darken, token);
    if (persist && res) await Prefs.set('wallpaperUrl', LOCAL_VIDEO_SENTINEL);
    return res;
  }

  const safeUrl = sanitizeUrl(input);
  if (!isValidUrl(safeUrl)) throw new Error('请输入有效的壁纸链接');

  const { body, bgLayer } = getLayers();
  const ytId = extractYouTubeId(safeUrl);
  if (ytId) {
    revokeActiveBlob();
    clearMediaChildren(bgLayer);
    document.documentElement.style.setProperty('--bg-image', 'none');
    const wrap = document.createElement('div');
    wrap.className = 'youtube-wallpaper-container';
    const iframe = document.createElement('iframe');
    iframe.id = 'youtube-bg-iframe';
    iframe.src = `https://www.youtube.com/embed/${encodeURIComponent(ytId)}?autoplay=1&mute=1&controls=0&loop=1&playlist=${encodeURIComponent(ytId)}&playsinline=1`;
    iframe.allow = 'autoplay; encrypted-media';
    const mask = document.createElement('div');
    mask.className = 'acrylic-video-mask curtain-open';
    wrap.append(iframe, mask);
    bgLayer?.appendChild(wrap);
    setWallpaperAppearance(blur, darken);
    body?.classList.add('has-wallpaper');
    clearBrightnessAdaptation();
    if (persist) await Prefs.set('wallpaperUrl', safeUrl);
    return safeUrl;
  }

  if (/\.(mp4|webm)(\?.*)?$/i.test(safeUrl)) {
    revokeActiveBlob();
    clearMediaChildren(bgLayer);
    document.documentElement.style.setProperty('--bg-image', 'none');
    const vid = document.createElement('video');
    vid.className = 'wallpaper-media wallpaper-media-video';
    vid.src = safeUrl;
    vid.autoplay = true;
    vid.loop = true;
    vid.muted = true;
    vid.playsInline = true;
    bgLayer?.appendChild(vid);
    setWallpaperAppearance(blur, darken);
    body?.classList.add('has-wallpaper');
    clearBrightnessAdaptation();
    if (persist) await Prefs.set('wallpaperUrl', safeUrl);
    return safeUrl;
  }

  await preloadImage(safeUrl);
  if (token !== requestSeq) throw new Error('Wallpaper request was superseded');
  revokeActiveBlob();
  clearMediaChildren(bgLayer);
  document.documentElement.style.setProperty('--bg-image', `url("${safeUrl}")`);
  setWallpaperAppearance(blur, darken);
  body?.classList.add('has-wallpaper');
  detectAndApplyBrightness(safeUrl, darken);
  if (persist) await Prefs.set('wallpaperUrl', safeUrl);
  return safeUrl;
}

const DAILY_WP_KEY = '37nav_daily_wp_v1';
const DAILY_FALLBACK_POOL = [
  'https://images.unsplash.com/photo-1505118380757-91f5f5632de0?w=1920&q=80',
  'https://images.unsplash.com/photo-1506744038136-46273834b3fb?w=1920&q=80',
  'https://images.unsplash.com/photo-1470071459604-3b5ec3a7fe05?w=1920&q=80',
  'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?w=1920&q=80',
  'https://images.unsplash.com/photo-1519681393784-d120267933ba?w=1920&q=80',
  'https://images.unsplash.com/photo-1451187580459-43490279c0fa?w=1920&q=80',
  'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?w=1920&q=80',
  'https://images.unsplash.com/photo-1472214103451-9374bd1c798e?w=1920&q=80',
  'https://images.unsplash.com/photo-1501785888041-af3ef285b470?w=1920&q=80',
  'https://images.unsplash.com/photo-1493246507139-91e8fad9978e?w=1920&q=80',
  'https://images.unsplash.com/photo-1518173946687-a4c8892bbd9f?w=1920&q=80',
  'https://images.unsplash.com/photo-1439405326854-014607f694d7?w=1920&q=80',
];

function getTodayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function loadDailyWpState() {
  try {
    const raw = JSON.parse(localStorage.getItem(DAILY_WP_KEY) || '{}');
    return { enabled: Boolean(raw.enabled), lastDate: typeof raw.lastDate === 'string' ? raw.lastDate : '' };
  } catch {
    return { enabled: false, lastDate: '' };
  }
}

function saveDailyWpState(patch) {
  const next = { ...loadDailyWpState(), ...patch };
  try { localStorage.setItem(DAILY_WP_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  return next;
}

export function isDailyWallpaperEnabled() {
  return loadDailyWpState().enabled;
}

export function setDailyWallpaperEnabled(enabled) {
  return saveDailyWpState({ enabled: Boolean(enabled) });
}

async function fetchBingDailyUrl() {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), 3500);
  try {
    const res = await fetch('https://bing.biturl.top/?resolution=1920&format=json&index=0&mkt=zh-CN', { signal: ctrl.signal });
    if (!res.ok) return '';
    const data = await res.json();
    return typeof data?.url === 'string' && /^https?:\/\//i.test(data.url) ? data.url : '';
  } catch {
    return '';
  } finally {
    clearTimeout(timer);
  }
}

export async function applyDailyWallpaper(forceRandom = false) {
  const all = await Prefs.getAll();
  const blur = all.wallpaperBlur ?? 0;
  const darken = all.wallpaperDarken ?? 0.3;
  let targetUrl = '';

  if (!forceRandom) {
    targetUrl = await fetchBingDailyUrl();
  }
  if (!targetUrl) {
    const curBase = String(all.wallpaperUrl || '').split('?')[0];
    const pool = DAILY_FALLBACK_POOL.filter((u) => u.split('?')[0] !== curBase);
    const list = pool.length ? pool : DAILY_FALLBACK_POOL;
    const idx = forceRandom
      ? Math.floor(Math.random() * list.length)
      : (new Date().getDate() + new Date().getMonth() * 31) % list.length;
    targetUrl = list[idx];
  }

  const applied = await setWallpaper(targetUrl, blur, darken, { persist: true });
  saveDailyWpState({ lastDate: getTodayIso() });
  return applied;
}

export async function initBackground() {
  const all = await Prefs.getAll();
  setTheme(all.theme || 'carbon', { persist: false });
  document.documentElement.style.setProperty('--bg-grain-opacity', String(all.grainOpacity ?? 0.035));
  setWallpaperAppearance(all.wallpaperBlur ?? 0, all.wallpaperDarken ?? 0.3);

  if (all.wallpaperUrl) {
    try {
      await setWallpaper(all.wallpaperUrl, all.wallpaperBlur, all.wallpaperDarken, { persist: false });
    } catch {
      clearWallpaper({ persist: false });
    }
  }

  const daily = loadDailyWpState();
  if (daily.enabled && daily.lastDate !== getTodayIso()) {
    void applyDailyWallpaper(false).catch(() => {});
  }
}
