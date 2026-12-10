// 37°NAV — 右下角「番茄钟和便签」侧滑效率面板
import { DOM } from '../modules/dom.js';
import { el } from '../modules/ui-shared.js';
import { mountPomodoro } from './pomodoro.js';
import { mountNotes } from './notes.js';

let isOpen = false;
let activeTab = 'pomodoro';
let onCloseCb = null;
let built = false;
let bodyEl = null;
let tabBtns = {};
let escHandler = null;
let renderSeq = 0;
let activeCleanup = null;

function runCleanup() {
  if (typeof activeCleanup === 'function') {
    try { activeCleanup(); } catch { /* ignore */ }
  }
  activeCleanup = null;
}

async function renderTab(tabId) {
  const seq = ++renderSeq;
  activeTab = tabId;
  runCleanup();
  Object.entries(tabBtns).forEach(([id, btn]) => {
    btn.classList.toggle('is-active', id === tabId);
    btn.setAttribute('aria-selected', String(id === tabId));
  });
  if (!bodyEl) return;
  bodyEl.textContent = '';

  const isStale = () => seq !== renderSeq || !isOpen;
  const cleanup = tabId === 'pomodoro'
    ? await mountPomodoro(bodyEl, isStale)
    : await mountNotes(bodyEl, isStale);

  if (isStale()) {
    if (typeof cleanup === 'function') {
      try { cleanup(); } catch { /* ignore */ }
    }
    return;
  }
  activeCleanup = typeof cleanup === 'function' ? cleanup : null;
}

function ensureBuilt() {
  if (built) return;
  const mount = DOM.toolsPanelMount;
  if (!mount) return;
  built = true;
  mount.textContent = '';

  const tabs = [['pomodoro', '🍅 番茄钟'], ['notes', '📝 便签']];
  tabBtns = {};
  const tabBar = el('div', { class: 'tools-tabs', role: 'tablist' },
    tabs.map(([id, label]) => {
      const b = el('button', {
        type: 'button',
        class: `tools-tab${activeTab === id ? ' is-active' : ''}`,
        role: 'tab',
        text: label,
        onClick: () => { if (activeTab !== id) void renderTab(id); },
      });
      tabBtns[id] = b;
      return b;
    })
  );

  bodyEl = el('div', { class: 'tools-panel-body' });
  const shell = el('div', { id: 'tools-panel', class: 'tools-panel glass' },
    el('div', { class: 'tools-panel-header' },
      el('h3', { class: 'tools-panel-title', text: '番茄钟和便签' }),
      el('button', {
        type: 'button',
        class: 'tools-close-btn',
        'aria-label': '关闭番茄钟和便签',
        title: '关闭 (Esc)',
        text: '✕',
        onClick: () => closeToolsPanel(),
      })
    ),
    tabBar,
    bodyEl
  );
  mount.appendChild(shell);
}

export function closeToolsPanel() {
  if (!isOpen) return;
  isOpen = false;
  renderSeq++;
  runCleanup();
  DOM.rightPanel?.classList.remove('open');
  if (escHandler) {
    document.removeEventListener('keydown', escHandler);
    escHandler = null;
  }
  onCloseCb?.();
  onCloseCb = null;
}

export function toggleToolsPanel(onClose) {
  ensureBuilt();
  if (isOpen) {
    closeToolsPanel();
    return;
  }
  isOpen = true;
  onCloseCb = onClose || null;
  DOM.rightPanel?.classList.add('open');
  void renderTab(activeTab);
  escHandler = (e) => { if (e.key === 'Escape') closeToolsPanel(); };
  document.addEventListener('keydown', escHandler);
}
