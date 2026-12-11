// 37°NAV — 极速零阻塞主入口（关键首屏并行秒开 + 非关键模块按需懒加载）
import './modules/web-shim.js';
import { initI18n } from './modules/i18n.js';
import { initBackground } from './modules/background.js';
import { initPreferences } from './modules/preferences.js';
import { initClock } from './modules/clock.js';
import { initSearch } from './modules/search.js';
import { initRainbowDock } from './modules/rainbow-dock.js';
import { initAtomLayout } from './modules/atom-layout.js';
import { Prefs } from './modules/storage.js';
import { DOM } from './modules/dom.js';
import { bus } from './modules/event-bus.js';
import { UI_CONFIG } from './modules/ui-config.js';
import { toast } from './modules/toast.js';

const APP_REV = '20261211c';
let settingsOpen = false;
let zenInitialized = false;
let cmdInitialized = false;
let calendarInitialized = false;

async function ensureZenReady() {
  if (zenInitialized) return;
  zenInitialized = true;
  const { initZenMode } = await import(`./modules/zen.js?v=${APP_REV}`);
  initZenMode();
}

async function ensureCommandPaletteReady() {
  if (cmdInitialized) return;
  cmdInitialized = true;
  const { initCommandPalette } = await import(`./modules/command-palette.js?v=${APP_REV}`);
  initCommandPalette();
}

async function ensureCalendarReady() {
  if (calendarInitialized) return;
  calendarInitialized = true;
  const { initCalendar } = await import(`./modules/calendar.js?v=${APP_REV}`);
  await initCalendar();
}

async function boot() {
  const root = document.documentElement.style;
  root.setProperty('--clock-top', UI_CONFIG.clockTop);
  root.setProperty('--center-top', UI_CONFIG.centerTop);
  root.setProperty('--quicklinks-bottom', UI_CONFIG.quicklinksBottom);
  root.setProperty('--sidebar-left', UI_CONFIG.sidebarLeft);

  // 第一阶段：首屏核心 UI + 本地 IndexedDB 高清壁纸全并行极速渲染（壁纸设 60ms 软竞速，绝不阻塞首屏）
  const bgTask = initBackground().catch(() => {});
  await Promise.all([
    initI18n(),
    initPreferences(),
    initClock(),
    initSearch(),
    initRainbowDock(),
    initAtomLayout(),
    Promise.race([bgTask, new Promise((r) => setTimeout(r, 60))]),
  ]);

  // 立即点亮首屏，消除冷启动等待感
  document.body?.classList.add('acrylic-loaded');

  // 第二阶段：待办、天气、每日一言与后台全自动实时云同步异步非阻塞挂载
  void import('./modules/tasks.js').then(({ initTasks }) => initTasks()).catch(() => {});
  void import('./modules/weather.js').then(({ initWeather }) => initWeather()).catch(() => {});
  void import('./modules/quotes.js').then(({ initQuotes }) => initQuotes()).catch(() => {});
  void import('./modules/tooltip.js').then(({ initGlobalTooltip }) => initGlobalTooltip()).catch(() => {});
  void import(`./modules/realtime-sync.js?v=${APP_REV}`).then(({ initRealtimeSync }) => initRealtimeSync()).catch(() => {});

  // 点击日期时懒加载日历弹窗模块（首次点击自动打开）
  DOM.date?.addEventListener('click', async () => {
    if (calendarInitialized) return;
    await ensureCalendarReady();
    DOM.date?.click();
  }, { once: true });

  // 点击专注按钮时懒加载专注模式模块
  DOM.zenModeBtn?.addEventListener('click', async () => {
    if (zenInitialized) return;
    await ensureZenReady();
    DOM.zenModeBtn?.click();
  }, { once: true });

  const openUnifiedSettings = async (initialTab = 'appearance') => {
    if (settingsOpen) return;
    settingsOpen = true;
    try {
      const { initSettings } = await import(`./settings/settings.js?v=${APP_REV}`);
      await initSettings(() => { settingsOpen = false; }, initialTab);
    } catch (err) {
      settingsOpen = false;
      console.error('Failed to open settings:', err);
      toast.error('设置模块加载异常，请按 Ctrl+Shift+R 刷新页面重试');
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
    const { toggleToolsPanel } = await import(`./panels/toolspanel.js?v=${APP_REV}`);
    const wasOpen = toolsBtn.classList.contains('active');
    toggleToolsPanel(() => { toolsBtn.classList.remove('active'); syncToolsAria(); });
    toolsBtn.classList.toggle('active', !wasOpen);
    syncToolsAria();
  });

  // 全局快捷键（Ctrl+K 与 ? 按需懒加载命令面板模块）
  document.addEventListener('keydown', async (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      if (!cmdInitialized) {
        e.preventDefault();
        await ensureCommandPaletteReady();
        const { openCommandPalette } = await import(`./modules/command-palette.js?v=${APP_REV}`);
        void openCommandPalette();
      }
      return;
    }
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || document.activeElement?.isContentEditable) return;
    if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (!cmdInitialized) {
        e.preventDefault();
        await ensureCommandPaletteReady();
        const { openShortcutsModal } = await import(`./modules/command-palette.js?v=${APP_REV}`);
        openShortcutsModal();
      }
      return;
    }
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
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(() => {});
  }, { once: true });
}