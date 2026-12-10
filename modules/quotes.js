import { Prefs } from './storage.js';
import { safeInject } from './utils.js';
import { toast } from './toast.js';
const SAYING_API_URL = 'https://uapis.cn/api/v1/saying';
const CACHE_KEY = 'acrylic_last_saying_v1';
const FALLBACK_SAYINGS = [
  '专注，本质上是决定要对哪些事情说不。',
  '简约，是减去显而易见的，留下真正有意义的。',
  '每天微小的进步，终将汇成惊人的蜕变。',
  '心静下来，灵感自会发声。',
  '挡在路上的障碍，终将成为前行的道路。',
  '慢即是顺，顺即是快。',
  '健全的灵魂，寄居在健全的精神和健全的肉体之上。',
];
const ICON_REFRESH = `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg>`;
const ICON_COPY = `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
const ICON_CHECK = `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>`;
const ICON_CLOSE = `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`;
let containerEl = null;
let quoteTextEl = null;
let refreshBtnEl = null;
let copyBtnEl = null;
let isEnabled = true;
let isLoading = false;
let currentText = '';
let fallbackIndex = 0;
function readCachedSaying() {
  try {
    const saved = localStorage.getItem(CACHE_KEY);
    return saved && saved.trim() ? saved.trim() : '';
  } catch {
    return '';
  }
}
function writeCachedSaying(text) {
  try {
    if (text) localStorage.setItem(CACHE_KEY, text);
  } catch {
  }
}
function nextFallbackSaying() {
  const text = FALLBACK_SAYINGS[fallbackIndex % FALLBACK_SAYINGS.length];
  fallbackIndex += 1;
  return text;
}
function renderQuote() {
  if (!containerEl) return;
  containerEl.hidden = !isEnabled;
  if (!isEnabled) return;
  if (quoteTextEl) {
    const raw = (currentText || nextFallbackSaying()).replace(/^[“”"「」]+|[“”"「」]+$/g, '').trim();
    quoteTextEl.textContent = `“${raw}”`;
  }
}
async function fetchSaying({ silent = false } = {}) {
  if (isLoading) return;
  isLoading = true;
  if (refreshBtnEl) {
    refreshBtnEl.classList.add('is-spinning');
    refreshBtnEl.disabled = true;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6500);
  try {
    const res = await fetch(SAYING_API_URL, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const contentType = res.headers.get('content-type') || '';
    let text = '';
    if (contentType.includes('application/json')) {
      const data = await res.json();
      text = (data?.text || data?.saying || data?.hitokoto || data?.content || '').trim();
    } else {
      text = (await res.text()).trim();
    }
    if (!text) throw new Error('Empty saying');
    currentText = text;
    writeCachedSaying(text);
    renderQuote();
  } catch {
    if (!currentText) {
      currentText = readCachedSaying() || nextFallbackSaying();
      renderQuote();
    } else if (!silent) {
      currentText = nextFallbackSaying();
      renderQuote();
      toast.error('一言接口暂不可用，已切换本地语录');
    }
  } finally {
    clearTimeout(timer);
    isLoading = false;
    if (refreshBtnEl) {
      refreshBtnEl.classList.remove('is-spinning');
      refreshBtnEl.disabled = false;
    }
  }
}
async function copyCurrentSaying() {
  const text = (currentText || quoteTextEl?.textContent || '').trim();
  if (!text) return;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    toast.success('已复制每日一言');
    if (copyBtnEl) {
      safeInject(copyBtnEl, ICON_CHECK);
      copyBtnEl.classList.add('is-copied');
      setTimeout(() => {
        if (!copyBtnEl) return;
        safeInject(copyBtnEl, ICON_COPY);
        copyBtnEl.classList.remove('is-copied');
      }, 1400);
    }
  } catch {
    toast.error('复制失败，请检查剪贴板权限');
  }
}
export async function initQuotes() {
  containerEl = document.getElementById('quote-zone');
  if (!containerEl) return;
  const showQuotes = await Prefs.get('showQuotes');
  isEnabled = showQuotes !== false;
  currentText = readCachedSaying() || FALLBACK_SAYINGS[Math.floor(Date.now() / 86400000) % FALLBACK_SAYINGS.length];
  containerEl.textContent = '';
  const card = document.createElement('div');
  card.className = 'quote-card';
  quoteTextEl = document.createElement('p');
  quoteTextEl.className = 'quote-text';
  quoteTextEl.title = '每日一言';
  const controls = document.createElement('div');
  controls.className = 'quote-controls';
  refreshBtnEl = document.createElement('button');
  refreshBtnEl.type = 'button';
  refreshBtnEl.className = 'quote-ctrl-btn quote-btn-refresh';
  refreshBtnEl.title = '刷新一言';
  refreshBtnEl.setAttribute('aria-label', '刷新每日一言');
  safeInject(refreshBtnEl, ICON_REFRESH);
  refreshBtnEl.addEventListener('click', (e) => {
    e.stopPropagation();
    fetchSaying({ silent: false });
  });
  copyBtnEl = document.createElement('button');
  copyBtnEl.type = 'button';
  copyBtnEl.className = 'quote-ctrl-btn quote-btn-copy';
  copyBtnEl.title = '复制一言';
  copyBtnEl.setAttribute('aria-label', '复制每日一言');
  safeInject(copyBtnEl, ICON_COPY);
  copyBtnEl.addEventListener('click', (e) => {
    e.stopPropagation();
    copyCurrentSaying();
  });
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'quote-ctrl-btn quote-btn-close';
  closeBtn.title = '关闭每日一言';
  closeBtn.setAttribute('aria-label', '关闭每日一言');
  safeInject(closeBtn, ICON_CLOSE);
  closeBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    isEnabled = false;
    renderQuote();
    await Prefs.set('showQuotes', false);
    toast.success('已隐藏每日一言，可在「偏好设置 → 桌面组件」中重新开启');
  });
  controls.append(refreshBtnEl, copyBtnEl, closeBtn);
  card.append(quoteTextEl, controls);
  containerEl.appendChild(card);
  renderQuote();
  if (isEnabled) {
    fetchSaying({ silent: true });
  }
  Prefs.onChange((changes) => {
    if ('showQuotes' in changes) {
      const wasEnabled = isEnabled;
      isEnabled = changes.showQuotes !== false;
      renderQuote();
      if (isEnabled && !wasEnabled) {
        fetchSaying({ silent: true });
      }
    }
  });
}
