// 37°NAV — 智能搜索栏（横向多引擎 / 自定义引擎 / 快捷前缀 / 本地站点直达 / 即时计算 / 历史与联想）
import { Prefs, Store } from './storage.js';
import { t } from './i18n.js';
import { safeInject, sanitizeUrl, isValidSearchUrl } from './utils.js';
import { toast } from './toast.js';
import { DOM } from './dom.js';
import { bus } from './event-bus.js';
import { el, collectLocalSites } from './ui-shared.js';

const HISTORY_KEY = '37nav_search_history_v1';
const CUSTOM_ENGINES_KEY = '37nav_custom_engines_v1';
const MAX_HISTORY = 10;

const svgData = (inner) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${inner}</svg>`)}`;

const FALLBACK_ICON = svgData('<circle cx="11" cy="11" r="7.5" fill="none" stroke="rgba(255,255,255,0.75)" stroke-width="2"/><line x1="20" y1="20" x2="16.5" y2="16.5" stroke="rgba(255,255,255,0.75)" stroke-width="2" stroke-linecap="round"/>');
const CUSTOM_ICON = svgData('<circle cx="12" cy="12" r="8.5" fill="none" stroke="#38bdf8" stroke-width="1.9"/><path d="M12 3.5a13 13 0 0 1 0 17M12 3.5a13 13 0 0 0 0 17M4 12h16" fill="none" stroke="#38bdf8" stroke-width="1.5"/>');
const SEARCH_BTN_SVG = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>';
const SEND_BTN_SVG = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>';

const ENGINE_GROUPS = [
  { id: 'search', label: () => t('search.group.search') || '网页搜索' },
  { id: 'ai',     label: () => t('search.group.ai') || 'AI 助手' },
  { id: 'site',   label: () => '常用站内' },
];

const GOOGLE_ICON = svgData('<path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>');
const CHATGPT_ICON = svgData('<rect width="24" height="24" rx="6" fill="#10A37F"/><path fill="#ffffff" transform="translate(2.4 2.4) scale(0.8)" d="M22.282 9.821a5.985 5.985 0 0 0-.516-4.91 6.046 6.046 0 0 0-6.51-2.9A6.065 6.065 0 0 0 4.981 4.18a5.985 5.985 0 0 0-3.998 2.9 6.046 6.046 0 0 0 .743 7.097 5.98 5.98 0 0 0 .51 4.911 6.051 6.051 0 0 0 6.515 2.9A5.985 5.985 0 0 0 13.26 24a6.056 6.056 0 0 0 5.772-4.206 5.99 5.99 0 0 0 3.997-2.9 6.056 6.056 0 0 0-.747-7.073zM13.26 22.43a4.476 4.476 0 0 1-2.876-1.04l.141-.081 4.779-2.758a.795.795 0 0 0 .392-.681v-6.737l2.02 1.168a.071.071 0 0 1 .038.052v5.583a4.504 4.504 0 0 1-4.494 4.494zM3.6 18.304a4.47 4.47 0 0 1-.535-3.014l.142.085 4.783 2.759a.771.771 0 0 0 .78 0l5.843-3.369v2.332a.08.08 0 0 1-.033.062L9.74 19.95a4.5 4.5 0 0 1-6.14-1.646zM2.34 7.896a4.485 4.485 0 0 1 2.366-1.973V11.6a.766.766 0 0 0 .388.676l5.815 3.355-2.02 1.168a.076.076 0 0 1-.071 0l-4.83-2.786A4.504 4.504 0 0 1 2.34 7.872zm16.597 3.855l-5.833-3.387L15.119 7.2a.076.076 0 0 1 .071 0l4.83 2.791a4.494 4.494 0 0 1-.676 8.105v-5.678a.79.79 0 0 0-.407-.667zm2.01-3.023l-.141-.085-4.774-2.782a.776.776 0 0 0-.785 0L9.409 9.23V6.897a.066.066 0 0 1 .028-.061l4.83-2.787a4.5 4.5 0 0 1 6.68 4.66zm-12.64 4.135l-2.02-1.164a.08.08 0 0 1-.038-.057V6.075a4.5 4.5 0 0 1 7.375-3.453l-.142.08L8.704 5.46a.795.795 0 0 0-.393.681zm1.097-2.365l2.602-1.5 2.607 1.5v2.999l-2.597 1.5-2.607-1.5z"/>');

