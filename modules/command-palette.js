// 37°NAV — 全局命令面板 (Ctrl+K) 与快捷键速查浮窗 (?)
import { Store, Prefs } from './storage.js';
import { DOM } from './dom.js';
import { bus } from './event-bus.js';
import { el, collectLocalSites } from './ui-shared.js';
import { toast } from './toast.js';
import { setAmbience, getAmbienceState } from './ambience.js';
import { applyDailyWallpaper } from './background.js';

let paletteBackdrop = null;
let shortcutsBackdrop = null;

function syncOverlayFocusState() {
  document.body.classList.toggle('command-focus-active', Boolean(paletteBackdrop || shortcutsBackdrop));
}

const SHORTCUT_GROUPS = [
  {
    title: '全局导航',
    items: [
      { keys: ['Ctrl', 'K'], desc: '打开全局命令面板' },
      { keys: ['/'],         desc: '快速聚焦顶部搜索栏' },
      { keys: ['?'],         desc: '打开快捷键速查表' },
      { keys: ['Ctrl', ','], desc: '打开偏好设置' },
      { keys: ['Esc'],       desc: '关闭当前弹窗 / 面板 / 退出专注' },
    ],
  },
  {
    title: '智能搜索栏',
    items: [
      { keys: ['Tab'],            desc: '空输入时循环切换常用引擎' },
      { keys: ['↑', '↓'],         desc: '上下选择本地站点、联想或历史' },
      { keys: ['Ctrl', 'Enter'],  desc: '在新标签页打开搜索结果' },
      { keys: ['gh', '空格'],     desc: '快捷前缀秒切引擎（g / b / bl / gpt / ds）' },
    ],
  },
  {
    title: '沉浸专注模式',
    items: [
      { keys: ['Space'], desc: '倒计时模式下开始 / 暂停' },
      { keys: ['F'],     desc: '切换全屏沉浸' },
      { keys: ['S'],     desc: '时钟模式下开关翻页秒数' },
    ],
  },
];

const loadLocalSites = async () => (await collectLocalSites(Store)).map((s) => ({ ...s, tag: s.source }));

function buildCommands() {
  const amb = getAmbienceState();
  const inZen = document.body.classList.contains('zen-mode-active');
  return [
    { id: 'focus',     icon: '🎯', title: inZen ? '退出专注模式' : '进入专注模式', sub: '3D 翻页时钟与专注倒计时', keywords: 'zen focus 专注 翻页', run: () => DOM.zenModeBtn?.click() },
    { id: 'tasks',     icon: '☑️', title: '打开待办清单',         sub: '查看、新增或管理待办事项',       keywords: 'todo task 待办 清单',       run: () => DOM.tasksBtn?.click() },
    { id: 'tools',     icon: '🍅', title: '打开番茄钟和便签',     sub: '番茄计时、7日统计与灵感便签',   keywords: 'pomodoro note 番茄 便签',   run: () => DOM.quickToolsBtn?.click() },
    { id: 'clock',     icon: '🕒', title: '打开时间中心',         sub: '世界时钟、今日/今年进度与质感', keywords: 'time world clock 时间 世界', run: () => DOM.clock?.click() },
    { id: 'calendar',  icon: '📅', title: '打开农历日历',         sub: '查看节假日、农历与日程安排',     keywords: 'calendar date 日历 农历',   run: () => DOM.date?.click() },
    { id: 'weather',   icon: '🌤️', title: '打开天气预报',         sub: '查看实况天气、逐小时与多城市',   keywords: 'weather 天气 温度',         run: () => document.querySelector('#clock-meta-row .weather-pill, .weather-widget, #weather-pill')?.click() },
    { id: 'wallpaper', icon: '🖼️', title: '立即更换一张精选壁纸', sub: '随机切换高清风景壁纸',           keywords: 'wallpaper bg 壁纸 换图',    run: () => void applyDailyWallpaper(true).then(() => toast.success('已更换高清壁纸')).catch(() => toast.error('壁纸加载失败')) },
    { id: 'amb-rain',  icon: '🌧️', title: amb.type === 'rain' ? '关闭细雨白噪音' : '开启细雨白噪音', sub: '切换环境白噪音', keywords: 'rain ambience 白噪音 细雨 声音', run: () => { const next = amb.type === 'rain' ? 'none' : 'rain'; setAmbience(next); void Prefs.set('ambienceType', next); toast.info(next === 'none' ? '已关闭白噪音' : '已开启细雨白噪音'); } },
    { id: 'amb-off',   icon: '🔇', title: '关闭环境白噪音',       sub: '静音当前背景声效',               keywords: 'mute off 静音 关闭 声音',   run: () => { setAmbience('none'); void Prefs.set('ambienceType', 'none'); toast.info('已关闭白噪音'); } },
    { id: 'settings',  icon: '⚙️', title: '打开偏好设置',         sub: '外观、桌面布局、组件与字体',     keywords: 'settings prefs 设置 偏好',  run: () => bus.dispatchEvent(new CustomEvent('settings:open', { detail: 'appearance' })) },
    { id: 'sync',      icon: '☁️', title: '云同步与书签导入',     sub: 'GitHub Gist 同步 / 书签导入',    keywords: 'sync gist backup bookmark 同步 书签 备份', run: () => bus.dispatchEvent(new CustomEvent('settings:open', { detail: 'about' })) },
    { id: 'shortcuts', icon: '⌨️', title: '查看快捷键速查表',     sub: '一览全站常用键盘快捷键',         keywords: 'shortcut key 快捷键 帮助',  run: () => openShortcutsModal() },
  ];
}

