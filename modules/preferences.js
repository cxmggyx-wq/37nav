// 37°NAV — 偏好同步、组件显隐过渡与自由拖拽编辑布局系统
import { Prefs } from './storage.js';
import { DOM } from './dom.js';
import { toast } from './toast.js';
import { t } from './i18n.js';
import { el } from './ui-shared.js';

const FONT_STACKS = Object.freeze({
  system:     "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
  poppins:    "'Poppins', sans-serif",
  gloria:     "'Gloria Hallelujah', cursive",
  silkscreen: "'Silkscreen', monospace",
});

const LAYOUT_TARGETS = Object.freeze({
  clock:       { selector: '#clock-zone .clock-wrapper', xKey: 'clockX',       yKey: 'clockY',       xVar: '--clock-offset-x',        yVar: '--clock-offset-y',        label: '时间与天气' },
  center:      { selector: '#center-stack',              xKey: 'centerX',      yKey: 'centerY',      xVar: '--center-offset-x',       yVar: '--center-offset-y',       label: '搜索栏' },
  quote:       { selector: '#quote-zone',                xKey: 'quoteX',       yKey: 'quoteY',       xVar: '--quote-offset-x',        yVar: '--quote-offset-y',        label: '每日一言' },
  atomStage:   { selector: '#atom-stage',                xKey: 'atomStageX',   yKey: 'atomStageY',   xVar: '--atom-stage-offset-x',   yVar: '--atom-stage-offset-y',   label: '桌面图标网格' },
  atomSidebar: { selector: '#atom-sidebar',              xKey: 'atomSidebarX', yKey: 'atomSidebarY', xVar: '--atom-sidebar-offset-x', yVar: '--atom-sidebar-offset-y', label: '分类侧边栏' },
  rbDock:      { selector: '#rainbow-dock-root',         xKey: 'rbDockX',      yKey: 'rbDockY',      xVar: '--rb-dock-offset-x',      yVar: '--rb-dock-offset-y',      label: '底部 Dock' },
  tasks:       { selector: '#tasks-btn',                 xKey: 'tasksX',       yKey: 'tasksY',       xVar: '--tasks-offset-x',        yVar: '--tasks-offset-y',        label: '待办按钮' },
  zen:         { selector: '#focus-btn',                 xKey: 'zenX',         yKey: 'zenY',         xVar: '--zen-offset-x',          yVar: '--zen-offset-y',          label: '专注按钮' },
});

export const DEFAULT_LAYOUT_OFFSETS = Object.freeze({
  clockX: 0, clockY: 0, centerX: 0, centerY: 0, quoteX: 0, quoteY: 0,
  atomStageX: 0, atomStageY: 0, atomSidebarX: 0, atomSidebarY: 0,
  rbDockX: 0, rbDockY: 0, tasksX: 0, tasksY: 0, zenX: 0, zenY: 0,
});

const state = {
  textDepth: true,
  editLayoutMode: false,
  showClock: true,
  showSearchBar: true,
  showToDoList: true,
  showQuickTools: true,
  showZenButton: true,
  dashboardFont: 'poppins',
  layoutOffsets: { ...DEFAULT_LAYOUT_OFFSETS },
};

const hideTimers = new WeakMap();
let hudEl = null;
let activeDrag = null;
let bindingsReady = false;

function normalizeOffsets(raw) {
  const out = { ...DEFAULT_LAYOUT_OFFSETS };
  if (raw && typeof raw === 'object') {
    for (const k of Object.keys(out)) {
      if (Number.isFinite(raw[k])) out[k] = raw[k];
    }
  }
  return out;
}

function applyOffsets(offsets) {
  state.layoutOffsets = normalizeOffsets(offsets);
  const rootStyle = document.documentElement.style;
  Object.values(LAYOUT_TARGETS).forEach((cfg) => {
    rootStyle.setProperty(cfg.xVar, `${Math.round(state.layoutOffsets[cfg.xKey])}px`);
    rootStyle.setProperty(cfg.yVar, `${Math.round(state.layoutOffsets[cfg.yKey])}px`);
  });
}