const BUILTIN_ENGINES = [
  { id: 'default',     name: 'Google',     group: 'search', bangs: ['g'],       url: 'https://www.google.com/search?q=%s', icon: GOOGLE_ICON },
  { id: 'bing',        name: 'Bing',       group: 'search', bangs: ['bi'],      url: 'https://www.bing.com/search?q=%s',   icon: svgData('<path fill="#38bdf8" d="M5 3v15.5l4.2 2.5L19 15.6v-4.2l-6.6-2.3 1.4 3.6 2.2.8-6.8 3.9V4.8L5 3z"/>') },
  { id: 'duckduckgo',  name: 'DuckDuckGo', group: 'search', bangs: ['ddg'],     url: 'https://duckduckgo.com/?q=%s',       icon: 'https://cdn.simpleicons.org/duckduckgo/DE5833' },
  { id: 'baidu',       name: '百度',       group: 'search', bangs: ['b', 'bd'], url: 'https://www.baidu.com/s?wd=%s',      icon: 'https://cdn.simpleicons.org/baidu/2932E1' },

  { id: 'chatgpt',     name: 'ChatGPT',    group: 'ai',     bangs: ['gpt'],     url: 'https://chatgpt.com/?q=%s',          icon: CHATGPT_ICON },
  { id: 'gemini',      name: 'Gemini',     group: 'ai',     bangs: ['gem'],     url: 'https://gemini.google.com/app?q=%s', icon: 'https://cdn.simpleicons.org/googlegemini/8E75B2' },
  { id: 'claude',      name: 'Claude',     group: 'ai',     bangs: ['cl'],      url: 'https://claude.ai/new?q=%s',         icon: 'https://cdn.simpleicons.org/claude/D97757' },
  { id: 'perplexity',  name: 'Perplexity', group: 'ai',     bangs: ['px'],      url: 'https://www.perplexity.ai/search?q=%s', icon: 'https://cdn.simpleicons.org/perplexity/20B8CD' },
  { id: 'grok',        name: 'Grok',       group: 'ai',     bangs: ['gk'],      url: 'https://grok.com/?q=%s',             icon: 'https://cdn.simpleicons.org/x/ffffff' },
  { id: 'deepseek',    name: 'DeepSeek',   group: 'ai',     bangs: ['ds'],      url: 'https://chat.deepseek.com/', copyPrompt: true, icon: 'https://cdn.simpleicons.org/deepseek/4D6BFE' },

  { id: 'github',      name: 'GitHub',     group: 'site',   bangs: ['gh'],      url: 'https://github.com/search?q=%s',     icon: 'https://cdn.simpleicons.org/github/ffffff' },
  { id: 'bilibili',    name: 'Bilibili',   group: 'site',   bangs: ['bl', 'bili'], url: 'https://search.bilibili.com/all?keyword=%s', icon: 'https://cdn.simpleicons.org/bilibili/00A1D6' },
  { id: 'zhihu',       name: '知乎',       group: 'site',   bangs: ['zh'],      url: 'https://www.zhihu.com/search?type=content&q=%s', icon: 'https://cdn.simpleicons.org/zhihu/0066FF' },
  { id: 'xiaohongshu', name: '小红书',     group: 'site',   bangs: ['xhs'],     url: 'https://www.xiaohongshu.com/search_result?keyword=%s', icon: 'https://cdn.simpleicons.org/xiaohongshu/FF2442' },
];

const TAB_CYCLE_IDS = ['default', 'bing', 'baidu', 'chatgpt', 'deepseek', 'github'];

let customEngines = [];
let activeEngine = BUILTIN_ENGINES[0];
let focusIdx = 0;
let rafA = 0;
let rafB = 0;
let focusTimer = 0;

// Dropdown & live suggest state
let dropdownEl = null;
let clearBtn = null;
let kbdHintEl = null;
let aiBadgeEl = null;
let ddItems = [];
let ddActiveIdx = -1;
let suggestTimer = 0;
let suggestSeq = 0;
let latestSuggestions = [];
let localSitesCache = [];
let localSitesLoadedAt = 0;

/* ── 存储辅助 ── */
function loadHistory() {
  try {
    const raw = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    return Array.isArray(raw) ? raw.filter((s) => typeof s === 'string' && s.trim()) : [];
  } catch { return []; }
}

function saveHistory(list) {
  try { localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, MAX_HISTORY))); } catch { /* ignore */ }
}

function pushHistory(term) {
  const q = String(term || '').trim();
  if (!q || q.length > 120) return;
  const next = [q, ...loadHistory().filter((item) => item !== q)].slice(0, MAX_HISTORY);
  saveHistory(next);
}

function removeHistoryItem(term) {
  saveHistory(loadHistory().filter((item) => item !== term));
}

