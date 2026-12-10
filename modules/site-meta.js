import {
  getOriginCacheKey,
  getCustomIconCacheKey,
  getCachedIcon,
  putCachedIcon,
  isNegativelyCached,
  markNegativeCache,
} from './icon-cache.js';
const REQUEST_TIMEOUT_MS = 4500;
const ORIGIN_SOFT_TIMEOUT_MS = 2000;
const MAX_DOC_BYTES = 512 * 1024;    // 512KB HTML / Manifest
const MAX_HEAD_BYTES = 128 * 1024;   // 128KB <head> slice
const MAX_ICON_BYTES = 1024 * 1024;  // 1MB single icon
const GENERIC_TITLE_SEGMENTS = new Set([
  '登录', '注册', '首页', '主页', '404', '错误', '欢迎', '官网首页',
  'sign in', 'signin', 'sign up', 'signup', 'login', 'log in',
  'register', 'home', 'homepage', 'welcome', 'index', 'error', 'not found',
]);
const DOMAIN_BRAND_ALIASES = {
  bilibili: ['哔哩哔哩', 'b站', 'bilibili'],
  zhihu: ['知乎', 'zhihu'],
  weibo: ['微博', 'weibo'],
  douyin: ['抖音', 'douyin'],
  xiaohongshu: ['小红书', 'xiaohongshu'],
  taobao: ['淘宝', 'taobao'],
  tmall: ['天猫', 'tmall'],
  jd: ['京东', 'jd'],
  baidu: ['百度', 'baidu'],
  qq: ['腾讯', 'qq'],
  wechat: ['微信', 'wechat'],
  weixin: ['微信', 'weixin'],
  '163': ['网易', '163'],
  youku: ['优酷', 'youku'],
  iqiyi: ['爱奇艺', 'iqiyi'],
  github: ['github'],
  youtube: ['youtube'],
  google: ['google', '谷歌'],
  chatgpt: ['chatgpt', 'openai'],
  openai: ['openai', 'chatgpt'],
  deepseek: ['deepseek', '深度求索'],
  figma: ['figma'],
  notion: ['notion'],
  cloudflare: ['cloudflare'],
};
const KNOWN_PLACEHOLDER_SIZES = new Set([726, 1150, 1406]);
const SOURCE_BASE_SCORE = {
  'html-icon': 58,
  'manifest': 56,
  'apple-touch': 54,
  'appstore-cn': 52,
  'appstore-us': 50,
  'simpleicons': 44,
  'browser-favicon': 36,
  'iconhorse': 34,
  'unavatar': 32,
  'favicon-im': 30,
  'root-path': 28,
  'vemetric': 26,
  'bitwarden': 26,
  'iowen': 25,
  'google': 24,
  'yandex': 22,
  'duckduckgo': 18,
  'og-image': 14,
};
export const SOURCE_LABELS = {
  'html-icon': '官网图标',
  'manifest': 'PWA清单',
  'apple-touch': 'Apple图标',
  'appstore-cn': 'AppStore国区',
  'appstore-us': 'AppStore美区',
  'simpleicons': '矢量品牌',
  'browser-favicon': '浏览器缓存',
  'iconhorse': 'IconHorse',
  'unavatar': 'Unavatar',
  'favicon-im': 'Favicon.im',
  'root-path': '站点根路径',
  'vemetric': 'Vemetric',
  'bitwarden': 'Bitwarden',
  'iowen': 'iOwen国内',
  'google': 'Google',
  'yandex': 'Yandex',
  'duckduckgo': 'DuckDuckGo',
  'og-image': 'OG封面',
};
const SIMPLE_ICON_SLUG_MAP = {
  x: 'x',
  twitter: 'x',
  github: 'github',
  gitlab: 'gitlab',
  youtube: 'youtube',
  bilibili: 'bilibili',
  zhihu: 'zhihu',
  weibo: 'sinaweibo',
  douyin: 'tiktok',
  tiktok: 'tiktok',
  xiaohongshu: 'xiaohongshu',
  taobao: 'taobao',
  jd: 'jd',
  baidu: 'baidu',
  qq: 'tencentqq',
  wechat: 'wechat',
  weixin: 'wechat',
  google: 'google',
  gmail: 'gmail',
  openai: 'openai',
  chatgpt: 'openai',
  claude: 'anthropic',
  anthropic: 'anthropic',
  gemini: 'googlegemini',
  perplexity: 'perplexity',
  deepseek: 'deepseek',
  huggingface: 'huggingface',
  figma: 'figma',
  notion: 'notion',
  cloudflare: 'cloudflare',
  vercel: 'vercel',
  supabase: 'supabase',
  netlify: 'netlify',
  discord: 'discord',
  spotify: 'spotify',
  reddit: 'reddit',
  telegram: 'telegram',
  netflix: 'netflix',
  steam: 'steam',
  twitch: 'twitch',
  slack: 'slack',
  linear: 'linear',
  obsidian: 'obsidian',
  leetcode: 'leetcode',
  stackoverflow: 'stackoverflow',
  docker: 'docker',
  npmjs: 'npm',
  mdn: 'mdnwebdocs',
  apple: 'apple',
  microsoft: 'microsoft',
  bing: 'microsoftbing',
  amazon: 'amazon',
  wikipedia: 'wikipedia',
  linkedin: 'linkedin',
  instagram: 'instagram',
  facebook: 'facebook',
  pinterest: 'pinterest',
  dribbble: 'dribbble',
  behance: 'behance',
  codepen: 'codepen',
  medium: 'medium',
  substack: 'substack',
  dropbox: 'dropbox',
  trello: 'trello',
  jira: 'jira',
  canva: 'canva',
  miro: 'miro',
  feishu: 'lark',
  larksuite: 'lark',
  dingtalk: 'dingtalk',
  yuque: 'yuque',
  juejin: 'juejin',
  csdn: 'csdn',
  gitee: 'gitee',
  aliyun: 'alibabacloud',
  alibabacloud: 'alibabacloud',
};
const inFlightDiscoverMap = new Map(); // cacheKey -> Promise
export function isAllowedHttpUrl(rawUrl, allowExtensionFavicon = false) {
  try {
    const u = new URL(rawUrl);
    if (u.protocol === 'http:' || u.protocol === 'https:') return true;
    if (allowExtensionFavicon && u.protocol === 'chrome-extension:' && u.pathname.startsWith('/_favicon/')) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}
export function extractRootDomainLabel(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/^www\./, '');
  const parts = host.split('.').filter(Boolean);
  if (parts.length <= 1) return host;
  const twoPartTlds = new Set(['com.cn', 'net.cn', 'org.cn', 'gov.cn', 'edu.cn', 'co.uk', 'co.jp', 'com.hk', 'com.tw']);
  const lastTwo = parts.slice(-2).join('.');
  if (parts.length >= 3 && twoPartTlds.has(lastTwo)) {
    return parts[parts.length - 3];
  }
  return parts[parts.length - 2];
}
export function extractRootDomain(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/^www\./, '');
  const parts = host.split('.').filter(Boolean);
  if (parts.length <= 2) return host;
  const twoPartTlds = new Set(['com.cn', 'net.cn', 'org.cn', 'gov.cn', 'edu.cn', 'co.uk', 'co.jp', 'com.hk', 'com.tw']);
  const lastTwo = parts.slice(-2).join('.');
  if (parts.length >= 3 && twoPartTlds.has(lastTwo)) {
    return parts.slice(-3).join('.');
  }
  return lastTwo;
}
export function getVisualWidth(str) {
  let width = 0;
  for (const ch of String(str || '')) {
    const code = ch.codePointAt(0) || 0;
    const isWide =
      (code >= 0x1100 && code <= 0x115f) ||
      (code >= 0x2e80 && code <= 0xa4cf && code !== 0x303f) ||
      (code >= 0xac00 && code <= 0xd7a3) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xfe10 && code <= 0xfe19) ||
      (code >= 0xfe30 && code <= 0xfe6f) ||
      (code >= 0xff00 && code <= 0xff60) ||
      (code >= 0xffe0 && code <= 0xffe6) ||
      code >= 0x20000;
    width += isWide ? 2 : 1;
  }
  return width;
}
export function truncateByVisualWidth(str, maxWidth = 24) {
  const clean = String(str || '').trim();
  if (!clean) return '';
  if (getVisualWidth(clean) <= maxWidth) return clean;
  let acc = 0;
  let out = '';
  for (const ch of clean) {
    const w = getVisualWidth(ch);
    if (acc + w > maxWidth - 1) break;
    out += ch;
    acc += w;
  }
  return out ? `${out}…` : clean.slice(0, 1);
}
export function clampFormTitle(str, maxChars = 64) {
  return String(str || '').replace(/\s+/g, ' ').trim().slice(0, maxChars);
}
export function getTwoGraphemes(str) {
  const clean = String(str || '').trim();
  if (!clean) return '?';
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    const list = [...seg.segment(clean)].map((s) => s.segment);
    return list.slice(0, 2).join('').toUpperCase();
  }
  return [...clean].slice(0, 2).join('').toUpperCase();
}
export function fallbackTitleFromUrl(rawUrl) {
  const text = String(rawUrl || '').trim();
  if (!text) return '';
  try {
    const u = new URL(text);
    const host = u.hostname.replace(/^www\./i, '');
    if (!host) return text;
    const primary = host.split('.')[0] || host;
    return primary.charAt(0).toUpperCase() + primary.slice(1);
  } catch {
    return text;
  }
}
async function fetchWithLimit(url, { timeoutMs = REQUEST_TIMEOUT_MS, maxBytes = MAX_DOC_BYTES, headers = {} } = {}) {
  if (!isAllowedHttpUrl(url, true)) throw new Error('Disallowed URL protocol');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      credentials: 'omit',
      headers,
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const contentLength = Number(res.headers.get('content-length') || 0);
    if (contentLength > maxBytes) throw new Error('Payload exceeds limit');
    const reader = res.body?.getReader?.();
    if (!reader) {
      const buf = await res.arrayBuffer();
      if (buf.byteLength > maxBytes) throw new Error('Payload exceeds limit');
      return { res, buffer: buf };
    }
    const chunks = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        try { reader.cancel(); } catch { /* ignore */ }
        throw new Error('Payload exceeds limit');
      }
      chunks.push(value);
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.byteLength;
    }
    return { res, buffer: merged.buffer };
  } finally {
    clearTimeout(timer);
  }
}
export function sanitizeHtmlHead(rawHtml) {
  const str = String(rawHtml || '');
  const headMatch = str.match(/<head\b[^>]*>[\s\S]*?<\/head>/i);
  let slice = headMatch ? headMatch[0] : str.slice(0, MAX_HEAD_BYTES);
  if (slice.length > MAX_HEAD_BYTES) slice = slice.slice(0, MAX_HEAD_BYTES);
  slice = slice
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript|template|iframe|svg)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript\s*:/gi, '');
  return slice;
}
export function cleanSiteTitle(rawTitle, { hostname = '', ogSiteName = '' } = {}) {
  const normalized = String(rawTitle || '').replace(/\s+/g, ' ').trim();
  if (!normalized) return '';
  const ogClean = String(ogSiteName || '').replace(/\s+/g, ' ').trim();
  const rootLabel = extractRootDomainLabel(hostname);
  const aliases = [rootLabel, ...(DOMAIN_BRAND_ALIASES[rootLabel] || [])]
    .filter((k) => k && k.length >= 2)
    .map((k) => k.toLowerCase());
  const parts = normalized
    .split(/\s*(?:::|[–—|｜·]|(?:\s[-_:]\s)|：)\s*/g)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  const validParts = parts.filter((seg) => !GENERIC_TITLE_SEGMENTS.has(seg.toLowerCase()));
  const rangedParts = validParts.filter((seg) => seg.length >= 2 && seg.length <= 28);
  if (rangedParts.length > 1) {
    const domainHit = rangedParts.find((seg) => {
      const low = seg.toLowerCase();
      if (ogClean && (low === ogClean.toLowerCase() || low.includes(ogClean.toLowerCase()) || ogClean.toLowerCase().includes(low))) {
        return true;
      }
      return aliases.some((kw) => low.includes(kw));
    });
    if (domainHit) return clampFormTitle(domainHit);
    const first = parts[0];
    if (first && !GENERIC_TITLE_SEGMENTS.has(first.toLowerCase()) && first.length >= 2 && first.length <= 28) {
      return clampFormTitle(first);
    }
    const shortest = [...rangedParts].sort((a, b) => a.length - b.length)[0];
    if (shortest) return clampFormTitle(shortest);
  } else if (rangedParts.length === 1) {
    return clampFormTitle(rangedParts[0]);
  }
  return clampFormTitle(normalized);
}
export function extractTitleFromHeadDoc(doc, pageUrl) {
  const hostname = (() => { try { return new URL(pageUrl).hostname; } catch { return ''; } })();
  const readMeta = (selector) => {
    const val = doc.querySelector(selector)?.getAttribute('content')?.replace(/\s+/g, ' ').trim() || '';
    return val.length >= 1 && val.length <= 48 ? val : '';
  };
  const ogSiteName = readMeta('meta[property="og:site_name"]');
  const appName = readMeta('meta[name="application-name"]');
  const appleTitle = readMeta('meta[name="apple-mobile-web-app-title"]');
  const ogTitle = readMeta('meta[property="og:title"]');
  const titleElText = doc.querySelector('title')?.textContent?.replace(/\s+/g, ' ').trim() || '';
  if (ogSiteName) return { title: cleanSiteTitle(ogSiteName, { hostname, ogSiteName }), ogSiteName };
  if (appName) return { title: cleanSiteTitle(appName, { hostname, ogSiteName }), ogSiteName: appName };
  if (appleTitle) return { title: cleanSiteTitle(appleTitle, { hostname, ogSiteName }), ogSiteName: appleTitle };
  const raw = ogTitle || titleElText;
  if (raw) {
    return { title: cleanSiteTitle(raw, { hostname, ogSiteName }), ogSiteName };
  }
  return { title: fallbackTitleFromUrl(pageUrl), ogSiteName: '' };
}
export function extractLargestIcoFrame(arrayBuffer) {
  try {
    const view = new DataView(arrayBuffer);
    if (arrayBuffer.byteLength < 22) return null;
    const reserved = view.getUint16(0, true);
    const type = view.getUint16(2, true);
    const count = view.getUint16(4, true);
    if (reserved !== 0 || type !== 1 || count < 1 || count > 64) return null;
    let best = null;
    for (let i = 0; i < count; i++) {
      const entryOff = 6 + i * 16;
      if (entryOff + 16 > arrayBuffer.byteLength) break;
      const w = view.getUint8(entryOff) || 256;
      const h = view.getUint8(entryOff + 1) || 256;
      const bpp = view.getUint16(entryOff + 6, true);
      const size = view.getUint32(entryOff + 8, true);
      const imgOffset = view.getUint32(entryOff + 12, true);
      if (size === 0 || imgOffset + size > arrayBuffer.byteLength) continue;
      const bytes = new Uint8Array(arrayBuffer, imgOffset, size);
      const isPng = size >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
      const area = w * h;
      const score = area * 10 + (isPng ? 50000 : 0) + bpp;
      if (!best || score > best.score) {
        best = { w, h, size, imgOffset, isPng, score, entryBytes: new Uint8Array(arrayBuffer, entryOff, 16) };
      }
    }
    if (!best) return null;
    if (best.isPng) {
      const pngBytes = arrayBuffer.slice(best.imgOffset, best.imgOffset + best.size);
      return { blob: new Blob([pngBytes], { type: 'image/png' }), format: 'png', widthHint: best.w, heightHint: best.h };
    }
    const out = new Uint8Array(6 + 16 + best.size);
    const outView = new DataView(out.buffer);
    outView.setUint16(0, 0, true);
    outView.setUint16(2, 1, true);
    outView.setUint16(4, 1, true);
    out.set(best.entryBytes, 6);
    outView.setUint32(6 + 12, 22, true); // new image offset = 22
    out.set(new Uint8Array(arrayBuffer, best.imgOffset, best.size), 22);
    return { blob: new Blob([out.buffer], { type: 'image/x-icon' }), format: 'ico', widthHint: best.w, heightHint: best.h };
  } catch {
    return null;
  }
}
function detectFormat(contentType, url, buffer) {
  const ct = String(contentType || '').toLowerCase();
  const lowUrl = String(url || '').toLowerCase();
  if (ct.includes('svg') || lowUrl.endsWith('.svg')) return 'svg';
  if (ct.includes('webp') || lowUrl.endsWith('.webp')) return 'webp';
  if (ct.includes('icon') || ct.includes('ico') || lowUrl.endsWith('.ico')) return 'ico';
  if (buffer && buffer.byteLength >= 4) {
    const u8 = new Uint8Array(buffer, 0, 4);
    if (u8[0] === 0x00 && u8[1] === 0x00 && u8[2] === 0x01 && u8[3] === 0x00) return 'ico';
    if (u8[0] === 0x89 && u8[1] === 0x50 && u8[2] === 0x4e && u8[3] === 0x47) return 'png';
  }
  return 'png';
}
const THIRD_PARTY_PLACEHOLDER_SOURCES = new Set([
  'google', 'duckduckgo', 'vemetric', 'iconhorse', 'favicon-im', 'bitwarden', 'iowen', 'yandex', 'unavatar',
]);
function isLikelyPlaceholder(sourceKind, byteLength, width, height, pixelStats) {
  if (!THIRD_PARTY_PLACEHOLDER_SOURCES.has(sourceKind)) {
    return false;
  }
  if (byteLength > 0 && KNOWN_PLACEHOLDER_SIZES.has(byteLength) && width <= 32 && height <= 32) {
    return true;
  }
  if (sourceKind === 'google' && width <= 16 && height <= 16) {
    return true;
  }
  if (pixelStats && pixelStats.uniqueColors <= 3 && width <= 32 && pixelStats.avgSaturation < 0.05) {
    return true;
  }
  return false;
}
async function inspectImageVisuals(blobOrUrl, { isSvg = false, purpose = '', useCors = true } = {}) {
  const isBlob = blobOrUrl instanceof Blob;
  const imgUrl = isBlob ? URL.createObjectURL(blobOrUrl) : blobOrUrl;
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      if (!isBlob && useCors) el.crossOrigin = 'anonymous';
      const timer = setTimeout(() => reject(new Error('Image decode timeout')), 3500);
      el.onload = () => { clearTimeout(timer); resolve(el); };
      el.onerror = () => { clearTimeout(timer); reject(new Error('Image decode failed')); };
      el.src = imgUrl;
    });
    const width = img.naturalWidth || (isSvg ? 512 : 0);
    const height = img.naturalHeight || (isSvg ? 512 : 0);
    if (!isSvg && (width < 32 || height < 32)) {
      return { valid: false, width, height };
    }
    let isMonochromeExtreme = null;
    let isMaskable = false;
    let isFullBleed = false;
    let pixelStats = null;
    try {
      const sampleSize = 32;
      const canvas = document.createElement('canvas');
      canvas.width = sampleSize;
      canvas.height = sampleSize;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        ctx.drawImage(img, 0, 0, sampleSize, sampleSize);
        const data = ctx.getImageData(0, 0, sampleSize, sampleSize).data;
        let opaqueCount = 0;
        let transparentCount = 0;
        let lumSum = 0;
        let satSum = 0;
        let borderUniformCount = 0;
        let borderOpaqueCount = 0;
        let borderWhiteCount = 0;
        let borderTotal = 0;
        const colorBuckets = new Set();
        for (let y = 0; y < sampleSize; y++) {
          for (let x = 0; x < sampleSize; x++) {
            const idx = (y * sampleSize + x) * 4;
            const r = data[idx];
            const g = data[idx + 1];
            const b = data[idx + 2];
            const a = data[idx + 3];
            const isBorder = x < 3 || y < 3 || x >= sampleSize - 3 || y >= sampleSize - 3;
            if (isBorder) {
              borderTotal += 1;
              if (a >= 200) {
                borderOpaqueCount += 1;
                if (r >= 238 && g >= 238 && b >= 238) borderWhiteCount += 1;
              }
              if (a < 25 || (Math.abs(r - data[0]) + Math.abs(g - data[1]) + Math.abs(b - data[2]) < 18)) {
                borderUniformCount += 1;
              }
            }
            if (a < 32) {
              transparentCount += 1;
              continue;
            }
            opaqueCount += 1;
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;
            lumSum += lum;
            const maxC = Math.max(r, g, b);
            const minC = Math.min(r, g, b);
            satSum += maxC > 0 ? (maxC - minC) / maxC : 0;
            colorBuckets.add(`${r >> 5},${g >> 5},${b >> 5}`);
          }
        }
        if (opaqueCount > 0) {
          const avgLum = lumSum / opaqueCount;
          const avgSat = satSum / opaqueCount;
          const hasTransparency = transparentCount > (sampleSize * sampleSize * 0.12);
          if (hasTransparency && avgSat < 0.14) {
            if (avgLum < 45) isMonochromeExtreme = 'dark';
            else if (avgLum > 218) isMonochromeExtreme = 'light';
          }
          pixelStats = { avgLum, avgSat, uniqueColors: colorBuckets.size };
        }
        if (borderTotal > 0 && (borderOpaqueCount / borderTotal) >= 0.7 && (borderWhiteCount / borderTotal) < 0.65) {
          isFullBleed = true;
        }
        if (String(purpose || '').toLowerCase().includes('maskable') && borderTotal > 0) {
          isMaskable = (borderUniformCount / borderTotal) > 0.78;
        }
      }
    } catch {
    }
    return { valid: true, width, height, isMonochromeExtreme, isMaskable, isFullBleed, pixelStats };
  } finally {
    if (isBlob) {
      try { URL.revokeObjectURL(imgUrl); } catch { /* ignore */ }
    }
  }
}
export function scoreIconCandidate({ sourceKind, format, purpose = '', width = 0, height = 0 }) {
  const sourceScore = SOURCE_BASE_SCORE[sourceKind] ?? 14;
  let formatScore = 6;
  if (format === 'svg') formatScore = 18;
  else if (format === 'png' || format === 'webp') formatScore = 12;
  else if (format === 'ico') formatScore = 6;
  const pLow = String(purpose || '').toLowerCase().trim();
  const purposeScore = (!pLow || pLow.includes('any')) ? 5 : 2;
  const maxDim = Math.max(Number(width) || 0, Number(height) || 0);
  let pixelScore = -10;
  if (format === 'svg' || maxDim >= 256) pixelScore = 35;
  else if (maxDim >= 128) pixelScore = 28;
  else if (maxDim >= 64) pixelScore = 18;
  else if (maxDim >= 32) pixelScore = 8;
  let aspectPenalty = 0;
  if (format !== 'svg' && width > 0 && height > 0) {
    const ratio = Math.max(width / height, height / width);
    if (ratio > 1.6) aspectPenalty = -22;
  }
  return sourceScore + formatScore + purposeScore + pixelScore + aspectPenalty;
}
function parseSizesHint(sizesAttr, defaultHint = 64) {
  if (!sizesAttr) return defaultHint;
  const s = String(sizesAttr).toLowerCase().trim();
  if (s === 'any') return 512;
  let max = 0;
  for (const token of s.split(/\s+/)) {
    const m = token.match(/^(\d+)x(\d+)$/);
    if (m) max = Math.max(max, Number(m[1]), Number(m[2]));
  }
  return max || defaultHint;
}
function collectHtmlCandidates(doc, pageUrl) {
  const candidates = [];
  const manifestUrls = [];
  doc.querySelectorAll('link[href]').forEach((link) => {
    const rel = String(link.getAttribute('rel') || '').toLowerCase();
    const rawHref = link.getAttribute('href');
    if (!rawHref) return;
    let absUrl = '';
    try { absUrl = new URL(rawHref, pageUrl).href; } catch { return; }
    if (!isAllowedHttpUrl(absUrl)) return;
    if (rel.split(/\s+/).includes('manifest')) {
      if (manifestUrls.length < 2 && !manifestUrls.includes(absUrl)) {
        manifestUrls.push(absUrl);
      }
      return;
    }
    const media = link.getAttribute('media') || '';
    const type = String(link.getAttribute('type') || '').toLowerCase();
    const sizes = link.getAttribute('sizes') || '';
    const isSvg = type.includes('svg') || absUrl.toLowerCase().endsWith('.svg');
    if (rel.includes('apple-touch-icon')) {
      candidates.push({
        url: absUrl,
        sourceKind: 'apple-touch',
        sizeHint: parseSizesHint(sizes, 180),
        media,
        purpose: 'any',
      });
    } else if (rel.includes('fluid-icon') || rel.includes('icon')) {
      candidates.push({
        url: absUrl,
        sourceKind: 'html-icon',
        sizeHint: isSvg ? 512 : parseSizesHint(sizes, 64),
        media,
        purpose: 'any',
      });
    }
  });
  const ogImg = doc.querySelector('meta[property="og:image"]')?.getAttribute('content');
  if (ogImg) {
    try {
      const absOg = new URL(ogImg, pageUrl).href;
      if (isAllowedHttpUrl(absOg)) {
        candidates.push({
          url: absOg,
          sourceKind: 'og-image',
          sizeHint: 128,
          media: '',
          purpose: 'any',
        });
      }
    } catch { /* ignore */ }
  }
  return { candidates, manifestUrls };
}
async function fetchManifestCandidates(manifestUrls) {
  const out = [];
  await Promise.all(manifestUrls.slice(0, 2).map(async (mUrl) => {
    try {
      const { buffer } = await fetchWithLimit(mUrl, { timeoutMs: ORIGIN_SOFT_TIMEOUT_MS, maxBytes: MAX_DOC_BYTES });
      const text = new TextDecoder('utf-8').decode(buffer);
      const manifest = JSON.parse(text);
      if (!Array.isArray(manifest?.icons)) return;
      for (const ic of manifest.icons) {
        if (!ic?.src) continue;
        const purpose = String(ic.purpose || 'any').toLowerCase();
        if (purpose.includes('monochrome')) continue;
        let absUrl = '';
        try { absUrl = new URL(ic.src, mUrl).href; } catch { continue; }
        if (!isAllowedHttpUrl(absUrl)) continue;
        const isSvg = String(ic.type || '').includes('svg') || absUrl.toLowerCase().endsWith('.svg');
        out.push({
          url: absUrl,
          sourceKind: 'manifest',
          sizeHint: isSvg ? 512 : parseSizesHint(ic.sizes, 192),
          purpose,
          media: '',
        });
      }
    } catch {
    }
  }));
  return out;
}
function buildRootPathCandidates(origin) {
  return [
    { url: `${origin}/apple-touch-icon.png`, sourceKind: 'apple-touch', sizeHint: 180, purpose: 'any' },
    { url: `${origin}/apple-touch-icon-precomposed.png`, sourceKind: 'apple-touch', sizeHint: 180, purpose: 'any' },
    { url: `${origin}/favicon.svg`, sourceKind: 'root-path', sizeHint: 512, purpose: 'any' },
    { url: `${origin}/favicon.png`, sourceKind: 'root-path', sizeHint: 128, purpose: 'any' },
    { url: `${origin}/favicon.ico`, sourceKind: 'root-path', sizeHint: 64, purpose: 'any' },
  ];
}
function buildBrowserFaviconCandidates(pageUrl) {
  if (typeof chrome === 'undefined' || !chrome?.runtime?.id || chrome.runtime.id.length !== 32) {
    return [];
  }
  const id = chrome.runtime.id;
  const enc = encodeURIComponent(pageUrl);
  return [
    { url: `chrome-extension://${id}/_favicon/?pageUrl=${enc}&size=128`, sourceKind: 'browser-favicon', sizeHint: 128, purpose: 'any' },
    { url: `chrome-extension://${id}/_favicon/?pageUrl=${enc}&size=64`, sourceKind: 'browser-favicon', sizeHint: 64, purpose: 'any' },
  ];
}
async function fetchAppStoreCandidates(pageUrl, brandKeyword) {
  const out = [];
  let targetRoot = '';
  let targetLabel = '';
  try {
    const u = new URL(pageUrl);
    targetRoot = extractRootDomain(u.hostname);
    targetLabel = extractRootDomainLabel(u.hostname);
  } catch {
    return out;
  }
  const term = (brandKeyword && brandKeyword.length >= 2 && brandKeyword.length <= 24)
    ? brandKeyword
    : targetLabel;
  if (!term || term.length < 2) return out;
  const countries = [
    { code: 'cn', sourceKind: 'appstore-cn' },
    { code: 'us', sourceKind: 'appstore-us' },
  ];
  await Promise.all(countries.map(async ({ code, sourceKind }) => {
    try {
      const apiUrl = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&country=${code}&entity=software&limit=5`;
      const { buffer } = await fetchWithLimit(apiUrl, { timeoutMs: REQUEST_TIMEOUT_MS, maxBytes: MAX_DOC_BYTES });
      const data = JSON.parse(new TextDecoder('utf-8').decode(buffer));
      const results = Array.isArray(data?.results) ? data.results : [];
      const matched = [];
      for (const app of results) {
        const iconUrl = app.artworkUrl512 || app.artworkUrl100;
        if (!iconUrl || !isAllowedHttpUrl(iconUrl)) continue;
        let domainMatched = false;
        let hasOtherDomain = false;
        if (app.sellerUrl) {
          try {
            const sellerRoot = extractRootDomain(new URL(app.sellerUrl).hostname);
            domainMatched = sellerRoot === targetRoot;
            hasOtherDomain = Boolean(sellerRoot && !domainMatched);
          } catch { /* ignore */ }
        }
        const trackLow = String(app.trackName || '').toLowerCase().trim();
        const termLow = term.toLowerCase().trim();
        const exactName = trackLow === termLow || trackLow.startsWith(`${termLow} `) || trackLow.startsWith(`${termLow}-`) || trackLow.startsWith(`${termLow}:`) || trackLow.startsWith(`${termLow}：`);
        if (!domainMatched && (hasOtherDomain || !exactName)) continue;
        matched.push({
          url: iconUrl.replace(/100x100bb/i, '256x256bb'),
          sourceKind,
          sizeHint: 256,
          purpose: 'any',
          appName: app.trackName || '',
          domainMatched,
        });
      }
      matched.sort((a, b) => Number(b.domainMatched) - Number(a.domainMatched));
      if (matched[0]) out.push(matched[0]);
    } catch {
    }
  }));
  return out;
}
function buildThirdPartyCandidates(pageUrl) {
  let hostname = '';
  try { hostname = new URL(pageUrl).hostname.toLowerCase(); } catch { return []; }
  const rootDomain = extractRootDomain(hostname);
  const rootLabel = extractRootDomainLabel(hostname);
  const encHost = encodeURIComponent(hostname);
  const list = [];
  const slug = SIMPLE_ICON_SLUG_MAP[rootLabel] || SIMPLE_ICON_SLUG_MAP[hostname.split('.')[0]];
  if (slug) {
    list.push({
      url: `https://cdn.simpleicons.org/${encodeURIComponent(slug)}`,
      sourceKind: 'simpleicons',
      sizeHint: 512,
      purpose: 'any',
    });
  }
  list.push(
    { url: `https://icon.horse/icon/${encHost}`, sourceKind: 'iconhorse', sizeHint: 256, purpose: 'any' },
    { url: `https://unavatar.io/${encHost}?fallback=false`, sourceKind: 'unavatar', sizeHint: 256, purpose: 'any' },
    { url: `https://favicon.im/${encHost}?larger=true`, sourceKind: 'favicon-im', sizeHint: 256, purpose: 'any' },
    { url: `https://favicon.vemetric.com/${encHost}?size=256`, sourceKind: 'vemetric', sizeHint: 256, purpose: 'any' },
    { url: `https://icons.bitwarden.net/${encHost}/icon.png`, sourceKind: 'bitwarden', sizeHint: 128, purpose: 'any' },
    { url: `https://api.iowen.cn/favicon/${encHost}.png`, sourceKind: 'iowen', sizeHint: 128, purpose: 'any' },
    { url: `https://www.google.com/s2/favicons?domain=${encHost}&sz=256`, sourceKind: 'google', sizeHint: 256, purpose: 'any' },
    { url: `https://favicon.yandex.net/favicon/v2/${encHost}?size=120&stub=1`, sourceKind: 'yandex', sizeHint: 120, purpose: 'any' },
    { url: `https://icons.duckduckgo.com/ip3/${encHost}.ico`, sourceKind: 'duckduckgo', sizeHint: 64, purpose: 'any' },
  );
  if (rootDomain && rootDomain !== hostname) {
    const encRoot = encodeURIComponent(rootDomain);
    list.push(
      { url: `https://icon.horse/icon/${encRoot}`, sourceKind: 'iconhorse', sizeHint: 256, purpose: 'any' },
      { url: `https://favicon.im/${encRoot}?larger=true`, sourceKind: 'favicon-im', sizeHint: 256, purpose: 'any' },
      { url: `https://favicon.vemetric.com/${encRoot}?size=256`, sourceKind: 'vemetric', sizeHint: 256, purpose: 'any' },
    );
  }
  return list;
}
async function verifyCandidate(cand, timeoutMs = REQUEST_TIMEOUT_MS) {
  try {
    const { res, buffer } = await fetchWithLimit(cand.url, { timeoutMs, maxBytes: MAX_ICON_BYTES });
    const contentType = res.headers.get('content-type') || '';
    if (contentType && !contentType.toLowerCase().startsWith('image/') && !cand.url.toLowerCase().endsWith('.ico')) {
      return null;
    }
    let format = detectFormat(contentType, cand.url, buffer);
    let blob = new Blob([buffer], { type: contentType || (format === 'svg' ? 'image/svg+xml' : 'image/png') });
    if (format === 'ico') {
      const extracted = extractLargestIcoFrame(buffer);
      if (extracted) {
        blob = extracted.blob;
        format = extracted.format;
      }
    }
    const visuals = await inspectImageVisuals(blob, { isSvg: format === 'svg', purpose: cand.purpose });
    if (!visuals.valid) return null;
    if (isLikelyPlaceholder(cand.sourceKind, blob.size, visuals.width, visuals.height, visuals.pixelStats)) {
      return null;
    }
    const score = scoreIconCandidate({
      sourceKind: cand.sourceKind,
      format,
      purpose: cand.purpose,
      width: visuals.width,
      height: visuals.height,
    });
    return {
      sourceUrl: cand.url,
      sourceKind: cand.sourceKind,
      format,
      width: visuals.width,
      height: visuals.height,
      score,
      blob,
      isMaskable: visuals.isMaskable,
      isFullBleed: visuals.pixelStats ? visuals.isFullBleed : (cand.sourceKind === 'appstore-cn' || cand.sourceKind === 'appstore-us' || cand.sourceKind === 'apple-touch'),
      isMonochromeExtreme: visuals.isMonochromeExtreme,
      etag: res.headers.get('etag') || '',
      lastModified: res.headers.get('last-modified') || '',
    };
  } catch {
    if (cand.sourceKind === 'og-image') return null;
    try {
      const format = cand.sourceKind === 'simpleicons' ? 'svg' : detectFormat('', cand.url, null);
      let visuals = null;
      try {
        visuals = await inspectImageVisuals(cand.url, { isSvg: format === 'svg', purpose: cand.purpose, useCors: true });
      } catch {
        visuals = await inspectImageVisuals(cand.url, { isSvg: format === 'svg', purpose: cand.purpose, useCors: false });
      }
      if (!visuals?.valid) return null;
      if (isLikelyPlaceholder(cand.sourceKind, 0, visuals.width, visuals.height, visuals.pixelStats)) return null;
      const score = scoreIconCandidate({
        sourceKind: cand.sourceKind,
        format,
        purpose: cand.purpose,
        width: visuals.width,
        height: visuals.height,
      });
      return {
        sourceUrl: cand.url,
        sourceKind: cand.sourceKind,
        format,
        width: visuals.width,
        height: visuals.height,
        score,
        blob: null,
        isMaskable: visuals.isMaskable,
        isFullBleed: visuals.pixelStats ? visuals.isFullBleed : (cand.sourceKind === 'appstore-cn' || cand.sourceKind === 'appstore-us' || cand.sourceKind === 'apple-touch'),
        isMonochromeExtreme: visuals.isMonochromeExtreme,
        etag: '',
        lastModified: '',
      };
    } catch {
      return null;
    }
  }
}
async function fetchParsedHead(pageUrl) {
  try {
    const { res, buffer } = await fetchWithLimit(pageUrl, { timeoutMs: ORIGIN_SOFT_TIMEOUT_MS, maxBytes: MAX_DOC_BYTES });
    const ct = String(res.headers.get('content-type') || '').toLowerCase();
    if (ct && !ct.includes('html') && !ct.includes('xml')) return null;
    const html = new TextDecoder('utf-8').decode(buffer);
    const cleanHead = sanitizeHtmlHead(html);
    const parser = new DOMParser();
    return parser.parseFromString(`<!doctype html><html>${cleanHead}</html>`, 'text/html');
  } catch {
    return null;
  }
}
export async function discoverBestSiteIcon(pageUrl, { customIconUrl = '', brandHint = '', forceRefresh = false } = {}) {
  const isCustom = Boolean(customIconUrl && isAllowedHttpUrl(customIconUrl));
  const cacheKey = isCustom ? getCustomIconCacheKey(customIconUrl) : getOriginCacheKey(pageUrl);
  if (!cacheKey) return null;
  if (!forceRefresh && isNegativelyCached(cacheKey)) {
    return null;
  }
  if (!forceRefresh) {
    const cached = await getCachedIcon(cacheKey);
    if (cached) {
      if (cached.isStale) {
        const bgRevalidate = () => {
          discoverBestSiteIcon(pageUrl, { customIconUrl, brandHint, forceRefresh: true }).catch(() => {});
        };
        if (typeof requestIdleCallback === 'function') requestIdleCallback(bgRevalidate, { timeout: 5000 });
        else setTimeout(bgRevalidate, 1500);
      }
      return cached;
    }
  }
  if (inFlightDiscoverMap.has(cacheKey)) {
    return inFlightDiscoverMap.get(cacheKey);
  }
  const probePromise = (async () => {
    try {
      if (isCustom) {
        const verified = await verifyCandidate({ url: customIconUrl, sourceKind: 'html-icon', sizeHint: 256, purpose: 'any' });
        if (verified) return await putCachedIcon(cacheKey, verified);
        markNegativeCache(cacheKey);
        return null;
      }
      const origin = new URL(pageUrl).origin;
      const seenUrls = new Set();
      const dedupe = (list) => list.filter((c) => {
        if (!c?.url || seenUrls.has(c.url)) return false;
        seenUrls.add(c.url);
        return true;
      });
      const doc = await fetchParsedHead(pageUrl);
      let brandKeyword = brandHint || '';
      let originCandidates = [];
      if (doc) {
        const { title, ogSiteName } = extractTitleFromHeadDoc(doc, pageUrl);
        if (!brandKeyword) brandKeyword = ogSiteName || title || '';
        const { candidates: htmlCands, manifestUrls } = collectHtmlCandidates(doc, pageUrl);
        const manifestCands = await fetchManifestCandidates(manifestUrls);
        originCandidates = [...htmlCands, ...manifestCands];
      }
      originCandidates = dedupe([
        ...originCandidates,
        ...buildBrowserFaviconCandidates(pageUrl),
        ...buildRootPathCandidates(origin),
      ]);
      originCandidates.sort((a, b) => (b.sizeHint || 0) - (a.sizeHint || 0));
      const originResults = (await Promise.all(
        originCandidates.slice(0, 16).map((c) => verifyCandidate(c, ORIGIN_SOFT_TIMEOUT_MS))
      )).filter(Boolean);
      originResults.sort((a, b) => b.score - a.score);
      const bestOrigin = originResults[0];
      if (bestOrigin && (bestOrigin.format === 'svg' || Math.max(bestOrigin.width, bestOrigin.height) >= 128) && bestOrigin.score >= 95) {
        return await putCachedIcon(cacheKey, bestOrigin);
      }
      const hasGoodOrigin = bestOrigin && (bestOrigin.format === 'svg' || Math.max(bestOrigin.width, bestOrigin.height) >= 96);
      let allVerified = [...originResults];
      if (!hasGoodOrigin) {
        const appStoreCands = await fetchAppStoreCandidates(pageUrl, brandKeyword);
        const thirdPartyCands = dedupe([
          ...appStoreCands,
          ...buildThirdPartyCandidates(pageUrl),
        ]);
        const tpResults = (await Promise.all(
          thirdPartyCands.map((c) => verifyCandidate(c, REQUEST_TIMEOUT_MS))
        )).filter(Boolean);
        allVerified = [...allVerified, ...tpResults];
      }
      allVerified.sort((a, b) => b.score - a.score);
      const winner = allVerified[0];
      if (winner) {
        return await putCachedIcon(cacheKey, winner);
      }
      markNegativeCache(cacheKey);
      return null;
    } catch {
      markNegativeCache(cacheKey);
      return null;
    }
  })().finally(() => {
    inFlightDiscoverMap.delete(cacheKey);
  });
  inFlightDiscoverMap.set(cacheKey, probePromise);
  return probePromise;
}
export async function discoverAllCandidatesForPicker(pageUrl) {
  if (!isAllowedHttpUrl(pageUrl)) {
    return { title: fallbackTitleFromUrl(pageUrl), candidates: [] };
  }
  const origin = new URL(pageUrl).origin;
  const doc = await fetchParsedHead(pageUrl);
  let title = fallbackTitleFromUrl(pageUrl);
  let brandKeyword = '';
  let htmlCands = [];
  let manifestCands = [];
  if (doc) {
    const extracted = extractTitleFromHeadDoc(doc, pageUrl);
    if (extracted.title) title = extracted.title;
    brandKeyword = extracted.ogSiteName || extracted.title || '';
    const parsed = collectHtmlCandidates(doc, pageUrl);
    htmlCands = parsed.candidates;
    manifestCands = await fetchManifestCandidates(parsed.manifestUrls);
  }
  const appStoreCands = await fetchAppStoreCandidates(pageUrl, brandKeyword);
  const seen = new Set();
  const pool = [
    ...htmlCands,
    ...manifestCands,
    ...appStoreCands,
    ...buildBrowserFaviconCandidates(pageUrl),
    ...buildRootPathCandidates(origin),
    ...buildThirdPartyCandidates(pageUrl),
  ].filter((c) => {
    if (!c?.url || seen.has(c.url)) return false;
    seen.add(c.url);
    return true;
  });
  const verified = (await Promise.all(
    pool.slice(0, 24).map((c) => verifyCandidate(c, REQUEST_TIMEOUT_MS))
  )).filter(Boolean);
  verified.sort((a, b) => b.score - a.score);
  return { title, candidates: verified.slice(0, 12) };
}
export function isFullBleedUrl(url, sourceKind = '') {
  if (sourceKind === 'appstore-cn' || sourceKind === 'appstore-us' || sourceKind === 'apple-touch') return true;
  const u = String(url || '').toLowerCase();
  return u.includes('mzstatic.com') || u.includes('apple-touch-icon') || u.startsWith('data:image/');
}

export function applyIconVisualMeta(imgEl, containerEl, meta) {
  if (!imgEl || !containerEl) return;
  containerEl.classList.remove('icon-contrast-light', 'icon-contrast-dark');
  imgEl.classList.remove('icon-maskable', 'icon-fullbleed');
  if (!meta) return;
  const fullBleed = Boolean(meta.isFullBleed) || isFullBleedUrl(meta.sourceUrl, meta.sourceKind);
  if (fullBleed) imgEl.classList.add('icon-fullbleed');
  else if (meta.isMaskable) imgEl.classList.add('icon-maskable');
  if (!fullBleed) {
    if (meta.isMonochromeExtreme === 'dark') containerEl.classList.add('icon-contrast-light');
    else if (meta.isMonochromeExtreme === 'light') containerEl.classList.add('icon-contrast-dark');
  }
}