function setVisible(node, visible, immediate = false) {
  if (!(node instanceof HTMLElement)) return;
  node.classList.add('widget-visibility-target');
  const prev = hideTimers.get(node);
  if (prev) { clearTimeout(prev); hideTimers.delete(node); }
  if (visible) {
    node.hidden = false;
    node.setAttribute('aria-hidden', 'false');
    if (immediate) node.classList.remove('is-widget-hidden');
    else requestAnimationFrame(() => node.classList.remove('is-widget-hidden'));
    return;
  }
  node.setAttribute('aria-hidden', 'true');
  node.classList.add('is-widget-hidden');
  if (immediate) { node.hidden = true; return; }
  hideTimers.set(node, window.setTimeout(() => {
    if (node.classList.contains('is-widget-hidden')) node.hidden = true;
    hideTimers.delete(node);
  }, 520));
}

function applyVisibility(immediate = false) {
  const map = [
    ['showClock',      [DOM.clockZone]],
    ['showSearchBar',  [DOM.searchSection]],
    ['showToDoList',   [DOM.topBar]],
    ['showQuickTools', [DOM.quickToolsBtn, DOM.bottomRightDivider]],
    ['showZenButton',  [DOM.bottomLeftControls]],
  ];
  map.forEach(([key, nodes]) => {
    const show = state[key] !== false;
    nodes.forEach((n) => setVisible(n, show, immediate));
  });
}

const FONT_URLS = Object.freeze({
  poppins:    'https://fonts.googleapis.com/css2?family=Poppins:wght@400;600;700&display=swap',
  gloria:     'https://fonts.googleapis.com/css2?family=Gloria+Hallelujah&display=swap',
  silkscreen: 'https://fonts.googleapis.com/css2?family=Silkscreen:wght@400;700&display=swap',
});
const loadedFonts = new Set();

function ensureWebFont(fontId) {
  const url = FONT_URLS[fontId];
  if (!url || loadedFonts.has(fontId)) return;
  loadedFonts.add(fontId);
  const inject = () => {
    if (document.querySelector(`link[data-font-id="${fontId}"]`)) return;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = url;
    link.dataset.fontId = fontId;
    document.head.appendChild(link);
  };
  if ('requestIdleCallback' in window) window.requestIdleCallback(inject, { timeout: 1500 });
  else window.setTimeout(inject, 300);
}

function applyFont(fontId) {
  const family = FONT_STACKS[fontId] || FONT_STACKS.poppins;
  document.documentElement.style.setProperty('--dashboard-font-family', family);
  if (fontId && fontId !== 'system') ensureWebFont(fontId);
}

function tagEditableNodes() {
  Object.entries(LAYOUT_TARGETS).forEach(([key, cfg]) => {
    const node = document.querySelector(cfg.selector);
    if (!node) return;
    node.classList.add('layout-edit-target');
    node.dataset.layoutEditTarget = key;
    node.dataset.layoutLabel = cfg.label;
  });
}

function showHud() {
  if (hudEl) return;
  hudEl = el('div', { class: 'layout-editor-hud', role: 'toolbar', 'aria-label': 'Layout editor' },
    el('div', { class: 'layout-editor-copy' },
      el('span', { class: 'layout-editor-eyebrow', text: t('layout.eyebrow') }),
      el('strong', { text: t('layout.title') }),
      el('span', { class: 'layout-editor-hint', text: t('layout.hint') })
    ),
    el('div', { class: 'layout-editor-actions' },
      el('button', {
        type: 'button', class: 'layout-editor-action', text: t('layout.reset'),
        onClick: () => resetLayoutOffsets({ persist: true, announce: true }),
      }),
      el('button', {
        type: 'button', class: 'layout-editor-action layout-editor-action-primary', text: t('layout.done'),
        onClick: async () => {
          await setLayoutEditMode(false, { persist: true });
          toast.success(t('layout.saved'));
        },
      })
    )
  );
  document.body.appendChild(hudEl);
  requestAnimationFrame(() => hudEl?.classList.add('is-visible'));
}

function hideHud() {
  if (!hudEl) return;
  const target = hudEl;
  hudEl = null;
  target.classList.remove('is-visible');
  window.setTimeout(() => target.remove(), 260);
}