function loadCustomEngines() {
  try {
    const raw = JSON.parse(localStorage.getItem(CUSTOM_ENGINES_KEY) || '[]');
    if (!Array.isArray(raw)) return [];
    return raw.filter((e) => e && typeof e.id === 'string' && typeof e.name === 'string' && typeof e.url === 'string');
  } catch { return []; }
}

function saveCustomEngines(list) {
  customEngines = list;
  try { localStorage.setItem(CUSTOM_ENGINES_KEY, JSON.stringify(list)); } catch { /* ignore */ }
}

const getAllEngines = () => [...BUILTIN_ENGINES, ...customEngines];
const findEngine = (id) => getAllEngines().find((e) => e.id === id) || BUILTIN_ENGINES[0];
const isAiEngine = (engine) => engine?.group === 'ai';
const getOptions = () => Array.from(DOM.enginePicker?.querySelectorAll('.engine-option') || []);
const isPickerOpen = () => DOM.enginePicker?.classList.contains('is-open') === true;
const isDropdownOpen = () => dropdownEl?.classList.contains('is-open') === true;

/* ── 安全算术表达式求值（零 eval / 兼容严格 CSP） ── */
function evaluateMath(raw) {
  const expr = String(raw || '').trim().replace(/×/g, '*').replace(/÷/g, '/').replace(/（/g, '(').replace(/）/g, ')');
  if (!expr || expr.length > 64) return null;
  if (!/[+\-*/%^]/.test(expr) || !/^[\d\s.+\-*/()%^]+$/.test(expr)) return null;
  if (/^[+-]?\d+(\.\d+)?$/.test(expr)) return null;

  const tokens = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (/\d|\./.test(ch)) {
      let num = '';
      while (i < expr.length && /[\d.]/.test(expr[i])) num += expr[i++];
      if (num.split('.').length > 2 || num === '.') return null;
      tokens.push({ type: 'num', val: Number(num) });
    } else if ('+-*/%^()'.includes(ch)) {
      tokens.push({ type: 'op', val: ch });
      i++;
    } else {
      return null;
    }
  }
  if (!tokens.length) return null;

  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseExpr() {
    let left = parseTerm();
    while (peek()?.type === 'op' && (peek().val === '+' || peek().val === '-')) {
      const op = consume().val;
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseTerm() {
    let left = parsePower();
    while (peek()?.type === 'op' && (peek().val === '*' || peek().val === '/' || peek().val === '%')) {
      const op = consume().val;
      const right = parsePower();
      if (op === '*') left *= right;
      else if (op === '/') left = right === 0 ? NaN : left / right;
      else left = right === 0 ? NaN : left % right;
    }
    return left;
  }

  function parsePower() {
    let base = parseUnary();
    if (peek()?.type === 'op' && peek().val === '^') {
      consume();
      base = Math.pow(base, parsePower());
    }
    return base;
  }

  function parseUnary() {
    if (peek()?.type === 'op' && (peek().val === '+' || peek().val === '-')) {
      const op = consume().val;
      const val = parseUnary();
      return op === '-' ? -val : val;
    }
    if (peek()?.type === 'op' && peek().val === '(') {
      consume();
      const val = parseExpr();
      if (peek()?.type !== 'op' || peek().val !== ')') return NaN;
      consume();
      return val;
    }
    if (peek()?.type === 'num') return consume().val;
    return NaN;
  }

  const result = parseExpr();
  if (pos !== tokens.length || !Number.isFinite(result)) return null;
  return Number(result.toFixed(8)).toString();
}

/* ── 本地桌面 + Dock 站点索引 ── */
async function ensureLocalSites() {
  if (Date.now() - localSitesLoadedAt < 5000 && localSitesCache.length) return localSitesCache;
  localSitesCache = await collectLocalSites(Store);
  localSitesLoadedAt = Date.now();
  return localSitesCache;
}

function matchLocalSites(query) {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return localSitesCache
    .filter((s) => s.title.toLowerCase().includes(q) || s.url.toLowerCase().includes(q))
    .slice(0, 4);
}

/* ── 实时搜索联想（百度 JSONP，无 CORS 限制，超时静默降级） ── */
function fetchJsonpSuggestions(query) {
  return new Promise((resolve) => {
    const cbName = `__37nav_sug_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
    let settled = false;
    const script = document.createElement('script');

    const cleanup = () => {
      if (window[cbName]) delete window[cbName];
      script.remove();
    };

    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve([]);
    }, 1500);

    window[cbName] = (data) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanup();
      const list = Array.isArray(data?.s) ? data.s.filter((x) => typeof x === 'string' && x.trim()) : [];
      resolve(list.slice(0, 6));
    };

    script.onerror = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanup();
      resolve([]);
    };

    script.src = `https://suggestion.baidu.com/su?wd=${encodeURIComponent(query)}&p=3&cb=${cbName}`;
    document.head.appendChild(script);
  });
}

/* ── UI 同步 ── */
function syncLayerElevation() {
  const active = document.activeElement === DOM.searchInput || isPickerOpen() || isDropdownOpen();
  document.body.classList.toggle('search-picker-open', isPickerOpen() || isDropdownOpen());
  document.body.classList.toggle('search-focus-active', active);
}

function syncSubmitAndPlaceholder() {
  const input = DOM.searchInput;
  const submit = DOM.searchSubmit;
  const ai = isAiEngine(activeEngine);
  const val = input?.value || '';
  const hasVal = val.trim().length > 0;

  if (input) {
    input.placeholder = val.startsWith('http')
      ? (t('search.navigate') || '前往网址...')
      : (ai ? (t('search.messagePrefix', { name: activeEngine.name }) || `向 ${activeEngine.name} 提问...`) : (t('search.placeholder') || '搜索任何内容，或输入 g / gh / gpt + 空格...'));
  }
  if (submit) {
    safeInject(submit, ai ? SEND_BTN_SVG : SEARCH_BTN_SVG);
    submit.setAttribute('aria-label', ai ? activeEngine.name : '网页搜索');
    submit.title = ai ? activeEngine.name : '网页搜索';
  }
  if (clearBtn) {
    clearBtn.classList.toggle('is-visible', hasVal);
  }
  if (kbdHintEl) {
    const showHint = !hasVal && document.activeElement !== input;
    kbdHintEl.classList.toggle('is-visible', showHint);
  }
  if (aiBadgeEl) {
    aiBadgeEl.classList.toggle('is-visible', ai);
    aiBadgeEl.textContent = ai ? 'AI' : '';
  }
  DOM.searchWrapper?.classList.toggle('is-ai-engine', ai);
}

function updateActiveOptionUI() {
  getOptions().forEach((btn, idx) => {
    const selected = btn.dataset.engineId === activeEngine.id;
    btn.classList.toggle('active', selected);
    btn.setAttribute('aria-selected', String(selected));
    if (selected) focusIdx = idx;
  });
}

function applyEngine(engine, persist = true) {
  activeEngine = engine;
  if (persist) Prefs.set('searchEngine', engine.id);
  DOM.engineBtn?.setAttribute('aria-label', `选择搜索引擎，当前：${engine.name}`);
  DOM.engineBtn?.setAttribute('title', `${engine.name}（空输入按 Tab 切换）`);
  const img = DOM.engineIcon;
  if (img) {
    img.onerror = () => { img.onerror = null; img.src = FALLBACK_ICON; };
    img.src = engine.icon || FALLBACK_ICON;
    img.alt = engine.name;
  }
  syncSubmitAndPlaceholder();
  updateActiveOptionUI();
}

/* ── 引擎切换面板 ── */
function focusOption(nextIdx) {
  const opts = getOptions();
  if (!opts.length) return;
  focusIdx = (nextIdx + opts.length) % opts.length;
  opts.forEach((o, i) => o.classList.toggle('is-focused', i === focusIdx));
  opts[focusIdx].focus();
}

function openPicker(autoFocus = false) {
  const picker = DOM.enginePicker;
  if (!picker) return;
  closeDropdown();
  cancelAnimationFrame(rafA); cancelAnimationFrame(rafB); clearTimeout(focusTimer);
  picker.setAttribute('aria-hidden', 'false');
  DOM.engineBtn?.classList.add('is-open');
  DOM.engineBtn?.setAttribute('aria-expanded', 'true');
  const idx = getOptions().findIndex((o) => o.dataset.engineId === activeEngine.id);
  focusIdx = idx >= 0 ? idx : 0;
  rafA = requestAnimationFrame(() => {
    rafB = requestAnimationFrame(() => {
      picker.classList.add('is-open');
      syncLayerElevation();
    });
  });
  syncLayerElevation();
  if (autoFocus) focusTimer = window.setTimeout(() => focusOption(focusIdx), 120);
}

function closePicker() {
  const picker = DOM.enginePicker;
  if (!picker) return;
  cancelAnimationFrame(rafA); cancelAnimationFrame(rafB); clearTimeout(focusTimer);
  picker.classList.remove('is-open');
  picker.setAttribute('aria-hidden', 'true');
  DOM.engineBtn?.classList.remove('is-open');
  DOM.engineBtn?.setAttribute('aria-expanded', 'false');
  getOptions().forEach((o) => o.classList.remove('is-focused'));
  syncLayerElevation();
}

function buildPicker() {
  const picker = DOM.enginePicker;
  if (!picker) return;
  picker.textContent = '';
  picker.setAttribute('role', 'listbox');
  picker.setAttribute('aria-hidden', 'true');

  let optIdx = 0;
  const all = getAllEngines();
  const sections = ENGINE_GROUPS.map((grp) => {
    const list = el('div', { class: 'engine-picker-list' });
    all.filter((e) => e.group === grp.id).forEach((eng) => {
      const myIdx = optIdx++;
      const iconImg = el('img', { src: eng.icon || CUSTOM_ICON, alt: eng.name, width: 18, height: 18 });
      iconImg.onerror = () => { iconImg.onerror = null; iconImg.src = FALLBACK_ICON; };
      const btn = el('button', {
        type: 'button',
        class: `engine-option${eng.isCustom ? ' is-custom' : ''}`,
        role: 'option',
        dataset: { engineId: eng.id },
        style: { '--engine-option-delay': `${Math.min(myIdx * 14, 150)}ms` },
        onFocus: () => {
          focusIdx = myIdx;
          getOptions().forEach((o, i) => o.classList.toggle('is-focused', i === myIdx));
        },
        onClick: () => {
          applyEngine(eng, true);
          closePicker();
          DOM.searchInput?.focus();
        },
      }, iconImg, el('span', { text: eng.name }));

      if (eng.bangs?.length) {
        btn.appendChild(el('kbd', { class: 'engine-bang-tag', text: eng.bangs[0] }));
      }
      if (eng.isCustom) {
        const del = el('span', {
          class: 'engine-custom-del',
          title: '删除自定义引擎',
          text: '×',
          onClick: (e) => {
            e.stopPropagation();
            const next = customEngines.filter((c) => c.id !== eng.id);
            saveCustomEngines(next);
            if (activeEngine.id === eng.id) applyEngine(BUILTIN_ENGINES[0], true);
            buildPicker();
            toast.info(`已删除引擎「${eng.name}」`);
          },
        });
        btn.appendChild(del);
      }
      list.appendChild(btn);
    });
    return el('div', { class: 'engine-picker-section' },
      el('div', { class: 'engine-picker-title', text: grp.label() }),
      list
    );
  });

  // 自定义引擎内联添加区
  const nameInput = el('input', { type: 'text', class: 'engine-add-input', placeholder: '引擎名称（如 MDN）', maxlength: '24' });
  const urlInput = el('input', { type: 'text', class: 'engine-add-input is-url', placeholder: '搜索 URL（用 %s 代替关键词）' });
  const addForm = el('form', { class: 'engine-add-form' },
    nameInput,
    urlInput,
    el('button', { type: 'submit', class: 'engine-add-submit', text: '保存' })
  );
  addForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = nameInput.value.trim();
    const rawUrl = urlInput.value.trim();
    if (!name || !rawUrl) { toast.error('请填写引擎名称和搜索 URL'); return; }
    if (!/^https?:\/\//i.test(rawUrl)) { toast.error('URL 须以 http:// 或 https:// 开头'); return; }
    const id = `custom_${Date.now().toString(36)}`;
    const nextEngine = { id, name, group: 'site', url: rawUrl, icon: CUSTOM_ICON, isCustom: true };
    saveCustomEngines([...customEngines, nextEngine]);
    buildPicker();
    applyEngine(nextEngine, true);
    toast.success(`已添加搜索引擎「${name}」`);
  });

  const addToggleBtn = el('button', {
    type: 'button',
    class: 'engine-add-toggle',
    text: '+ 添加自定义搜索引擎',
    onClick: () => {
      const opening = !addForm.classList.contains('is-open');
      addForm.classList.toggle('is-open', opening);
      if (opening) nameInput.focus();
    },
  });

  const footer = el('div', { class: 'engine-picker-footer' },
    addToggleBtn,
    el('span', { class: 'engine-picker-tip', text: '支持前缀指令 + 空格秒切（如 gh / bl / gpt）' }),
    addForm
  );

  picker.appendChild(el('div', { class: 'engine-picker-grid' }, ...sections, footer));
  updateActiveOptionUI();
}