export function closeShortcutsModal() {
  if (!shortcutsBackdrop) return;
  const ref = shortcutsBackdrop;
  shortcutsBackdrop = null;
  syncOverlayFocusState();
  ref.classList.remove('is-open');
  window.setTimeout(() => ref.remove(), 200);
}

export function openShortcutsModal() {
  if (shortcutsBackdrop) { closeShortcutsModal(); return; }
  closeCommandPalette();

  const sections = SHORTCUT_GROUPS.map((grp) =>
    el('div', { class: 'shortcuts-group' },
      el('div', { class: 'shortcuts-group-title', text: grp.title }),
      el('div', { class: 'shortcuts-list' },
        grp.items.map((row) =>
          el('div', { class: 'shortcuts-row' },
            el('span', { class: 'shortcuts-desc', text: row.desc }),
            el('div', { class: 'shortcuts-keys' },
              row.keys.map((k) => el('kbd', { class: 'shortcuts-kbd', text: k }))
            )
          )
        )
      )
    )
  );

  const shell = el('div', { class: 'rb-modal-shell shortcuts-shell', role: 'dialog', 'aria-modal': 'true', 'aria-label': '快捷键速查表' },
    el('div', { class: 'shortcuts-header' },
      el('div', { class: 'shortcuts-title-wrap' },
        el('h2', { class: 'shortcuts-title', text: '快捷键速查表' }),
        el('span', { class: 'shortcuts-sub', text: '按 ? 随时呼出' })
      ),
      el('button', {
        type: 'button',
        class: 'rb-modal-close-btn',
        'aria-label': '关闭快捷键速查表',
        title: '关闭 (Esc)',
        text: '×',
        onClick: closeShortcutsModal,
      })
    ),
    el('div', { class: 'shortcuts-body' }, ...sections)
  );
  shell.addEventListener('click', (e) => e.stopPropagation());

  shortcutsBackdrop = el('div', { class: 'rb-drawer-backdrop shortcuts-backdrop' }, shell);
  shortcutsBackdrop.addEventListener('click', closeShortcutsModal);
  document.body.appendChild(shortcutsBackdrop);
  syncOverlayFocusState();
  requestAnimationFrame(() => shortcutsBackdrop?.classList.add('is-open'));
}

export function closeCommandPalette() {
  if (!paletteBackdrop) return;
  const ref = paletteBackdrop;
  paletteBackdrop = null;
  syncOverlayFocusState();
  ref.classList.remove('is-open');
  window.setTimeout(() => ref.remove(), 180);
}

