import { Prefs, Store } from './storage.js';
import { DOM } from './dom.js';
import { setLayoutEditMode } from './preferences.js';
import { generateId, sanitizeUrl, isValidUrl, safeInject } from './utils.js';
import { toast } from './toast.js';
import { bus } from './event-bus.js';
import {
  discoverAllCandidatesForPicker,
  truncateByVisualWidth,
  clampFormTitle,
  getTwoGraphemes,
  fallbackTitleFromUrl,
} from './site-meta.js';
import { getOriginCacheKey, getCustomIconCacheKey, scheduleOrphanCleanup } from './icon-cache.js';
import {
  SOLID_COLORS,
  ICON_STORE,
  resolveBrandStyle,
  renderCandidateGrid,
  el,
  loadIconPaths,
  createDrawerController,
  createContextMenuController,
  renderSmartIcon,
} from './ui-shared.js';
const SPAN_PRESETS = [
  { label: '1×1', w: 1, h: 1 }, { label: '1×2', w: 2, h: 1 },
  { label: '2×1', w: 1, h: 2 }, { label: '2×2', w: 2, h: 2 },
  { label: '2×3', w: 3, h: 2 }, { label: '2×4', w: 4, h: 2 },
];
const CATEGORY_ICONS = [
  { id: 'home',       label: '主页', svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5"/><path d="M9 21v-6a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v6"/></svg>` },
  { id: 'sparkles',   label: 'AI',   svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/><path d="M20 3v4"/><path d="M22 5h-4"/></svg>` },
  { id: 'compass',    label: '探索', svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/></svg>` },
  { id: 'briefcase',  label: '办公', svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"/><path d="M2 13h20"/></svg>` },
  { id: 'code',       label: '开发', svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>` },
  { id: 'terminal',   label: '终端', svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/></svg>` },
  { id: 'globe',      label: '网页', svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8"/><path d="M3.6 15h16.8"/><path d="M12 3a13.5 13.5 0 0 0 0 18"/><path d="M12 3a13.5 13.5 0 0 1 0 18"/></svg>` },
  { id: 'book',       label: '阅读', svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M2 4h7a4 4 0 0 1 4 4v13a3 3 0 0 0-3-3H2z"/><path d="M22 4h-7a4 4 0 0 0-4 4v13a3 3 0 0 1 3-3h8z"/></svg>` },
  { id: 'graduation', label: '学习', svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M22 10 12 5 2 10l10 5 10-5z"/><path d="M6 12v5c0 1.7 2.7 3 6 3s6-1.3 6-3v-5"/></svg>` },
  { id: 'palette',    label: '设计', svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><circle cx="13.5" cy="6.5" r=".7" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".7" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".7" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".7" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.9 0 1.6-.7 1.6-1.6 0-.4-.2-.8-.4-1.1-.3-.3-.4-.7-.4-1.1 0-.9.7-1.6 1.6-1.6H16c3.3 0 6-2.7 6-6 0-4.9-4.5-8.6-10-8.6z"/></svg>` },
  { id: 'camera',     label: '摄影', svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3.2"/></svg>` },
  { id: 'video',      label: '影视', svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="3"/><polygon points="10 9 15 12 10 15 10 9" fill="currentColor" stroke="none"/></svg>` },
  { id: 'music',      label: '音乐', svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>` },
  { id: 'gamepad',    label: '游戏', svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><line x1="6" y1="12" x2="10" y2="12"/><line x1="8" y1="10" x2="8" y2="14"/><circle cx="15" cy="13" r=".8" fill="currentColor"/><circle cx="17.5" cy="11" r=".8" fill="currentColor"/><rect x="2" y="6" width="20" height="12" rx="4"/></svg>` },
  { id: 'shopping',   label: '购物', svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>` },
  { id: 'wallet',     label: '理财', svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-2"/><path d="M3 7h16a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2h-3a2 2 0 0 1 0-4h5"/></svg>` },
  { id: 'message',    label: '社交', svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8z"/></svg>` },
  { id: 'mail',       label: '邮箱', svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg>` },
  { id: 'cloud',      label: '云盘', svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9z"/></svg>` },
  { id: 'server',     label: '服务', svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="7" rx="2"/><rect x="2" y="14" width="20" height="7" rx="2"/><line x1="6" y1="6.5" x2="6.01" y2="6.5"/><line x1="6" y1="17.5" x2="6.01" y2="17.5"/></svg>` },
  { id: 'wrench',     label: '工具', svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>` },
  { id: 'zap',        label: '效率', svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>` },
  { id: 'star',       label: '收藏', svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>` },
  { id: 'heart',      label: '生活', svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>` },
  { id: 'flame',      label: '热门', svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/></svg>` },
  { id: 'news',       label: '资讯', svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2Zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2"/><path d="M18 14h-8"/><path d="M15 18h-5"/><path d="M10 6h8v4h-8V6Z"/></svg>` },
  { id: 'coffee',     label: '休闲', svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M17 8h1a4 4 0 1 1 0 8h-1"/><path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"/><line x1="6" y1="2" x2="6" y2="4"/><line x1="10" y1="2" x2="10" y2="4"/><line x1="14" y1="2" x2="14" y2="4"/></svg>` },
  { id: 'plane',      label: '出行', svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/></svg>` },
  { id: 'shield',     label: '安全', svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>` },
  { id: 'folder',     label: '归档', svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>` },
];
const CATEGORY_ICON_MAP = Object.fromEntries(CATEGORY_ICONS.map((item) => [item.id, item]));
const LEGACY_EMOJI_TO_ICON = {
  '🏠': 'home',
  '✨': 'sparkles',
  '🧭': 'compass',
  '💼': 'briefcase',
  '🎮': 'gamepad',
  '📚': 'book',
  '🎨': 'palette',
  '🎵': 'music',
  '⚡': 'zap',
  '🛠️': 'wrench',
  '📁': 'folder',
};
const SIDEBAR_PLUS_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`;
const SIDEBAR_EDIT_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>`;
function resolveCategoryIconId(rawIcon) {
  if (!rawIcon) return 'folder';
  if (CATEGORY_ICON_MAP[rawIcon]) return rawIcon;
  if (LEGACY_EMOJI_TO_ICON[rawIcon]) return LEGACY_EMOJI_TO_ICON[rawIcon];
  return 'folder';
}
function renderCategoryIconInto(el, rawIcon) {
  const iconId = resolveCategoryIconId(rawIcon);
  const preset = CATEGORY_ICON_MAP[iconId];
  if (preset) {
    safeInject(el, preset.svg);
  } else {
    el.textContent = rawIcon || '📁';
  }
}
function createDefaultGroups() {
  return [
    {
      id: 'home',
      name: '主页',
      icon: 'home',
      items: [
        { id: generateId(), type: 'link', title: 'Cloudflare', url: 'https://dash.cloudflare.com', iconKey: 'cloudflare', col: 0, row: 0, w: 2, h: 1 },
        { id: generateId(), type: 'link', title: 'Figma',      url: 'https://figma.com',           iconKey: 'figma',      col: 2, row: 0, w: 1, h: 1 },
        { id: generateId(), type: 'link', title: 'X',          url: 'https://x.com',               iconKey: 'twitter',    col: 3, row: 0, w: 1, h: 1 },
        { id: generateId(), type: 'link', title: 'Drive',      url: 'https://drive.google.com',    iconKey: 'drive',      col: 4, row: 0, w: 1, h: 1 },
        { id: generateId(), type: 'link', title: 'Translate',  url: 'https://translate.google.com', iconKey: 'translate', col: 5, row: 0, w: 1, h: 1 },
        { id: generateId(), type: 'link', title: 'Discord',    url: 'https://discord.com',         iconKey: 'discord',    col: 0, row: 1, w: 1, h: 1 },
        { id: generateId(), type: 'link', title: 'Spotify',    url: 'https://open.spotify.com',    iconKey: 'spotify',    col: 1, row: 1, w: 1, h: 1 },
        { id: generateId(), type: 'link', title: 'Reddit',     url: 'https://reddit.com',          iconKey: 'reddit',     col: 2, row: 1, w: 1, h: 1 },
        { id: generateId(), type: 'link', title: 'Maps',       url: 'https://maps.google.com',     iconKey: 'maps',       col: 3, row: 1, w: 1, h: 1 },
      ],
    },
    {
      id: 'ai',
      name: 'AI',
      icon: 'sparkles',
      items: [
        { id: generateId(), type: 'link', title: 'DeepSeek',   url: 'https://chat.deepseek.com',   col: 0, row: 0, w: 1, h: 1 },
        { id: generateId(), type: 'link', title: 'Claude',     url: 'https://claude.ai',           iconKey: 'claude',     col: 1, row: 0, w: 1, h: 1 },
        { id: generateId(), type: 'link', title: 'Gemini',     url: 'https://gemini.google.com',   iconKey: 'gemini',     col: 2, row: 0, w: 1, h: 1 },
        { id: generateId(), type: 'link', title: 'Perplexity', url: 'https://perplexity.ai',       iconKey: 'perplexity', col: 3, row: 0, w: 1, h: 1 },
        {
          id: generateId(),
          type: 'folder',
          title: 'AI 工具集',
          col: 4,
          row: 0,
          w: 2,
          h: 2,
          items: [
            { id: generateId(), type: 'link', title: 'ChatGPT',     url: 'https://chatgpt.com',           iconKey: 'chatgpt' },
            { id: generateId(), type: 'link', title: 'NotebookLM',  url: 'https://notebooklm.google.com', iconKey: 'notebooklm' },
            { id: generateId(), type: 'link', title: 'HuggingFace', url: 'https://huggingface.co',        iconKey: 'huggingface' },
            { id: generateId(), type: 'link', title: 'OpenAI',      url: 'https://openai.com',            iconKey: 'openai' },
          ],
        },
        { id: generateId(), type: 'link', title: 'NotebookLM', url: 'https://notebooklm.google.com', iconKey: 'notebooklm', col: 0, row: 1, w: 1, h: 1 },
        { id: generateId(), type: 'link', title: 'HuggingFace', url: 'https://huggingface.co',       iconKey: 'huggingface', col: 1, row: 1, w: 1, h: 1 },
      ],
    },
    {
      id: 'efficiency',
      name: '效率',
      icon: 'zap',
      items: [
        { id: generateId(), type: 'link', title: 'VS Code',        url: 'https://vscode.dev',            iconKey: 'vscode',        col: 0, row: 0, w: 1, h: 1 },
        { id: generateId(), type: 'link', title: 'Vercel',         url: 'https://vercel.com',            iconKey: 'vercel',        col: 1, row: 0, w: 1, h: 1 },
        { id: generateId(), type: 'link', title: 'Supabase',       url: 'https://supabase.com',          iconKey: 'supabase',      col: 2, row: 0, w: 1, h: 1 },
        { id: generateId(), type: 'link', title: 'MDN',            url: 'https://developer.mozilla.org', iconKey: 'mdn',           col: 3, row: 0, w: 1, h: 1 },
        { id: generateId(), type: 'link', title: 'Excalidraw',     url: 'https://excalidraw.com',        iconKey: 'excalidraw',    col: 4, row: 0, w: 1, h: 1 },
        { id: generateId(), type: 'link', title: 'LeetCode',       url: 'https://leetcode.com',          iconKey: 'leetcode',      col: 0, row: 1, w: 1, h: 1 },
        { id: generateId(), type: 'link', title: 'Stack Overflow', url: 'https://stackoverflow.com',     iconKey: 'stackoverflow', col: 1, row: 1, w: 1, h: 1 },
      ],
    },
  ];
}
let iconPathsMap = {};
let layoutMode = 'atom';
let config = { ...Prefs.defaults.atomLayoutConfig };
let dockConfigRef = { ...Prefs.defaults.dockConfig };
let isMinimalMode = false;
let groups = [];
let activeGroupIndex = 0;
let isBatchEdit = false;
let lastWheelTime = 0;
let stageEl = null;
let viewportEl = null;
let trackEl = null;
let sidebarEl = null;
let folderDialogEl = null;
let batchDoneBtnEl = null;
const ctxMenu = createContextMenuController();
const drawerCtrl = createDrawerController(() => ctxMenu.close());
const closeDrawer = () => drawerCtrl.close();
const createDrawer = (titleText) => drawerCtrl.open(titleText);
const closeContextMenu = () => ctxMenu.close();
const positionMenu = (menu, x, y) => ctxMenu.position(menu, x, y);
const appendMenuBtn = (menu, label, fn, danger = false) => ctxMenu.addBtn(menu, label, fn, danger);
const appendMenuSep = (menu) => ctxMenu.addSep(menu);
function getGridMetrics() {
  const vw = window.innerWidth;
  const rawSize = Number(config.iconSize) || 70;
  const rawGap = Number(config.iconGap) || 44;
  const iconSize = vw <= 640 ? Math.min(rawSize, 56) : (vw <= 900 ? Math.min(rawSize, 64) : rawSize);
  const iconGap = vw <= 640 ? Math.min(rawGap, 22) : (vw <= 900 ? Math.min(rawGap, 32) : rawGap);
  const pitch = iconSize + iconGap;
  const vpWidth = viewportEl?.clientWidth || (vw <= 768 ? vw : Math.round(vw * ((config.panelWidth || 76) / 100)));
  const minCols = vw <= 380 ? 3 : 4;
  const cols = Math.max(minCols, Math.floor((vpWidth - 32 + iconGap) / pitch));
  return { iconSize, iconGap, pitch, cols };
}
function rectsOverlap(a, b) {
  return a.col < b.col + b.w
    && a.col + a.w > b.col
    && a.row < b.row + b.h
    && a.row + a.h > b.row;
}
function findFreeSlot(items, w, h, cols, excludeId = null, preferredCol = 0, preferredRow = 0) {
  const others = items.filter((x) => x.id !== excludeId);
  const fits = (c, r) => {
    if (c < 0 || r < 0 || c + w > cols) return false;
    const cand = { col: c, row: r, w, h };
    return !others.some((o) => rectsOverlap(cand, o));
  };
  if (fits(preferredCol, preferredRow)) return { col: preferredCol, row: preferredRow };
  for (let r = 0; r < 30; r++) {
    for (let c = 0; c <= Math.max(0, cols - w); c++) {
      if (fits(c, r)) return { col: c, row: r };
    }
  }
  return { col: 0, row: 0 };
}
function normalizeGroupPositions(group, cols) {
  const placed = [];
  group.items = (group.items || []).map((raw) => {
    const item = {
      ...raw,
      type: raw.type === 'folder' ? 'folder' : 'link',
      w: Math.max(1, Math.min(cols, Number(raw.w) || (raw.type === 'folder' ? 2 : 1))),
      h: Math.max(1, Number(raw.h) || (raw.type === 'folder' ? 2 : 1)),
    };
    const hasCoords = Number.isInteger(item.col) && Number.isInteger(item.row) && item.col >= 0 && item.row >= 0;
    const slot = hasCoords
      ? findFreeSlot(placed, item.w, item.h, cols, item.id, Math.min(item.col, Math.max(0, cols - item.w)), item.row)
      : findFreeSlot(placed, item.w, item.h, cols, item.id, 0, 0);
    item.col = slot.col;
    item.row = slot.row;
    placed.push(item);
    return item;
  });
}
function reflowGroupInOrder(group, cols) {
  const placed = [];
  group.items.forEach((item) => {
    item.w = Math.max(1, Math.min(cols, Number(item.w) || 1));
    item.h = Math.max(1, Number(item.h) || 1);
    const slot = findFreeSlot(placed, item.w, item.h, cols, item.id, 0, 0);
    item.col = slot.col;
    item.row = slot.row;
    placed.push(item);
  });
}
function placeWithDisplacement(group, movedItem, targetCol, targetRow, cols) {
  const clampedCol = Math.max(0, Math.min(Math.max(0, cols - movedItem.w), targetCol));
  const clampedRow = Math.max(0, targetRow);
  const without = group.items.filter((x) => x.id !== movedItem.id);
  const targetScore = clampedRow * cols + clampedCol;
  let insertIdx = without.length;
  for (let i = 0; i < without.length; i++) {
    const it = without[i];
    const score = (Number(it.row) || 0) * cols + (Number(it.col) || 0);
    if (targetScore <= score) {
      insertIdx = i;
      break;
    }
  }
  without.splice(insertIdx, 0, movedItem);
  group.items = without;
  reflowGroupInOrder(group, cols);
}
async function persistGroups() {
  await Store.setAtomGroups(groups);
}
async function persistConfig() {
  await Prefs.set('atomLayoutConfig', { ...config });
  applyLayoutStyles();
}
function applyLayoutStyles() {
  document.body.classList.toggle('layout-atom', layoutMode === 'atom');
  document.body.classList.toggle('minimal-mode', isMinimalMode);
  document.body.classList.toggle('minimal-clock-above', config.clockPosInMinimal === 'above');
  document.body.classList.toggle('atom-no-dock', dockConfigRef.enabled === false);
  const root = document.documentElement;
  root.style.setProperty('--atom-panel-w', `${config.panelWidth ?? 76}vw`);
  root.style.setProperty('--atom-icon-size', `${config.iconSize ?? 70}px`);
  root.style.setProperty('--atom-icon-gap', `${config.iconGap ?? 44}px`);
  root.style.setProperty('--atom-icon-radius', `${config.iconRadius ?? 20}px`);
  root.style.setProperty('--clock-scale', String((config.clockScale ?? 100) / 100));
  const searchW = Math.min(1040, Math.max(380, Number(config.searchWidth) || 780));
  const searchH = Math.min(76, Math.max(40, Number(config.searchHeight) || 54));
  const searchR = Math.min(38, Math.max(8, Number(config.searchRadius ?? 18) || 18));
  root.style.setProperty('--search-width', `${searchW}px`);
  root.style.setProperty('--search-height', `${searchH}px`);
  root.style.setProperty('--search-radius', `${searchR}px`);
  root.style.setProperty('--search-scale', String(Number((searchH / 54).toFixed(3))));
  if (sidebarEl) {
    sidebarEl.classList.toggle('is-left', config.sidebarSide === 'left');
    sidebarEl.classList.toggle('is-autohide', Boolean(config.sidebarAutoHide));
  }
  if (trackEl) {
    trackEl.classList.toggle('is-horizontal', config.carouselDirection === 'horizontal');
    updateCarouselTransform();
  }
}
function updateCarouselTransform() {
  if (!trackEl) return;
  const isHoriz = config.carouselDirection === 'horizontal';
  const offset = activeGroupIndex * 100;
  trackEl.style.transform = isHoriz ? `translateX(-${offset}%)` : `translateY(-${offset}%)`;
}
function switchGroup(nextIndex) {
  if (!groups.length) return;
  activeGroupIndex = Math.max(0, Math.min(groups.length - 1, nextIndex));
  trackEl?.querySelectorAll('.atom-slide').forEach((s) => { s.scrollTop = 0; });
  updateCarouselTransform();
  renderSidebar();
}
function resolveTileStyle(item) { return resolveBrandStyle(item); }
function getSmartTextFontSize(text, mini) {
  const len = [...String(text || '')].length;
  if (mini) return len <= 2 ? '0.62rem' : '0.48rem';
  if (len <= 1) return '1.75rem';
  if (len <= 2) return '1.42rem';
  if (len <= 4) return '1.02rem';
  return '0.82rem';
}
function isCacheKeyUsedInGroups(targetKey) {
  return groups.some((g) => (g.items || []).flatMap((it) => (it.type === 'folder' ? (it.items || []) : [it]))
    .some((it) => (it.customIcon ? getCustomIconCacheKey(it.customIcon) : getOriginCacheKey(it.url)) === targetKey));
}
function renderLetterFallback(container, item, fg, mini) {
  container.textContent = '';
  container.classList.remove('icon-contrast-light', 'icon-contrast-dark');
  const abbr = getTwoGraphemes(item.iconText || item.title || fallbackTitleFromUrl(item.url));
  container.appendChild(el('span', {
    class: mini ? 'atom-folder-mini-char' : 'atom-tile-text-icon',
    style: { color: fg, fontSize: getSmartTextFontSize(abbr, mini) },
    text: abbr,
  }));
}
function renderLinkVisual(container, item, mini = false) {
  const { bg, fg } = resolveTileStyle(item);
  const normalizedItem = item.icon && !item.customIcon
    ? { ...item, iconType: 'custom', customIcon: item.icon }
    : item;
  renderSmartIcon({
    container,
    item: normalizedItem,
    iconPathsMap,
    bgVar: '--tile-bg',
    bg,
    fg,
    renderFallback: () => renderLetterFallback(container, item, fg, mini),
  });
}
function appendSizeGrid(menu, item, group) {
  const grid = document.createElement('div');
  grid.className = 'atom-ctx-size-grid';
  SPAN_PRESETS.forEach((p) => {
    const b = document.createElement('button');
    b.type = 'button';
    const isActive = item.w === p.w && item.h === p.h;
    b.className = `atom-ctx-size-btn${isActive ? ' is-active' : ''}`;
    b.textContent = p.label;
    b.onclick = async () => {
      closeContextMenu();
      const { cols } = getGridMetrics();
      item.w = Math.min(p.w, cols);
      item.h = p.h;
      placeWithDisplacement(group, item, item.col, item.row, cols);
      await persistGroups();
      renderSlides();
    };
    grid.appendChild(b);
  });
  menu.appendChild(grid);
}
function appendMoveToSubmenu(menu, item, fromGroupIdx, flipLeft) {
  if (groups.length <= 1) return;
  const wrap = document.createElement('div');
  wrap.className = 'atom-ctx-subwrap';
  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'rb-ctx-item';
  trigger.innerHTML = '';
  const lbl = document.createElement('span');
  lbl.textContent = '移动到';
  const arrow = document.createElement('span');
  arrow.textContent = '›';
  trigger.append(lbl, arrow);
  const sub = document.createElement('div');
  sub.className = `atom-ctx-submenu${flipLeft ? ' is-left' : ''}`;
  groups.forEach((g, idx) => {
    if (idx === fromGroupIdx) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'rb-ctx-item';
    btn.textContent = `${g.icon || '📁'} ${g.name}`;
    btn.onclick = async () => {
      closeContextMenu();
      const src = groups[fromGroupIdx];
      src.items = src.items.filter((x) => x.id !== item.id);
      const { cols } = getGridMetrics();
      const slot = findFreeSlot(g.items, item.w, item.h, cols, item.id, 0, 0);
      item.col = slot.col;
      item.row = slot.row;
      g.items.push(item);
      await persistGroups();
      renderSlides();
      toast.success(`已移动到「${g.name}」`);
    };
    sub.appendChild(btn);
  });
  wrap.append(trigger, sub);
  menu.appendChild(wrap);
}
function openDesktopContextMenu(e, groupIdx) {
  e.preventDefault();
  e.stopPropagation();
  closeContextMenu();
  const menu = document.createElement('div');
  menu.className = 'rb-ctx-menu';
  appendMenuBtn(menu, '添加图标', () => openItemDrawer({ groupIdx }));
  appendMenuBtn(menu, '创建文件夹', () => createEmptyFolder(groupIdx));
  appendMenuBtn(menu, '更换壁纸', () => DOM.settingsBtn?.click());
  appendMenuSep(menu);
  appendMenuBtn(menu, '编辑布局（拖拽组件）', () => setLayoutEditMode(true, { persist: true }));
  appendMenuBtn(menu, isBatchEdit ? '退出批量编辑' : '批量编辑', () => toggleBatchEdit());
  appendMenuBtn(menu, '桌面布局设置', () => bus.dispatchEvent(new CustomEvent('settings:open', { detail: 'desktop' })));
  appendMenuBtn(menu, '标签页设置', () => DOM.settingsBtn?.click());
  positionMenu(menu, e.clientX, e.clientY);
}
function openTileContextMenu(e, item, groupIdx) {
  e.preventDefault();
  e.stopPropagation();
  closeContextMenu();
  const group = groups[groupIdx];
  const menu = document.createElement('div');
  menu.className = 'rb-ctx-menu';
  const sizeLabel = document.createElement('div');
  sizeLabel.style.fontSize = '0.7rem';
  sizeLabel.style.color = 'var(--text-muted)';
  sizeLabel.style.padding = '4px 8px 2px';
  sizeLabel.textContent = item.type === 'folder' ? '文件夹布局' : '图标布局';
  menu.appendChild(sizeLabel);
  appendSizeGrid(menu, item, group);
  appendMenuSep(menu);
  if (item.type === 'folder') {
    const count = item.items?.length || 0;
    appendMenuBtn(menu, `打开全部 (${count})`, () => {
      (item.items || []).forEach((c) => window.open(c.url, '_blank', 'noopener'));
    });
    appendMenuBtn(menu, '释放文件夹', async () => {
      const { cols } = getGridMetrics();
      group.items = group.items.filter((x) => x.id !== item.id);
      (item.items || []).forEach((child) => {
        const slot = findFreeSlot(group.items, 1, 1, cols, child.id, item.col, item.row);
        group.items.push({ ...child, type: 'link', w: 1, h: 1, col: slot.col, row: slot.row });
      });
      await persistGroups();
      renderSlides();
      toast.info('已释放文件夹');
    });
  } else {
    appendMenuBtn(menu, '在新标签页打开', () => window.open(item.url, '_blank', 'noopener'));
    appendMenuBtn(menu, '编辑', () => openItemDrawer({ groupIdx, editingItem: item }));
    appendMenuBtn(menu, '创建文件夹', () => createEmptyFolder(groupIdx));
  }
  appendMenuBtn(menu, isBatchEdit ? '退出批量编辑' : '批量编辑', () => toggleBatchEdit());
  const flipLeft = positionMenu(menu, e.clientX, e.clientY);
  appendMoveToSubmenu(menu, item, groupIdx, flipLeft);
  appendMenuSep(menu);
  appendMenuBtn(menu, '删除', async () => {
    group.items = group.items.filter((x) => x.id !== item.id);
    await persistGroups();
    renderSlides();
  }, true);
}
async function moveGroupOrder(fromIdx, toIdx) {
  if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx >= groups.length || toIdx >= groups.length) return;
  const activeId = groups[activeGroupIndex]?.id;
  const [moved] = groups.splice(fromIdx, 1);
  groups.splice(toIdx, 0, moved);
  const nextActive = groups.findIndex((g) => g.id === activeId);
  if (nextActive >= 0) activeGroupIndex = nextActive;
  await persistGroups();
  renderSlides();
  renderSidebar();
}
function openGroupContextMenu(e, groupIdx) {
  e.preventDefault();
  e.stopPropagation();
  closeContextMenu();
  const group = groups[groupIdx];
  const menu = document.createElement('div');
  menu.className = 'rb-ctx-menu';
  appendMenuBtn(menu, '编辑此分类', () => openGroupDrawer(groupIdx));
  appendMenuBtn(menu, '管理分类栏', () => openCategoryManagerDrawer());
  appendMenuBtn(menu, '新增分类', () => openGroupDrawer(null));
  if (groups.length > 1) {
    appendMenuSep(menu);
    if (groupIdx > 0) {
      appendMenuBtn(menu, '上移分类', () => moveGroupOrder(groupIdx, groupIdx - 1));
    }
    if (groupIdx < groups.length - 1) {
      appendMenuBtn(menu, '下移分类', () => moveGroupOrder(groupIdx, groupIdx + 1));
    }
    appendMenuSep(menu);
    appendMenuBtn(menu, '删除分类', async () => {
      groups.splice(groupIdx, 1);
      if (activeGroupIndex >= groups.length) activeGroupIndex = groups.length - 1;
      await persistGroups();
      renderSlides();
      renderSidebar();
      toast.info(`已删除分类「${group.name}」`);
    }, true);
  }
  positionMenu(menu, e.clientX, e.clientY);
}
function toggleBatchEdit(forceState) {
  isBatchEdit = typeof forceState === 'boolean' ? forceState : !isBatchEdit;
  batchDoneBtnEl?.remove();
  batchDoneBtnEl = null;
  if (isBatchEdit) {
    batchDoneBtnEl = document.createElement('button');
    batchDoneBtnEl.type = 'button';
    batchDoneBtnEl.className = 'atom-batch-done-btn';
    batchDoneBtnEl.textContent = '完 成';
    batchDoneBtnEl.onclick = () => toggleBatchEdit(false);
    document.body.appendChild(batchDoneBtnEl);
  }
  renderSlides();
}
async function createEmptyFolder(groupIdx) {
  const group = groups[groupIdx];
  const { cols } = getGridMetrics();
  const slot = findFreeSlot(group.items, 2, 2, cols);
  const folder = {
    id: generateId(),
    type: 'folder',
    title: '新建文件夹',
    col: slot.col,
    row: slot.row,
    w: 2,
    h: 2,
    items: [],
  };
  group.items.push(folder);
  await persistGroups();
  renderSlides();
  openFolderDialog(folder, groupIdx);
}
function closeFolderDialog() {
  folderDialogEl?.remove();
  folderDialogEl = null;
}
function openFolderDialog(folder, groupIdx) {
  closeFolderDialog();
  const group = groups[groupIdx];
  const backdrop = document.createElement('div');
  backdrop.className = 'atom-folder-dialog-backdrop';
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeFolderDialog();
  });
  const titleInput = document.createElement('input');
  titleInput.type = 'text';
  titleInput.className = 'atom-folder-dialog-title';
  titleInput.value = folder.title || '文件夹';
  titleInput.onchange = async () => {
    folder.title = titleInput.value.trim() || '文件夹';
    await persistGroups();
    renderSlides();
  };
  const grid = document.createElement('div');
  grid.className = 'atom-folder-dialog-grid';
  (folder.items || []).forEach((child) => {
    const card = document.createElement('div');
    card.className = 'atom-folder-dialog-child';
    card.onclick = () => { window.location.href = child.url; };
    const iconWrap = document.createElement('div');
    iconWrap.className = 'atom-folder-dialog-icon';
    renderLinkVisual(iconWrap, child);
    const lbl = document.createElement('span');
    lbl.className = 'atom-folder-dialog-label';
    lbl.textContent = child.title;
    const eject = document.createElement('button');
    eject.type = 'button';
    eject.className = 'atom-folder-eject';
    eject.textContent = '↗';
    eject.title = '移出到桌面';
    eject.onclick = async (ev) => {
      ev.stopPropagation();
      folder.items = (folder.items || []).filter((c) => c.id !== child.id);
      const { cols } = getGridMetrics();
      const slot = findFreeSlot(group.items, 1, 1, cols, child.id, folder.col, folder.row);
      group.items.push({ ...child, type: 'link', w: 1, h: 1, col: slot.col, row: slot.row });
      await persistGroups();
      renderSlides();
      openFolderDialog(folder, groupIdx);
    };
    card.append(iconWrap, lbl, eject);
    grid.appendChild(card);
  });
  const addCard = document.createElement('div');
  addCard.className = 'atom-folder-dialog-child';
  addCard.onclick = () => {
    closeFolderDialog();
    openItemDrawer({ groupIdx, targetFolder: folder });
  };
  const addIcon = document.createElement('div');
  addIcon.className = 'atom-folder-dialog-icon';
  addIcon.style.borderStyle = 'dashed';
  addIcon.style.fontSize = '1.5rem';
  addIcon.textContent = '+';
  const addLbl = document.createElement('span');
  addLbl.className = 'atom-folder-dialog-label';
  addLbl.textContent = '添加图标';
  addCard.append(addIcon, addLbl);
  grid.appendChild(addCard);
  backdrop.append(titleInput, grid);
  document.body.appendChild(backdrop);
  folderDialogEl = backdrop;
}
function openItemDrawer({ groupIdx = activeGroupIndex, editingItem = null, targetFolder = null } = {}) {
  const isEdit = Boolean(editingItem);
  const titleText = isEdit ? '编辑图标' : targetFolder ? `添加到「${targetFolder.title}」` : `添加图标到「${groups[groupIdx]?.name || '当前分组'}」`;
  const body = createDrawer(titleText);
  let tab = isEdit ? 'custom' : 'store';
  const tabsRow = el('div', { class: 'rb-drawer-tabs' });
  const pane = el('div', { style: 'display:flex;flex-direction:column;gap:10px;' });
  const addItemToTarget = async (payload) => {
    const group = groups[groupIdx];
    if (isEdit) Object.assign(editingItem, payload);
    else if (targetFolder) targetFolder.items = [...(targetFolder.items || []), { id: generateId(), type: 'link', ...payload }];
    else {
      const { cols } = getGridMetrics();
      const slot = findFreeSlot(group.items, 1, 1, cols);
      group.items.push({ id: generateId(), type: 'link', w: 1, h: 1, col: slot.col, row: slot.row, ...payload });
    }
    await persistGroups();
    renderSlides();
    toast.success(isEdit ? '已保存修改' : `已添加 ${payload.title}`);
  };
  const renderTab = () => {
    tabsRow.textContent = '';
    pane.textContent = '';
    if (!isEdit) {
      [['store', '图标商店'], ['custom', '自定义添加']].forEach(([id, label]) => {
        tabsRow.appendChild(el('button', { type: 'button', class: `rb-drawer-tab${tab === id ? ' is-active' : ''}`, text: label, onClick: () => { tab = id; renderTab(); } }));
      });
    }
    if (tab === 'store') {
      const grid = el('div', { class: 'rb-store-grid' });
      const renderStore = (q = '') => {
        grid.textContent = '';
        const needle = q.trim().toLowerCase();
        ICON_STORE.filter((p) => !needle || p.title.toLowerCase().includes(needle) || p.url.toLowerCase().includes(needle)).forEach((preset) => {
          const box = el('div', { style: 'width:24px;height:24px;display:flex;align-items:center;justify-content:center;' });
          renderLinkVisual(box, { title: preset.title, url: preset.url, iconKey: preset.faviconOnly ? undefined : preset.key });
          grid.appendChild(el('button', {
            type: 'button', class: 'rb-store-card',
            onClick: () => addItemToTarget({ title: preset.title, url: preset.url, iconKey: preset.faviconOnly ? undefined : preset.key, iconType: preset.faviconOnly ? 'favicon' : 'preset' }),
          }, box, el('span', { text: preset.title })));
        });
      };
      const search = el('input', { type: 'text', class: 'rb-field-input', placeholder: '搜索图标...', onInput: () => renderStore(search.value) });
      renderStore();
      pane.append(search, grid);
      return;
    }
    const previewTile = el('div', { class: 'atom-editor-preview-tile' });
    const urlInput = el('input', { type: 'text', class: 'rb-field-input', placeholder: '图标网址，例如 https://github.com', value: editingItem?.url || '' });
    const smartFetchBtn = el('button', { type: 'button', class: 'site-meta-fetch-btn', text: '✨ 识别', title: '自动获取站点名称与多源高清图标' });
    const titleInput = el('input', { type: 'text', class: 'rb-field-input', maxLength: 64, placeholder: '网站名称（留空自动智能提取）', value: editingItem?.title || '' });
    const descInput = el('input', { type: 'text', class: 'rb-field-input', maxLength: 100, placeholder: '图标描述（可选，悬停时气泡展示）', value: editingItem?.description || '' });
    let userEditedTitle = Boolean(editingItem?.title);
    let iconMode = editingItem?.iconType === 'color' ? 'color' : editingItem?.iconType === 'custom' ? 'custom' : 'favicon';
    let iconTextVal = editingItem?.iconText || '';
    let selectedColor = editingItem?.colorBg || resolveTileStyle(editingItem || {}).bg || '#00aefd';
    let uploadedDataUrl = editingItem?.customIcon || '';
    let discoveredCandidates = [];
    let fetchDebounce = 0;
    const candidatesBox = el('div', { class: 'site-meta-candidates' });
    const updatePreview = () => renderLinkVisual(previewTile, {
      title: titleInput.value.trim() || fallbackTitleFromUrl(sanitizeUrl(urlInput.value)) || 'App',
      url: sanitizeUrl(urlInput.value || 'https://example.com'),
      iconType: iconMode, iconKey: iconMode === 'favicon' ? editingItem?.iconKey : undefined,
      iconText: iconTextVal, colorBg: selectedColor, customIcon: uploadedDataUrl,
    });
    const renderCandidates = () => renderCandidateGrid(candidatesBox, discoveredCandidates, iconMode === 'custom' ? uploadedDataUrl : '', (cand) => {
      iconMode = 'custom'; uploadedDataUrl = cand.sourceUrl; renderMode(); renderCandidates(); updatePreview();
    });
    const runSmartDiscover = async () => {
      const safe = sanitizeUrl(urlInput.value);
      if (!isValidUrl(safe)) return;
      smartFetchBtn.disabled = true; smartFetchBtn.textContent = '识别中…';
      try {
        const { title, candidates } = await discoverAllCandidatesForPicker(safe);
        if (!userEditedTitle && title) titleInput.value = clampFormTitle(title);
        discoveredCandidates = candidates;
        if (candidates.length > 0 && iconMode === 'favicon' && !uploadedDataUrl) {
          iconMode = 'custom'; uploadedDataUrl = candidates[0].sourceUrl; renderMode();
        } else if (candidates.length === 0 && !editingItem) {
          iconMode = 'color'; renderMode();
        }
        renderCandidates(); updatePreview();
      } catch { /* ignore */ } finally {
        smartFetchBtn.disabled = false; smartFetchBtn.textContent = '✨ 识别';
      }
    };
    smartFetchBtn.onclick = runSmartDiscover;
    titleInput.addEventListener('input', () => { userEditedTitle = titleInput.value.trim().length > 0; updatePreview(); });
    urlInput.addEventListener('input', () => {
      updatePreview();
      clearTimeout(fetchDebounce);
      if (!isEdit) fetchDebounce = window.setTimeout(() => { if (isValidUrl(sanitizeUrl(urlInput.value))) runSmartDiscover(); }, 650);
    });
    const modeRow = el('div', { class: 'rb-mode-pills' });
    const extra = el('div', { style: 'display:flex;flex-direction:column;gap:8px;' });
    const renderMode = () => {
      modeRow.textContent = ''; extra.textContent = '';
      [['favicon', '在线图标'], ['color', '文字图标'], ['custom', '本地上传']].forEach(([m, label]) => {
        modeRow.appendChild(el('button', { type: 'button', class: `rb-mode-pill${iconMode === m ? ' is-active' : ''}`, text: label, onClick: () => { iconMode = m; renderMode(); updatePreview(); } }));
      });
      if (iconMode === 'color') {
        const textInp = el('input', { type: 'text', maxLength: 10, class: 'rb-field-input', placeholder: '图标文字（如 DS / 笔记，留空用标题）', value: iconTextVal, onInput: () => { iconTextVal = textInp.value; updatePreview(); } });
        extra.appendChild(textInp);
      } else if (iconMode === 'custom') {
        const file = el('input', {
          type: 'file', accept: 'image/*', class: 'rb-field-input',
          onChange: () => {
            const f = file.files?.[0];
            if (!f) return;
            const reader = new FileReader();
            reader.onload = () => { uploadedDataUrl = String(reader.result || ''); updatePreview(); };
            reader.readAsDataURL(f);
          },
        });
        extra.appendChild(file);
      }
      const nativePicker = el('input', {
        type: 'color', class: 'atom-color-picker-native', title: '自定义背景色',
        value: /^#[0-9a-f]{6}$/i.test(selectedColor) ? selectedColor : '#38bdf8',
        onInput: () => { selectedColor = nativePicker.value; updatePreview(); },
      });
      extra.appendChild(el('div', { class: 'atom-color-grid-28' },
        ...SOLID_COLORS.map((hex) => el('button', {
          type: 'button', class: `rb-color-swatch${selectedColor.toLowerCase() === hex.toLowerCase() ? ' is-active' : ''}`,
          style: { background: hex }, onClick: () => { selectedColor = hex; renderMode(); updatePreview(); },
        })),
        nativePicker
      ));
    };
    renderMode(); updatePreview();
    pane.append(
      el('div', { class: 'atom-editor-preview-wrap' }, previewTile),
      el('div', { class: 'site-meta-url-row' }, urlInput, smartFetchBtn),
      titleInput, descInput, candidatesBox, modeRow, extra,
      el('button', {
        type: 'button', class: 'rb-primary-btn', text: isEdit ? '保存' : '添加到桌面',
        onClick: async () => {
          const safe = sanitizeUrl(urlInput.value);
          if (!isValidUrl(safe)) { toast.error('请输入有效的网址'); return; }
          await addItemToTarget({
            title: clampFormTitle(titleInput.value.trim() || fallbackTitleFromUrl(safe) || 'Site'),
            url: safe, description: descInput.value.trim(), iconType: iconMode,
            iconKey: iconMode === 'favicon' ? editingItem?.iconKey : undefined,
            iconText: iconMode === 'color' ? iconTextVal.trim() : undefined,
            colorBg: selectedColor, customIcon: iconMode === 'custom' ? uploadedDataUrl : undefined,
          });
          closeDrawer();
          if (targetFolder) openFolderDialog(targetFolder, groupIdx);
        },
      })
    );
  };
  if (!isEdit) body.appendChild(tabsRow);
  body.appendChild(pane);
  renderTab();
}
function openCategoryManagerDrawer() {
  const body = createDrawer('编辑分类栏');
  const listEl = el('div', { class: 'atom-cat-mgr-list' });
  let dragFromIdx = null;
  const renderList = () => {
    listEl.textContent = '';
    groups.forEach((group, idx) => {
      const iconWrap = el('span', { class: 'atom-cat-mgr-icon' });
      renderCategoryIconInto(iconWrap, group.icon);
      const row = el('div', {
        class: `atom-cat-mgr-row${idx === activeGroupIndex ? ' is-current' : ''}`,
        draggable: true,
      },
        iconWrap,
        el('div', { class: 'atom-cat-mgr-meta', onClick: () => { switchGroup(idx); renderList(); } },
          el('div', { class: 'atom-cat-mgr-name', text: group.name }),
          el('div', { class: 'atom-cat-mgr-count', text: `${group.items?.length || 0} 个图标` })
        ),
        el('div', { class: 'atom-cat-mgr-actions' },
          el('button', { type: 'button', class: 'atom-cat-mini-btn', title: '上移', text: '↑', disabled: idx === 0, onClick: async () => { await moveGroupOrder(idx, idx - 1); renderList(); } }),
          el('button', { type: 'button', class: 'atom-cat-mini-btn', title: '下移', text: '↓', disabled: idx === groups.length - 1, onClick: async () => { await moveGroupOrder(idx, idx + 1); renderList(); } }),
          el('button', { type: 'button', class: 'atom-cat-mini-btn', title: '编辑分类', html: SIDEBAR_EDIT_SVG, onClick: () => openGroupDrawer(idx, { returnToManager: true }) }),
          el('button', {
            type: 'button', class: 'atom-cat-mini-btn is-danger', title: groups.length > 1 ? '删除分类' : '至少保留一个分类', text: '×', disabled: groups.length <= 1,
            onClick: async () => {
              if (groups.length <= 1) return;
              const removed = groups.splice(idx, 1)[0];
              if (activeGroupIndex >= groups.length) activeGroupIndex = groups.length - 1;
              await persistGroups(); renderSlides(); renderSidebar(); renderList();
              toast.info(`已删除分类「${removed.name}」`);
            },
          })
        )
      );
      row.addEventListener('dragstart', (e) => { dragFromIdx = idx; row.classList.add('is-dragging'); if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'; });
      row.addEventListener('dragend', () => { dragFromIdx = null; row.classList.remove('is-dragging'); listEl.querySelectorAll('.is-drag-over').forEach((n) => n.classList.remove('is-drag-over')); });
      row.addEventListener('dragover', (e) => { e.preventDefault(); if (dragFromIdx !== null && dragFromIdx !== idx) row.classList.add('is-drag-over'); });
      row.addEventListener('dragleave', () => row.classList.remove('is-drag-over'));
      row.addEventListener('drop', async (e) => {
        e.preventDefault();
        row.classList.remove('is-drag-over');
        if (dragFromIdx !== null && dragFromIdx !== idx) { await moveGroupOrder(dragFromIdx, idx); renderList(); }
      });
      listEl.appendChild(row);
    });
  };
  renderList();
  body.append(
    el('div', { class: 'atom-cat-mgr-top' },
      el('p', { class: 'atom-cat-mgr-hint', text: '拖拽或使用上下箭头调整顺序，点击编辑可修改名称与图标' }),
      el('button', { type: 'button', class: 'rb-primary-btn atom-cat-add-btn', text: '+ 新增分类', onClick: () => openGroupDrawer(null, { returnToManager: true }) })
    ),
    listEl
  );
}
function openGroupDrawer(groupIdx = null, { returnToManager = false } = {}) {
  const isEdit = Number.isInteger(groupIdx);
  const existing = isEdit ? groups[groupIdx] : null;
  const body = createDrawer(isEdit ? '编辑分类' : '新增分类');
  let chosenIconId = resolveCategoryIconId(existing?.icon || 'home');
  const previewBadge = el('div', { class: 'atom-cat-preview-icon' });
  const previewName = el('span', { class: 'atom-cat-preview-name' });
  const nameInput = el('input', { type: 'text', class: 'rb-field-input', placeholder: '输入分类名称（如：办公、影音、开发）', value: existing?.name || '' });
  const updatePreview = () => {
    renderCategoryIconInto(previewBadge, chosenIconId);
    previewName.textContent = nameInput.value.trim() || (CATEGORY_ICON_MAP[chosenIconId]?.label || '新分类');
  };
  nameInput.addEventListener('input', updatePreview);
  const iconGrid = el('div', { class: 'atom-cat-icon-grid' });
  const renderIconPicker = () => {
    iconGrid.textContent = '';
    CATEGORY_ICONS.forEach((item) => {
      iconGrid.appendChild(el('button', {
        type: 'button',
        class: `atom-cat-icon-opt${chosenIconId === item.id ? ' is-active' : ''}`,
        title: item.label,
        'aria-label': item.label,
        html: `${item.svg}<span class="atom-cat-icon-opt-lbl">${item.label}</span>`,
        onClick: () => { chosenIconId = item.id; renderIconPicker(); updatePreview(); },
      }));
    });
  };
  renderIconPicker();
  updatePreview();
  const previewBar = el('div', { class: 'atom-cat-preview' }, previewBadge, previewName);
  const iconLabel = el('div', { class: 'atom-cat-picker-label', text: `选择分类图标（预设 ${CATEGORY_ICONS.length} 个常用图标）` });
  const btnRow = el('div', { class: 'atom-cat-form-actions' },
    returnToManager ? el('button', { type: 'button', class: 'atom-cat-back-btn', text: '返回列表', onClick: () => openCategoryManagerDrawer() }) : null
  );
  const saveBtn = document.createElement('button');
  saveBtn.type = 'button';
  saveBtn.className = 'rb-primary-btn';
  saveBtn.textContent = isEdit ? '保存分类' : '创建分类';
  const doSave = async () => {
    const clean = nameInput.value.trim();
    if (!clean) {
      toast.error('分类名称不能为空');
      nameInput.focus();
      return;
    }
    if (isEdit) {
      existing.name = clean;
      existing.icon = chosenIconId;
    } else {
      groups.push({ id: generateId(), name: clean, icon: chosenIconId, items: [] });
      activeGroupIndex = groups.length - 1;
    }
    await persistGroups();
    renderSlides();
    renderSidebar();
    toast.success(isEdit ? '已更新分类' : `已创建分类「${clean}」`);
    if (returnToManager) {
      openCategoryManagerDrawer();
    } else {
      closeDrawer();
    }
  };
  saveBtn.onclick = doSave;
  nameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') doSave();
  });
  btnRow.appendChild(saveBtn);
  body.append(previewBar, nameInput, iconLabel, iconGrid, btnRow);
  setTimeout(() => nameInput.focus(), 40);
}
function renderSlides() {
  if (!trackEl) return;
  trackEl.textContent = '';
  const { iconSize, iconGap, pitch, cols } = getGridMetrics();
  const canvasWidth = cols * iconSize + (cols - 1) * iconGap;
  groups.forEach((group, gIdx) => {
    normalizeGroupPositions(group, cols);
    const slide = document.createElement('section');
    slide.className = 'atom-slide';
    slide.addEventListener('contextmenu', (e) => {
      if (e.target === slide || e.target === canvas) {
        openDesktopContextMenu(e, gIdx);
      }
    });
    const canvas = document.createElement('div');
    canvas.className = 'atom-canvas';
    const maxRow = group.items.reduce((acc, it) => Math.max(acc, it.row + it.h), 1);
    canvas.style.width = `${canvasWidth}px`;
    canvas.style.height = `${Math.max(180, maxRow * pitch + 24)}px`;
    let dragItem = null;
    let ghostEl = null;
    canvas.addEventListener('dragover', (e) => {
      if (!dragItem) return;
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const rawCol = Math.round((e.clientX - rect.left - (dragItem.w * iconSize) / 2) / pitch);
      const rawRow = Math.round((e.clientY - rect.top - (dragItem.h * iconSize) / 2) / pitch);
      const col = Math.max(0, Math.min(Math.max(0, cols - dragItem.w), rawCol));
      const row = Math.max(0, rawRow);
      if (!ghostEl) {
        ghostEl = document.createElement('div');
        ghostEl.className = 'atom-drop-ghost';
        canvas.appendChild(ghostEl);
      }
      const gw = dragItem.w * iconSize + (dragItem.w - 1) * iconGap;
      const gh = dragItem.h * iconSize + (dragItem.h - 1) * iconGap;
      ghostEl.style.left = `${col * pitch}px`;
      ghostEl.style.top = `${row * pitch}px`;
      ghostEl.style.width = `${gw}px`;
      ghostEl.style.height = `${gh}px`;
      ghostEl.dataset.col = String(col);
      ghostEl.dataset.row = String(row);
    });
    canvas.addEventListener('drop', async (e) => {
      e.preventDefault();
      if (!dragItem || !ghostEl) return;
      const targetCol = Number(ghostEl.dataset.col);
      const targetRow = Number(ghostEl.dataset.row);
      ghostEl.remove();
      ghostEl = null;
      placeWithDisplacement(group, dragItem, targetCol, targetRow, cols);
      dragItem = null;
      await persistGroups();
      renderSlides();
    });
    group.items.forEach((item) => {
      const tileW = item.w * iconSize + (item.w - 1) * iconGap;
      const tileH = item.h * iconSize + (item.h - 1) * iconGap;
      const tile = document.createElement('div');
      tile.className = 'atom-tile';
      if (item.w === 1 && item.h === 1) tile.classList.add('is-1x1');
      if (item.type === 'folder' && item.w === 1 && item.h === 1) tile.classList.add('is-compact-folder');
      tile.style.left = `${item.col * pitch}px`;
      tile.style.top = `${item.row * pitch}px`;
      tile.style.width = `${tileW}px`;
      tile.style.height = `${tileH}px`;
      tile.draggable = !isBatchEdit;
      tile.addEventListener('dragstart', (e) => {
        dragItem = item;
        tile.classList.add('is-dragging');
        e.dataTransfer?.setData('text/plain', item.id);
      });
      tile.addEventListener('dragend', () => {
        dragItem = null;
        tile.classList.remove('is-dragging');
        ghostEl?.remove();
        ghostEl = null;
      });
      tile.addEventListener('contextmenu', (e) => openTileContextMenu(e, item, gIdx));
      const surface = document.createElement('div');
      surface.className = 'atom-tile-surface';
      if (item.type === 'folder') {
        surface.classList.add('atom-folder-surface');
        const previewCount = (item.w === 1 && item.h === 1) ? 4 : 9;
        (item.items || []).slice(0, previewCount).forEach((child) => {
          const mini = document.createElement('div');
          mini.className = 'atom-folder-mini';
          mini.title = child.title;
          renderLinkVisual(mini, child, true);
          if (item.w >= 2 && item.h >= 2) {
            mini.addEventListener('click', (ev) => {
              if (isBatchEdit) return;
              ev.stopPropagation();
              window.location.href = child.url;
            });
          }
          surface.appendChild(mini);
        });
        tile.addEventListener('click', () => {
          if (isBatchEdit) return;
          openFolderDialog(item, gIdx);
        });
      } else {
        renderLinkVisual(surface, item);
        tile.addEventListener('click', () => {
          if (isBatchEdit) return;
          window.location.href = item.url;
        });
      }
      const label = document.createElement('span');
      label.className = 'atom-tile-label';
      label.title = item.title;
      label.textContent = truncateByVisualWidth(item.title, 24);
      tile.append(surface, label);
      if (item.description && item.description.trim()) {
        const tip = document.createElement('div');
        tip.className = 'atom-icon-tooltip';
        tip.textContent = item.description.trim();
        tile.appendChild(tip);
      }
      if (isBatchEdit) {
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'atom-batch-del';
        del.textContent = '−';
        del.title = '删除';
        del.onclick = async (ev) => {
          ev.stopPropagation();
          const delKey = item.customIcon ? getCustomIconCacheKey(item.customIcon) : getOriginCacheKey(item.url);
          group.items = group.items.filter((x) => x.id !== item.id);
          await persistGroups();
          renderSlides();
          if (delKey) scheduleOrphanCleanup(delKey, isCacheKeyUsedInGroups, 5000);
        };
        tile.appendChild(del);
      }
      canvas.appendChild(tile);
    });
    slide.appendChild(canvas);
    trackEl.appendChild(slide);
  });
  updateCarouselTransform();
}
function renderSidebar() {
  if (!sidebarEl) return;
  sidebarEl.textContent = '';
  const listWrap = document.createElement('div');
  listWrap.className = 'atom-sidebar-groups';
  groups.forEach((group, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `atom-group-btn${idx === activeGroupIndex ? ' is-active' : ''}`;
    btn.dataset.tooltip = group.name;
    btn.setAttribute('aria-label', group.name);
    btn.setAttribute('aria-pressed', String(idx === activeGroupIndex));
    renderCategoryIconInto(btn, group.icon);
    btn.onclick = () => switchGroup(idx);
    btn.addEventListener('contextmenu', (e) => openGroupContextMenu(e, idx));
    listWrap.appendChild(btn);
  });
  const sep = document.createElement('div');
  sep.className = 'atom-sidebar-sep';
  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.className = 'atom-group-btn atom-sidebar-util';
  addBtn.dataset.tooltip = '添加图标';
  addBtn.setAttribute('aria-label', '添加图标到当前分类');
  safeInject(addBtn, SIDEBAR_PLUS_SVG);
  addBtn.onclick = () => openItemDrawer({ groupIdx: activeGroupIndex });
  addBtn.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    openGroupDrawer(null);
  });
  const editBtn = document.createElement('button');
  editBtn.type = 'button';
  editBtn.className = 'atom-group-btn atom-sidebar-util atom-sidebar-edit-btn';
  editBtn.dataset.tooltip = '编辑分类栏';
  editBtn.setAttribute('aria-label', '编辑分类栏');
  safeInject(editBtn, SIDEBAR_EDIT_SVG);
  editBtn.onclick = () => openCategoryManagerDrawer();
  sidebarEl.append(listWrap, sep, addBtn, editBtn);
}
export async function initAtomLayout() {
  iconPathsMap = await loadIconPaths();
  const [savedMode, savedCfg, savedDockCfg, savedMinimal, storedGroups] = await Promise.all([
    Prefs.get('desktopLayout'),
    Prefs.get('atomLayoutConfig'),
    Prefs.get('dockConfig'),
    Prefs.get('minimalMode'),
    Store.getAtomGroups(),
  ]);
  layoutMode = savedMode === 'classic' ? 'classic' : 'atom';
  config = { ...Prefs.defaults.atomLayoutConfig, ...(savedCfg || {}) };
  dockConfigRef = { ...Prefs.defaults.dockConfig, ...(savedDockCfg || {}) };
  isMinimalMode = Boolean(savedMinimal);
  if (Array.isArray(storedGroups) && storedGroups.length > 0) {
    groups = storedGroups;
  } else {
    groups = createDefaultGroups();
    await persistGroups();
  }
  stageEl = document.createElement('main');
  stageEl.id = 'atom-stage';
  stageEl.className = 'atom-stage';
  viewportEl = document.createElement('div');
  viewportEl.className = 'atom-carousel-viewport';
  trackEl = document.createElement('div');
  trackEl.className = 'atom-carousel-track';
  viewportEl.appendChild(trackEl);
  stageEl.appendChild(viewportEl);
  stageEl.addEventListener('wheel', (e) => {
    if (layoutMode !== 'atom' || config.wheelPaging === false || groups.length <= 1) return;
    e.preventDefault();
    const now = Date.now();
    if (now - lastWheelTime < 380) return;
    const delta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    if (Math.abs(delta) < 20) return;
    lastWheelTime = now;
    if (delta > 0) switchGroup((activeGroupIndex + 1) % groups.length);
    else switchGroup((activeGroupIndex - 1 + groups.length) % groups.length);
  }, { passive: false });
  sidebarEl = document.createElement('aside');
  sidebarEl.id = 'atom-sidebar';
  sidebarEl.className = 'atom-sidebar';
  document.body.append(stageEl, sidebarEl);
  applyLayoutStyles();
  renderSlides();
  renderSidebar();
  window.addEventListener('resize', () => {
    if (layoutMode === 'atom') renderSlides();
  });
  document.addEventListener('click', (e) => {
    if (!ctxMenu.contains(e.target)) ctxMenu.close();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeContextMenu();
      closeDrawer();
      closeFolderDialog();
      if (isBatchEdit) toggleBatchEdit(false);
    }
  });
  Prefs.onChange((changes) => {
    if ('desktopLayout' in changes) {
      layoutMode = changes.desktopLayout === 'classic' ? 'classic' : 'atom';
      applyLayoutStyles();
      if (layoutMode === 'atom') renderSlides();
    }
    if ('atomLayoutConfig' in changes && changes.atomLayoutConfig) {
      config = { ...Prefs.defaults.atomLayoutConfig, ...changes.atomLayoutConfig };
      applyLayoutStyles();
      renderSlides();
    }
    if ('dockConfig' in changes && changes.dockConfig) {
      dockConfigRef = { ...Prefs.defaults.dockConfig, ...changes.dockConfig };
      applyLayoutStyles();
    }
    if ('minimalMode' in changes) {
      isMinimalMode = Boolean(changes.minimalMode);
      applyLayoutStyles();
    }
  });
}