/* ── 智能下拉面板（计算器 / 本地站点 / 联想 / 历史） ── */
function closeDropdown() {
  if (!dropdownEl) return;
  dropdownEl.classList.remove('is-open');
  dropdownEl.setAttribute('aria-hidden', 'true');
  ddActiveIdx = -1;
  syncLayerElevation();
}

function setDropdownActive(nextIdx) {
  if (!ddItems.length) { ddActiveIdx = -1; return; }
  if (nextIdx < -1) nextIdx = ddItems.length - 1;
  if (nextIdx >= ddItems.length) nextIdx = -1;
  ddActiveIdx = nextIdx;
  ddItems.forEach((entry, idx) => {
    entry.el.classList.toggle('is-active', idx === ddActiveIdx);
  });
  if (ddActiveIdx >= 0) {
    ddItems[ddActiveIdx].el.scrollIntoView({ block: 'nearest' });
  }
}

function renderDropdown() {
  if (!dropdownEl) return;
  const query = (DOM.searchInput?.value || '').trim();
  dropdownEl.innerHTML = '';
  ddItems = [];
  ddActiveIdx = -1;

  const frag = document.createDocumentFragment();

  const registerItem = (node, onSelect) => {
    const idx = ddItems.length;
    node.addEventListener('mouseenter', () => setDropdownActive(idx));
    node.addEventListener('mousedown', (e) => {
      e.preventDefault();
      onSelect(e.ctrlKey || e.metaKey);
    });
    ddItems.push({ el: node, onSelect });
    return node;
  };

  // 1. 即时算术计算器
  const calcRes = query ? evaluateMath(query) : null;
  if (calcRes !== null) {
    const calcNode = el('div', { class: 'search-dd-item is-calc' },
      el('span', { class: 'search-dd-icon', text: '🧮' }),
      el('div', { class: 'search-dd-copy' },
        el('span', { class: 'search-dd-title', text: `= ${calcRes}` }),
        el('span', { class: 'search-dd-sub', text: `${query} · 点击或回车复制结果` })
      ),
      el('span', { class: 'search-dd-tag', text: '计算' })
    );
    frag.appendChild(registerItem(calcNode, () => {
      navigator.clipboard?.writeText(calcRes).catch(() => {});
      toast.success(`已复制计算结果：${calcRes}`);
      closeDropdown();
    }));
  }

  // 2. 本地桌面/Dock 站点直达
  const localMatches = query ? matchLocalSites(query) : [];
  if (localMatches.length) {
    frag.appendChild(el('div', { class: 'search-dd-section-title', text: '本地站点直达' }));
    localMatches.forEach((site) => {
      let host = site.url;
      try { host = new URL(site.url).hostname.replace(/^www\./, ''); } catch { /* ignore */ }
      const item = el('div', { class: 'search-dd-item is-local' },
        el('span', { class: 'search-dd-icon', text: '⚡' }),
        el('div', { class: 'search-dd-copy' },
          el('span', { class: 'search-dd-title', text: site.title }),
          el('span', { class: 'search-dd-sub', text: host })
        ),
        el('span', { class: 'search-dd-tag', text: site.source })
      );
      frag.appendChild(registerItem(item, (newTab) => {
        closeDropdown();
        if (newTab) window.open(site.url, '_blank', 'noopener');
        else window.location.href = site.url;
      }));
    });
  }

  // 3. 实时搜索联想词
  if (query && latestSuggestions.length) {
    frag.appendChild(el('div', { class: 'search-dd-section-title', text: '搜索建议' }));
    latestSuggestions.forEach((sug) => {
      const item = el('div', { class: 'search-dd-item' },
        el('span', { class: 'search-dd-icon', text: '🔍' }),
        el('div', { class: 'search-dd-copy' },
          el('span', { class: 'search-dd-title', text: sug })
        )
      );
      frag.appendChild(registerItem(item, (newTab) => {
        if (DOM.searchInput) DOM.searchInput.value = sug;
        runQuery(sug, newTab);
      }));
    });
  }

  // 4. 搜索历史（空输入时展示，或过滤匹配历史）
  const history = loadHistory();
  const filteredHistory = query
    ? history.filter((h) => h.toLowerCase().includes(query.toLowerCase()) && !latestSuggestions.includes(h)).slice(0, 4)
    : history.slice(0, 8);

  if (filteredHistory.length) {
    const header = el('div', { class: 'search-dd-section-row' },
      el('span', { class: 'search-dd-section-title', text: '最近搜索' }),
      el('button', {
        type: 'button',
        class: 'search-dd-clear-all',
        text: '清空',
        onMousedown: (e) => {
          e.preventDefault();
          e.stopPropagation();
          saveHistory([]);
          renderDropdown();
        },
      })
    );
    frag.appendChild(header);

    filteredHistory.forEach((term) => {
      const delBtn = el('button', {
        type: 'button',
        class: 'search-dd-del',
        title: '移除此条记录',
        text: '×',
        onMousedown: (e) => {
          e.preventDefault();
          e.stopPropagation();
          removeHistoryItem(term);
          renderDropdown();
        },
      });
      const item = el('div', { class: 'search-dd-item is-history' },
        el('span', { class: 'search-dd-icon', text: '🕒' }),
        el('div', { class: 'search-dd-copy' },
          el('span', { class: 'search-dd-title', text: term })
        ),
        delBtn
      );
      frag.appendChild(registerItem(item, (newTab) => {
        if (DOM.searchInput) DOM.searchInput.value = term;
        runQuery(term, newTab);
      }));
    });
  }

  if (!ddItems.length) {
    closeDropdown();
    return;
  }

  dropdownEl.appendChild(frag);
  dropdownEl.classList.add('is-open');
  dropdownEl.setAttribute('aria-hidden', 'false');
  syncLayerElevation();
}

