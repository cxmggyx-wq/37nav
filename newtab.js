// 37°NAV — 应用主入口（模块初始化、专注翻页时钟、快捷面板与快捷键）
import './modules/web-shim.js';
import { initI18n } from './modules/i18n.js';
import { initBackground } from './modules/background.js';
import { initShaderBackground } from './modules/shaders.js';
import { initPreferences } from './modules/preferences.js';
import { initClock } from './modules/clock.js';
import { initCalendar } from './modules/calendar.js';
import { initWeather } from './modules/weather.js';
import { initQuotes } from './modules/quotes.js';
import { initSearch } from './modules/search.js';
import { initRainbowDock } from './modules/rainbow-dock.js';
import { initAtomLayout } from './modules/atom-layout.js';
import { initTasks } from './modules/tasks.js';
import { initZenMode } from './modules/zen.js';
import { initGlobalTooltip } from './modules/tooltip.js';
import { initCommandPalette } from './modules/command-palette.js';
import { DOM } from './modules/dom.js';
import { bus } from './modules/event-bus.js';
import { UI_CONFIG } from './modules/ui-config.js';

let settingsOpen = false;

async function boot() {
  const root = document.documentElement.style;
  root.setProperty('--clock-top', UI_CONFIG.clockTop);
  root.setProperty('--center-top', UI_CONFIG.centerTop);
  root.setProperty('--quicklinks-bottom', UI_CONFIG.quicklinksBottom);
  root.setProperty('--sidebar-left', UI_CONFIG.sidebarLeft);

  await initI18n();
  await initBackground();
  await initShaderBackground();
  await initPreferences();
  await Promise.all([
    initClock(),
    initCalendar(),
    initWeather(),
    initQuotes(),
    initSearch(),
    initRainbowDock(),
    initAtomLayout(),
    initTasks(),
  ]);

  requestAnimationFrame(() => requestAnimationFrame(() => document.body?.classList.add('acrylic-loaded')));

  const openUnifiedSettings = async (initialTab = 'appearance') => {
    if (settingsOpen) return;
    settingsOpen = true;
    try {
      const { initSettings } = await import('./settings/settings.js');
      await initSettings(() => { settingsOpen = false; }, initialTab);
    } catch (err) {
      settingsOpen = false;
      console.error('Failed to open settings:', err);
    }
  };
  DOM.settingsBtn?.addEventListener('click', () => openUnifiedSettings('appearance'));
  bus.addEventListener('settings:open', (e) => openUnifiedSettings(e?.detail || 'desktop'));

  const toolsBtn = DOM.quickToolsBtn;
  const syncToolsAria = () => {
    const open = toolsBtn?.classList.contains('active') === true;
    toolsBtn?.setAttribute('aria-expanded', String(open));
    toolsBtn?.setAttribute('aria-label', open ? '关闭番茄钟和便签' : '打开番茄钟和便签');
  };
  syncToolsAria();
  toolsBtn?.addEventListener('click', async () => {
    const { toggleToolsPanel } = await import('./panels/toolspanel.js');
    const wasOpen = toolsBtn.classList.contains('active');
    toggleToolsPanel(() => { toolsBtn.classList.remove('active'); syncToolsAria(); });
    toolsBtn.classList.toggle('active', !wasOpen);
    syncToolsAria();
  });

  initZenMode();
  initGlobalTooltip();
  initCommandPalette();

  document.addEventListener('keydown', (e) => {
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || document.activeElement?.isContentEditable) return;
    if (e.key === '/' && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      DOM.searchInput?.focus();
    } else if ((e.ctrlKey || e.metaKey) && e.key === ',') {
      e.preventDefault();
      openUnifiedSettings('appearance');
    }
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => void boot(), { once: true });
} else {
  void boot();
}

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }, { once: true });
}
