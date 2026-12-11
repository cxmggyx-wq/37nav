// 37°NAV — 通用基础工具函数
export function debounce(fn, waitMs = 200) {
  let timerId = 0;
  return (...args) => {
    clearTimeout(timerId);
    timerId = window.setTimeout(() => fn(...args), waitMs);
  };
}

export function generateId() {
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

export function formatTime(date, use24 = true) {
  const hRaw = date.getHours();
  const h = use24 ? hRaw : (hRaw % 12 || 12);
  const m = String(date.getMinutes()).padStart(2, '0');
  return `${String(h).padStart(2, '0')}:${m}`;
}

export function sanitizeUrl(raw) {
  const text = String(raw || '').trim();
  if (!text) return '';
  return /^https?:\/\//i.test(text) ? text : `https://${text}`;
}

export function isValidUrl(raw) {
  try {
    const u = new URL(raw);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isValidSearchUrl(raw) {
  if (!raw || /\s/.test(raw)) return false;
  try {
    const u = new URL(raw);
    return (u.protocol === 'http:' || u.protocol === 'https:') && u.hostname.includes('.');
  } catch {
    return false;
  }
}

export function getDomain(raw) {
  try {
    return new URL(raw).hostname;
  } catch {
    return '';
  }
}

export function getFriendlyName(raw) {
  const host = getDomain(sanitizeUrl(raw)).replace(/^www\./i, '');
  if (!host) return '';
  const seg = host.split('.')[0] || host;
  return seg.charAt(0).toUpperCase() + seg.slice(1);
}

export function getFaviconUrl(raw) {
  const safe = sanitizeUrl(raw);
  if (!getDomain(safe)) return '';
  return `https://t0.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=${encodeURIComponent(safe)}&size=128`;
}

export function getFaviconFallbackUrl(raw) {
  const host = getDomain(raw).replace(/^www\./i, '');
  return host ? `https://icon.horse/icon/${encodeURIComponent(host)}` : '';
}

export function truncate(str, maxLen = 20) {
  const chars = [...String(str || '')];
  return chars.length <= maxLen ? chars.join('') : `${chars.slice(0, maxLen).join('')}…`;
}

export function clamp(val, min, max) {
  return Math.min(max, Math.max(min, val));
}

export async function copyToClipboard(text) {
  try {
    await navigator.clipboard.writeText(String(text || ''));
    return true;
  } catch {
    return false;
  }
}

export function downloadTextFile(filename, content) {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

const UNSAFE_TAG_SELECTOR = 'script,iframe,object,embed,foreignobject,link,meta,base';

function sanitizeFragment(root) {
  root.querySelectorAll(UNSAFE_TAG_SELECTOR).forEach((el) => el.remove());
  root.querySelectorAll('*').forEach((el) => {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      const val = String(attr.value || '').trim().toLowerCase();
      if (name.startsWith('on')) {
        el.removeAttribute(attr.name);
      } else if ((name === 'href' || name === 'src' || name === 'xlink:href') && /^(javascript:|vbscript:|data:\s*text\/html)/i.test(val)) {
        el.removeAttribute(attr.name);
      }
    }
  });
}

export function safeInject(target, html) {
  if (!target) return;
  target.textContent = '';
  const tpl = document.createElement('template');
  tpl.innerHTML = String(html || '');
  sanitizeFragment(tpl.content);
  target.appendChild(tpl.content.cloneNode(true));
}