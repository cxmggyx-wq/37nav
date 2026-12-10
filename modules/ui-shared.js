import {
  applyIconVisualMeta,
  discoverBestSiteIcon,
  isFullBleedUrl,
  SOURCE_LABELS,
} from './site-meta.js';
import { safeInject, getFaviconUrl, getFaviconFallbackUrl } from './utils.js';
export function el(tag, attrs = null, ...children) {
  const node = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class' || k === 'className') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k === 'html') safeInject(node, v);
      else if (k === 'style') {
        if (typeof v === 'string') node.setAttribute('style', v);
        else Object.assign(node.style, v);
      } else if (k === 'dataset') Object.assign(node.dataset, v);
      else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k in node && k !== 'list' && k !== 'role') node[k] = v;
      else node.setAttribute(k, v === true ? '' : String(v));
    }
  }
  for (const ch of children.flat()) {
    if (ch !== undefined && ch !== null && ch !== false) {
      node.append(ch instanceof Node ? ch : document.createTextNode(String(ch)));
    }
  }
  return node;
}
const INLINE_PRESET_SVGS = {
  chatgpt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3.2"/><path d="M12 3a4.5 4.5 0 0 1 4.2 2.9 4.5 4.5 0 0 1 2.8 6.1 4.5 4.5 0 0 1-2.8 6.1A4.5 4.5 0 0 1 12 21a4.5 4.5 0 0 1-4.2-2.9A4.5 4.5 0 0 1 5 12a4.5 4.5 0 0 1 2.8-6.1A4.5 4.5 0 0 1 12 3Z"/></svg>',
  openai:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3.2"/><path d="M12 3a4.5 4.5 0 0 1 4.2 2.9 4.5 4.5 0 0 1 2.8 6.1 4.5 4.5 0 0 1-2.8 6.1A4.5 4.5 0 0 1 12 21a4.5 4.5 0 0 1-4.2-2.9A4.5 4.5 0 0 1 5 12a4.5 4.5 0 0 1 2.8-6.1A4.5 4.5 0 0 1 12 3Z"/></svg>',
};
const PRESET_SIMPLE_ICON_SLUGS = {
  github: 'github', youtube: 'youtube',
  claude: 'claude', gemini: 'googlegemini', perplexity: 'perplexity',
  gmail: 'gmail', notion: 'notion', figma: 'figma', cloudflare: 'cloudflare',
  vercel: 'vercel', supabase: 'supabase', vscode: 'vscodium', mdn: 'mdnwebdocs',
  twitter: 'x', reddit: 'reddit', discord: 'discord', spotify: 'spotify',
  drive: 'googledrive', translate: 'googletranslate', maps: 'googlemaps',
  excalidraw: 'excalidraw', leetcode: 'leetcode', stackoverflow: 'stackoverflow',
  huggingface: 'huggingface', notebooklm: 'notebooklm',
};
export function loadIconPaths() {
  return Promise.resolve(PRESET_SIMPLE_ICON_SLUGS);
}
export function createDrawerController(onBeforeOpen) {
  let backdrop = null;
  let drawer = null;
  const close = () => {
    backdrop?.remove();
    drawer?.remove();
    backdrop = null;
    drawer = null;
  };
  const open = (titleText) => {
    close();
    onBeforeOpen?.();
    backdrop = el('div', { class: 'rb-drawer-backdrop', onClick: close });
    const body = el('div', { class: 'rb-drawer-body' });
    drawer = el('div', { class: 'rb-drawer' },
      el('div', { class: 'rb-drawer-head' },
        el('h3', { class: 'rb-drawer-title', text: titleText }),
        el('button', { type: 'button', class: 'rb-drawer-close', text: '✕', onClick: close })
      ),
      body
    );
    document.body.append(backdrop, drawer);
    return body;
  };
  return { open, close, isOpen: () => Boolean(drawer) };
}
export function createContextMenuController() {
  let menuEl = null;
  const close = () => { menuEl?.remove(); menuEl = null; };
  const addBtn = (menu, label, onClick, danger = false) => {
    menu.appendChild(el('button', {
      type: 'button',
      class: `rb-ctx-item${danger ? ' is-danger' : ''}`,
      text: label,
      onClick: () => { close(); onClick(); },
    }));
  };
  const addSep = (menu) => menu.appendChild(el('div', { class: 'rb-ctx-sep' }));
  const position = (menu, clientX, clientY) => {
    document.body.appendChild(menu);
    menuEl = menu;
    const x = Math.max(10, Math.min(clientX, window.innerWidth - (menu.offsetWidth || 180) - 12));
    const y = Math.max(10, Math.min(clientY, window.innerHeight - (menu.offsetHeight || 220) - 12));
    menu.style.left = `${x}px`;
    menu.style.top = `${y}px`;
    return x > window.innerWidth - 320;
  };
  return {
    create: () => { close(); return el('div', { class: 'rb-ctx-menu' }); },
    close,
    contains: (node) => Boolean(menuEl && menuEl.contains(node)),
    addBtn,
    addSep,
    position,
  };
}
export function renderSmartIcon({ container, item, iconPathsMap, bgVar, bg, fg, renderFallback }) {
  container.textContent = '';
  container.classList.remove('icon-contrast-light', 'icon-contrast-dark');
  if (bgVar) container.style.setProperty(bgVar, bg);
  if (item.iconType === 'custom' && item.customIcon) {
    const img = el('img', {
      src: item.customIcon,
      alt: item.title || '',
      class: (item.isFullBleed || isFullBleedUrl(item.customIcon)) ? 'icon-fullbleed' : '',
      onError: () => renderFallback(),
    });
    container.appendChild(img);
    return;
  }
  if (item.iconType === 'color') { renderFallback(); return; }
  const inlineSvg = (item.iconType === 'preset' || !item.iconType) && item.iconKey && INLINE_PRESET_SVGS[item.iconKey];
  if (inlineSvg) {
    container.style.color = fg || '#ffffff';
    safeInject(container, inlineSvg);
    return;
  }
  const slug = (item.iconType === 'preset' || !item.iconType) && item.iconKey && PRESET_SIMPLE_ICON_SLUGS[item.iconKey];
  if (slug) {
    const fgHex = String(fg || '#ffffff').replace(/^#/, '');
    const img = el('img', {
      src: `https://cdn.simpleicons.org/${slug}/${fgHex}`,
      alt: item.title || '',
      onError: () => renderFallback(),
    });
    container.appendChild(img);
    return;
  }
  const renderToken = `${Date.now()}_${Math.random()}`;
  container.dataset.iconToken = renderToken;
  renderFallback();
  if (!item.url) return;
  discoverBestSiteIcon(item.url, { brandHint: item.title || '' }).then((cached) => {
    if (container.dataset.iconToken !== renderToken || !container.isConnected) return;
    if (cached && (cached.objectUrl || cached.sourceUrl)) {
      const img = el('img', { alt: item.title || '' });
      applyIconVisualMeta(img, container, cached);
      img.onerror = () => { if (container.dataset.iconToken === renderToken) renderFallback(); };
      img.src = cached.objectUrl || cached.sourceUrl;
      container.textContent = '';
      container.appendChild(img);
      return;
    }
    const img = el('img', { alt: item.title || '' });
    img.onerror = () => {
      if (container.dataset.iconToken !== renderToken) return;
      if (!img.dataset.fallback) {
        img.dataset.fallback = '1';
        img.src = getFaviconFallbackUrl(item.url);
        return;
      }
      renderFallback();
    };
    img.src = getFaviconUrl(item.url);
    container.textContent = '';
    container.appendChild(img);
  }).catch(() => {});
}
export const SOLID_COLORS = [
  '#ffffff', '#f8f8f6', '#e2e8f0', '#94a3b8', '#475569', '#1e293b', '#000000',
  '#ef4444', '#f97316', '#f59e0b', '#eab308', '#84cc16', '#22c55e', '#10b981',
  '#14b8a6', '#06b6d4', '#00aefd', '#0ea5e9', '#3b82f6', '#6366f1', '#8b5cf6',
  '#a855f7', '#d946ef', '#ec4899', '#f43f5e', '#05b0b9', '#d97757', '#5865f2',
];
export const BRAND_STYLES = {
  github: { bg: '#181717', fg: '#ffffff' }, youtube: { bg: '#ff0000', fg: '#ffffff' },
  bilibili: { bg: '#00aefd', fg: '#ffffff' }, chatgpt: { bg: '#05b0b9', fg: '#ffffff' },
  openai: { bg: '#10a37f', fg: '#ffffff' }, claude: { bg: '#d97757', fg: '#ffffff' },
  gemini: { bg: '#1a73e8', fg: '#ffffff' }, deepseek: { bg: '#ffffff', fg: '#4d6bfe' },
  perplexity: { bg: '#1f2937', fg: '#38bdf8' }, gmail: { bg: '#ffffff', fg: '#ea4335' },
  notion: { bg: '#ffffff', fg: '#111111' }, figma: { bg: '#1e1e1e', fg: '#ffffff' },
  cloudflare: { bg: '#f38020', fg: '#ffffff' }, vercel: { bg: '#000000', fg: '#ffffff' },
  supabase: { bg: '#1c1c1c', fg: '#3ecf8e' }, vscode: { bg: '#007acc', fg: '#ffffff' },
  mdn: { bg: '#1b1b1b', fg: '#ffffff' }, twitter: { bg: '#000000', fg: '#ffffff' },
  reddit: { bg: '#ff4500', fg: '#ffffff' }, discord: { bg: '#5865f2', fg: '#ffffff' },
  spotify: { bg: '#1db954', fg: '#ffffff' }, drive: { bg: '#ffffff', fg: '#1a73e8' },
  translate: { bg: '#4285f4', fg: '#ffffff' }, maps: { bg: '#34a853', fg: '#ffffff' },
  excalidraw: { bg: '#6965db', fg: '#ffffff' }, leetcode: { bg: '#ffa116', fg: '#ffffff' },
  stackoverflow: { bg: '#f48024', fg: '#ffffff' }, huggingface: { bg: '#ffd21e', fg: '#111111' },
  notebooklm: { bg: '#1f2937', fg: '#ffffff' }, netflix: { bg: '#e50914', fg: '#ffffff' },
  twitch: { bg: '#9146ff', fg: '#ffffff' }, telegram: { bg: '#26a5e4', fg: '#ffffff' },
  whatsapp: { bg: '#25d366', fg: '#ffffff' }, linkedin: { bg: '#0a66c2', fg: '#ffffff' },
  amazon: { bg: '#232f3e', fg: '#ff9900' },
};
export const ICON_STORE = [
  { key: 'github', title: 'GitHub', url: 'https://github.com' },
  { key: 'youtube', title: 'YouTube', url: 'https://youtube.com' },
  { key: 'bilibili', title: 'Bilibili', url: 'https://www.bilibili.com', faviconOnly: true },
  { key: 'chatgpt', title: 'ChatGPT', url: 'https://chatgpt.com' },
  { key: 'claude', title: 'Claude', url: 'https://claude.ai' },
  { key: 'gemini', title: 'Gemini', url: 'https://gemini.google.com' },
  { key: 'deepseek', title: 'DeepSeek', url: 'https://chat.deepseek.com', faviconOnly: true },
  { key: 'perplexity', title: 'Perplexity', url: 'https://perplexity.ai' },
  { key: 'gmail', title: 'Gmail', url: 'https://mail.google.com' },
  { key: 'notion', title: 'Notion', url: 'https://notion.so' },
  { key: 'figma', title: 'Figma', url: 'https://figma.com' },
  { key: 'cloudflare', title: 'Cloudflare', url: 'https://dash.cloudflare.com' },
  { key: 'vercel', title: 'Vercel', url: 'https://vercel.com' },
  { key: 'supabase', title: 'Supabase', url: 'https://supabase.com' },
  { key: 'vscode', title: 'VS Code', url: 'https://vscode.dev' },
  { key: 'mdn', title: 'MDN', url: 'https://developer.mozilla.org' },
  { key: 'twitter', title: 'X', url: 'https://x.com' },
  { key: 'reddit', title: 'Reddit', url: 'https://reddit.com' },
  { key: 'discord', title: 'Discord', url: 'https://discord.com' },
  { key: 'spotify', title: 'Spotify', url: 'https://open.spotify.com' },
  { key: 'drive', title: 'Drive', url: 'https://drive.google.com' },
  { key: 'translate', title: 'Translate', url: 'https://translate.google.com' },
  { key: 'maps', title: 'Maps', url: 'https://maps.google.com' },
  { key: 'excalidraw', title: 'Excalidraw', url: 'https://excalidraw.com' },
  { key: 'leetcode', title: 'LeetCode', url: 'https://leetcode.com' },
  { key: 'stackoverflow', title: 'Stack Overflow', url: 'https://stackoverflow.com' },
  { key: 'huggingface', title: 'HuggingFace', url: 'https://huggingface.co' },
  { key: 'notebooklm', title: 'NotebookLM', url: 'https://notebooklm.google.com' },
];
const LIGHT_BGS = new Set(['#ffffff', '#f8f8f6', '#e2e8f0', '#ffd21e', '#facc15']);
export function resolveBrandStyle(item) {
  const brand = item?.iconKey && BRAND_STYLES[item.iconKey] ? BRAND_STYLES[item.iconKey] : null;
  const bg = item?.colorBg || brand?.bg || '#ffffff';
  const fg = item?.colorBg
    ? (LIGHT_BGS.has(item.colorBg.toLowerCase()) ? '#111111' : '#ffffff')
    : (brand?.fg || '#111111');
  return { bg, fg };
}
export function renderCandidateGrid(box, candidates, activeUrl, onPick) {
  box.textContent = '';
  if (!candidates?.length) return;
  const lbl = document.createElement('div');
  lbl.className = 'site-meta-cand-label';
  lbl.textContent = `已发现 ${candidates.length} 个高清候选图标（点击选用）：`;
  const row = document.createElement('div');
  row.className = 'site-meta-cand-grid';
  candidates.slice(0, 12).forEach((cand) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `site-meta-cand-btn${activeUrl === cand.sourceUrl ? ' is-active' : ''}`;
    const img = document.createElement('img');
    img.src = cand.blob ? URL.createObjectURL(cand.blob) : cand.sourceUrl;
    img.alt = cand.sourceKind;
    applyIconVisualMeta(img, btn, cand);
    const srcLabel = SOURCE_LABELS[cand.sourceKind] || cand.sourceKind;
    const meta = document.createElement('span');
    meta.className = 'site-meta-cand-meta';
    meta.textContent = `${cand.format === 'svg' ? 'SVG' : `${cand.width}×${cand.height}`} · ${cand.score}分`;
    btn.title = `${srcLabel} (${cand.format.toUpperCase()} · ${cand.width}×${cand.height})`;
    btn.append(img, meta);
    btn.onclick = () => onPick(cand);
    row.appendChild(btn);
  });
  box.append(lbl, row);
}

export async function collectLocalSites(store) {
  const map = new Map();
  try {
    const [groups, dock] = await Promise.all([store.getAtomGroups(), store.getDockItems()]);
    if (Array.isArray(groups)) {
      groups.forEach((g) => {
        (g?.items || []).forEach((it) => {
          if (it?.url) {
            const key = it.url.toLowerCase();
            if (!map.has(key)) map.set(key, { title: it.title || it.name || it.url, url: it.url, source: g.name || '桌面' });
          }
        });
      });
    }
    if (Array.isArray(dock)) {
      const pushDock = (it) => {
        if (!it) return;
        if (it.type === 'folder' && Array.isArray(it.items)) { it.items.forEach(pushDock); return; }
        if (it.url) {
          const key = it.url.toLowerCase();
          if (!map.has(key)) map.set(key, { title: it.title || it.name || it.url, url: it.url, source: 'Dock' });
        }
      };
      dock.forEach(pushDock);
    }
  } catch { /* ignore */ }
  return [...map.values()];
}