function scheduleSuggestions(query) {
  clearTimeout(suggestTimer);
  const q = query.trim();
  if (!q || evaluateMath(q) !== null || /^https?:\/\//i.test(q)) {
    latestSuggestions = [];
    renderDropdown();
    return;
  }
  renderDropdown();
  const seq = ++suggestSeq;
  suggestTimer = window.setTimeout(async () => {
    const list = await fetchJsonpSuggestions(q);
    if (seq !== suggestSeq) return;
    if ((DOM.searchInput?.value || '').trim() !== q) return;
    latestSuggestions = list;
    if (document.activeElement === DOM.searchInput && !isPickerOpen()) {
      renderDropdown();
    }
  }, 220);
}

/* ── Bang 快捷前缀识别（输入如 "gh " 立刻切引擎） ── */
function tryBangSwitch(rawValue) {
  if (!rawValue.endsWith(' ')) return false;
  const key = rawValue.trim().toLowerCase();
  if (!key || key.includes(' ')) return false;
  const matched = getAllEngines().find((e) => Array.isArray(e.bangs) && e.bangs.includes(key));
  if (!matched) return false;
  applyEngine(matched, true);
  if (DOM.searchInput) DOM.searchInput.value = '';
  latestSuggestions = [];
  syncSubmitAndPlaceholder();
  renderDropdown();
  toast.info(`已切换至 ${matched.name}`);
  return true;
}