function bindDragEvents() {
  if (bindingsReady) return;
  bindingsReady = true;

  document.addEventListener('pointerdown', (e) => {
    if (!state.editLayoutMode || e.button !== 0) return;
    const target = e.target?.closest?.('.layout-edit-target');
    if (!target) return;
    const key = target.dataset.layoutEditTarget;
    const cfg = LAYOUT_TARGETS[key];
    if (!cfg) return;
    e.preventDefault();
    activeDrag = {
      key, cfg, target,
      startX: e.clientX, startY: e.clientY,
      baseX: state.layoutOffsets[cfg.xKey] || 0,
      baseY: state.layoutOffsets[cfg.yKey] || 0,
    };
    target.classList.add('is-layout-dragging');
    document.body.classList.add('is-layout-dragging');
  }, true);

  window.addEventListener('pointermove', (e) => {
    if (!activeDrag) return;
    const dx = e.clientX - activeDrag.startX;
    const dy = e.clientY - activeDrag.startY;
    const nextX = Math.round(activeDrag.baseX + dx);
    const nextY = Math.round(activeDrag.baseY + dy);
    state.layoutOffsets[activeDrag.cfg.xKey] = nextX;
    state.layoutOffsets[activeDrag.cfg.yKey] = nextY;
    document.documentElement.style.setProperty(activeDrag.cfg.xVar, `${nextX}px`);
    document.documentElement.style.setProperty(activeDrag.cfg.yVar, `${nextY}px`);
  });

  window.addEventListener('pointerup', async () => {
    if (!activeDrag) return;
    activeDrag.target.classList.remove('is-layout-dragging');
    document.body.classList.remove('is-layout-dragging');
    activeDrag = null;
    await Prefs.set('layoutOffsets', { ...state.layoutOffsets });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.editLayoutMode) {
      setLayoutEditMode(false, { persist: true });
    }
  });
}

export async function setTextDepth(enabled, { persist = false } = {}) {
  state.textDepth = enabled !== false;
  document.body?.classList.toggle('text-depth-disabled', !state.textDepth);
  if (persist) await Prefs.set('textDepth', state.textDepth);
}

export async function setLayoutEditMode(enabled, { persist = false } = {}) {
  state.editLayoutMode = Boolean(enabled);
  document.body?.classList.toggle('is-layout-editing', state.editLayoutMode);
  if (state.editLayoutMode) {
    tagEditableNodes();
    showHud();
  } else {
    hideHud();
  }
  if (persist) await Prefs.set('editLayoutMode', state.editLayoutMode);
}

export async function resetLayoutOffsets({ persist = true, announce = false } = {}) {
  applyOffsets(DEFAULT_LAYOUT_OFFSETS);
  if (persist) await Prefs.set('layoutOffsets', { ...DEFAULT_LAYOUT_OFFSETS });
  if (announce) toast.success(t('layout.resetDone'));
}

export async function initPreferences() {
  const all = await Prefs.getAll();
  Object.assign(state, {
    textDepth: all.textDepth !== false,
    editLayoutMode: all.editLayoutMode === true,
    showClock: all.showClock !== false,
    showSearchBar: all.showSearchBar !== false,
    showToDoList: all.showToDoList !== false,
    showQuickTools: all.showQuickTools !== false,
    showZenButton: all.showZenButton !== false,
    dashboardFont: all.dashboardFont || 'poppins',
    layoutOffsets: normalizeOffsets(all.layoutOffsets),
  });

  document.body?.classList.toggle('text-depth-disabled', !state.textDepth);
  applyFont(state.dashboardFont);
  applyOffsets(state.layoutOffsets);
  applyVisibility(true);
  bindDragEvents();
  if (state.editLayoutMode) {
    tagEditableNodes();
    showHud();
  }

  Prefs.onChange((changes) => {
    if ('textDepth' in changes) {
      state.textDepth = changes.textDepth !== false;
      document.body?.classList.toggle('text-depth-disabled', !state.textDepth);
    }
    if ('dashboardFont' in changes) {
      state.dashboardFont = changes.dashboardFont || 'poppins';
      applyFont(state.dashboardFont);
    }
    if ('layoutOffsets' in changes) applyOffsets(changes.layoutOffsets);
    if ('editLayoutMode' in changes) setLayoutEditMode(changes.editLayoutMode, { persist: false });
    let visChanged = false;
    for (const k of ['showClock', 'showSearchBar', 'showToDoList', 'showQuickTools', 'showZenButton']) {
      if (k in changes) { state[k] = changes[k] !== false; visChanged = true; }
    }
    if (visChanged) applyVisibility(false);
  });
}