export async function openCommandPalette() {
  if (paletteBackdrop) { closeCommandPalette(); return; }
  closeShortcutsModal();

  const sites = await loadLocalSites();
  const commands = buildCommands();
  let visibleEntries = [];
  let activeIdx = 0;

  const searchInput = el('input', {
    type: 'text',
    class: 'cmd-palette-input',
    placeholder: '输入指令或搜索桌面/Dock 站点…',
    autocomplete: 'off',
    spellcheck: 'false',
  });
  const listEl = el('div', { class: 'cmd-palette-list', role: 'listbox' });

  const setActive = (idx) => {
    if (!visibleEntries.length) { activeIdx = -1; return; }
    activeIdx = (idx + visibleEntries.length) % visibleEntries.length;
    visibleEntries.forEach((entry, i) => entry.node.classList.toggle('is-active', i === activeIdx));
    visibleEntries[activeIdx]?.node.scrollIntoView({ block: 'nearest' });
  };

  const executeEntry = (entry, newTab = false) => {
    if (!entry) return;
    closeCommandPalette();
    entry.run(newTab);
  };

  const renderList = () => {
    const q = searchInput.value.trim().toLowerCase();
    listEl.textContent = '';
    visibleEntries = [];

    const matchedCmds = commands.filter((c) =>
      !q || c.title.toLowerCase().includes(q) || c.sub.toLowerCase().includes(q) || c.keywords.toLowerCase().includes(q)
    );
    const matchedSites = sites.filter((s) =>
      q ? (s.title.toLowerCase().includes(q) || s.url.toLowerCase().includes(q)) : false
    ).slice(0, 6);

    const addGroup = (label, items) => {
      if (!items.length) return;
      listEl.appendChild(el('div', { class: 'cmd-palette-group', text: label }));
      items.forEach((it) => {
        const idx = visibleEntries.length;
        const node = el('button', {
          type: 'button',
          class: 'cmd-palette-item',
          role: 'option',
          onMouseenter: () => setActive(idx),
          onClick: (e) => executeEntry(entry, e.ctrlKey || e.metaKey),
        },
          el('span', { class: 'cmd-palette-ico', text: it.icon }),
          el('div', { class: 'cmd-palette-copy' },
            el('span', { class: 'cmd-palette-title', text: it.title }),
            el('span', { class: 'cmd-palette-sub', text: it.sub })
          ),
          it.badge ? el('span', { class: 'cmd-palette-badge', text: it.badge }) : null
        );
        const entry = { node, run: it.run };
        visibleEntries.push(entry);
        listEl.appendChild(node);
      });
    };

    if (matchedSites.length) {
      addGroup('本地站点直达', matchedSites.map((s) => {
        let host = s.url;
        try { host = new URL(s.url).hostname.replace(/^www\./, ''); } catch { /* ignore */ }
        return {
          icon: '⚡',
          title: s.title,
          sub: host,
          badge: s.tag,
          run: (newTab) => {
            if (newTab) window.open(s.url, '_blank', 'noopener');
            else window.location.href = s.url;
          },
        };
      }));
    }

    addGroup('快捷指令', matchedCmds.map((c) => ({
      icon: c.icon,
      title: c.title,
      sub: c.sub,
      badge: '指令',
      run: () => c.run(),
    })));

    if (!visibleEntries.length) {
      listEl.appendChild(el('div', { class: 'cmd-palette-empty', text: '未找到匹配的指令或站点' }));
      activeIdx = -1;
      return;
    }
    setActive(0);
  };

  searchInput.addEventListener('input', renderList);
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(activeIdx + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(activeIdx - 1); }
    else if (e.key === 'Enter') { e.preventDefault(); executeEntry(visibleEntries[activeIdx], e.ctrlKey || e.metaKey); }
    else if (e.key === 'Escape') { e.preventDefault(); closeCommandPalette(); }
  });

  const shell = el('div', { class: 'rb-modal-shell cmd-palette-shell', role: 'dialog', 'aria-modal': 'true', 'aria-label': '全局命令面板' },
    el('div', { class: 'cmd-palette-head' },
      el('span', { class: 'cmd-palette-search-ico', html: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>' }),
      searchInput,
      el('kbd', { class: 'shortcuts-kbd', text: 'Esc' })
    ),
    listEl,
    el('div', { class: 'cmd-palette-foot' },
      el('span', { text: '↑↓ 选择 · Enter 执行 · Ctrl+Enter 新标签打开' })
    )
  );
  shell.addEventListener('click', (e) => e.stopPropagation());

  paletteBackdrop = el('div', { class: 'rb-drawer-backdrop cmd-palette-backdrop' }, shell);
  paletteBackdrop.addEventListener('click', closeCommandPalette);
  document.body.appendChild(paletteBackdrop);
  syncOverlayFocusState();

  renderList();
  requestAnimationFrame(() => {
    paletteBackdrop?.classList.add('is-open');
    searchInput.focus();
  });
}

export function initCommandPalette() {
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      void openCommandPalette();
      return;
    }
    if (e.key === 'Escape') {
      if (paletteBackdrop) { closeCommandPalette(); return; }
      if (shortcutsBackdrop) { closeShortcutsModal(); return; }
    }
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || document.activeElement?.isContentEditable) return;
    if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      openShortcutsModal();
    }
  });
}