/* ── 执行搜索跳转 ── */
function buildSearchUrl(engine, query) {
  const tpl = engine?.url || 'https://www.google.com/search?q=%s';
  if (tpl.includes('%s')) return tpl.replace(/%s/g, encodeURIComponent(query));
  if (tpl.includes('?') || tpl.endsWith('=')) return tpl + encodeURIComponent(query);
  return tpl;
}

function runQuery(raw, openInNewTab = false) {
  const q = String(raw || '').trim();
  if (!q) return;
  closeDropdown();

  try {
    const maybeUrl = sanitizeUrl(q);
    if (isValidSearchUrl(maybeUrl)) {
      if (openInNewTab) window.open(maybeUrl, '_blank', 'noopener');
      else window.location.href = maybeUrl;
      return;
    }

    pushHistory(q);
    const targetUrl = buildSearchUrl(activeEngine, q);

    if (activeEngine?.copyPrompt) {
      navigator.clipboard?.writeText(q).catch(() => {});
      toast.info(`已复制提问内容，进入 ${activeEngine.name} 后可直接粘贴`);
    }

    if (openInNewTab) {
      window.open(targetUrl, '_blank', 'noopener');
    } else {
      window.location.href = targetUrl;
    }
  } catch {
    toast.error('搜索跳转失败，请重试');
  }
}

/* ── 注入增强控件（AI 徽标、清空按钮、/ 提示、智能下拉容器） ── */
function mountEnhancements() {
  const wrapper = DOM.searchWrapper;
  const submit = DOM.searchSubmit;
  const section = document.getElementById('search-section');
  if (!wrapper || !submit) return;

  if (!aiBadgeEl) {
    aiBadgeEl = el('span', { class: 'search-ai-badge', 'aria-hidden': 'true' });
    wrapper.insertBefore(aiBadgeEl, DOM.searchInput);
  }

  if (!kbdHintEl) {
    kbdHintEl = el('kbd', { class: 'search-kbd-hint', title: '按 / 键快速聚焦搜索', text: '/' });
    wrapper.insertBefore(kbdHintEl, submit);
  }

  if (!clearBtn) {
    clearBtn = el('button', {
      type: 'button',
      class: 'search-clear-btn',
      'aria-label': '清空输入',
      title: '清空输入',
      html: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
      onClick: () => {
        if (DOM.searchInput) {
          DOM.searchInput.value = '';
          DOM.searchInput.focus();
        }
        latestSuggestions = [];
        syncSubmitAndPlaceholder();
        renderDropdown();
      },
    });
    wrapper.insertBefore(clearBtn, submit);
  }

  if (!dropdownEl && section) {
    dropdownEl = el('div', { id: 'search-dropdown', class: 'search-dropdown', role: 'listbox', 'aria-hidden': 'true' });
    section.appendChild(dropdownEl);
  }
}

export async function initSearch() {
  customEngines = loadCustomEngines();
  mountEnhancements();

  const savedId = await Prefs.get('searchEngine');
  const resolved = findEngine(savedId);
  applyEngine(resolved, resolved.id !== savedId);
  buildPicker();

  const { searchInput: input, searchSubmit: submit, engineBtn, searchWrapper } = DOM;

  engineBtn?.addEventListener('click', () => (isPickerOpen() ? closePicker() : openPicker(false)));
  engineBtn?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (isPickerOpen()) closePicker(); else openPicker(true);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
      e.preventDefault();
      if (!isPickerOpen()) openPicker(true); else focusOption(focusIdx + 1);
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
      e.preventDefault();
      if (!isPickerOpen()) openPicker(true); else focusOption(focusIdx - 1);
    }
  });

  DOM.enginePicker?.addEventListener('keydown', (e) => {
    if (!isPickerOpen()) return;
    if (e.target?.tagName === 'INPUT') {
      if (e.key === 'Escape') { e.preventDefault(); closePicker(); engineBtn?.focus(); }
      return;
    }
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); focusOption(focusIdx + 1); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); focusOption(focusIdx - 1); }
    else if (e.key === 'Home') { e.preventDefault(); focusOption(0); }
    else if (e.key === 'End') { e.preventDefault(); focusOption(getOptions().length - 1); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); getOptions()[focusIdx]?.click(); }
    else if (e.key === 'Escape') { e.preventDefault(); closePicker(); engineBtn?.focus(); }
    else if (e.key === 'Tab') closePicker();
  });

  if (input) {
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Tab' && !input.value.trim()) {
        e.preventDefault();
        const idx = TAB_CYCLE_IDS.indexOf(activeEngine.id);
        const nextId = TAB_CYCLE_IDS[(idx + 1) % TAB_CYCLE_IDS.length];
        const nextEng = findEngine(nextId);
        applyEngine(nextEng, true);
        toast.info(`搜索引擎：${nextEng.name}`);
        return;
      }
      if (e.key === 'ArrowDown' && isDropdownOpen()) {
        e.preventDefault();
        setDropdownActive(ddActiveIdx + 1);
        return;
      }
      if (e.key === 'ArrowUp' && isDropdownOpen()) {
        e.preventDefault();
        setDropdownActive(ddActiveIdx - 1);
        return;
      }
      if (e.key === 'Escape') {
        if (isDropdownOpen()) { e.preventDefault(); closeDropdown(); }
        else if (input.value) { e.preventDefault(); input.value = ''; latestSuggestions = []; syncSubmitAndPlaceholder(); }
        else input.blur();
        return;
      }
      if (e.key === 'Enter') {
        if (e.isComposing || e.keyCode === 229) return;
        e.preventDefault();
        const newTab = e.ctrlKey || e.metaKey;
        if (ddActiveIdx >= 0 && ddItems[ddActiveIdx]) {
          ddItems[ddActiveIdx].onSelect(newTab);
        } else {
          runQuery(input.value, newTab);
        }
      }
    });

    input.addEventListener('input', () => {
      if (tryBangSwitch(input.value)) return;
      syncSubmitAndPlaceholder();
      void ensureLocalSites().then(() => scheduleSuggestions(input.value));
    });

    input.addEventListener('focus', () => {
      closePicker();
      syncSubmitAndPlaceholder();
      syncLayerElevation();
      void ensureLocalSites().then(() => renderDropdown());
    });

    input.addEventListener('blur', () => {
      window.setTimeout(() => {
        syncSubmitAndPlaceholder();
        if (document.activeElement !== input) closeDropdown();
        syncLayerElevation();
      }, 150);
    });
  }

  submit?.addEventListener('click', (e) => runQuery(input?.value, e.ctrlKey || e.metaKey));

  document.addEventListener('click', (e) => {
    if (searchWrapper?.contains(e.target) || DOM.enginePicker?.contains(e.target) || dropdownEl?.contains(e.target)) return;
    closePicker();
    closeDropdown();
    if (document.activeElement === DOM.searchInput) DOM.searchInput.blur();
    syncLayerElevation();
  });

  Prefs.onChange((changes) => {
    if ('searchEngine' in changes) applyEngine(findEngine(changes.searchEngine), false);
  });
  bus.addEventListener('themeChanged', () => { closePicker(); closeDropdown(); });
  window.setTimeout(() => searchWrapper?.classList.add('transitions-ready'), 1400);
}