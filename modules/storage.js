// 37°NAV — 偏好设置与业务数据统一存储层
const FONT_IDS = new Set(['system', 'poppins', 'gloria', 'silkscreen']);

const cleanClockFormat = (v) => (v === '24h' ? '24h' : '12h');
const cleanFont = (v) => (FONT_IDS.has(v) ? v : 'poppins');
const cleanEngine = (v) => (typeof v === 'string' && /^[a-z0-9_-]{1,40}$/i.test(v) ? v : 'default');

export const MAX_POMODORO_HISTORY = 30;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function getLocalDateString(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const safe = Number.isNaN(d.getTime()) ? new Date() : d;
  const y = safe.getFullYear();
  const m = String(safe.getMonth() + 1).padStart(2, '0');
  const day = String(safe.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function normalizePomodoroHistory(list) {
  if (!Array.isArray(list)) return [];
  const map = new Map();
  for (const row of list) {
    if (!row || typeof row.date !== 'string' || !ISO_DATE_RE.test(row.date)) continue;
    const count = Math.floor(Number(row.count));
    if (!Number.isFinite(count) || count <= 0) continue;
    if (count > (map.get(row.date) || 0)) map.set(row.date, count);
  }
  return [...map.entries()]
    .map(([date, count]) => ({ date, count }))
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, MAX_POMODORO_HISTORY);
}

export function archiveDailyStatsToHistory(history, dailyStats) {
  const next = Array.isArray(history) ? [...history] : [];
  if (dailyStats && ISO_DATE_RE.test(dailyStats.date) && Number(dailyStats.count) > 0) {
    next.unshift({ date: dailyStats.date, count: Math.floor(Number(dailyStats.count)) });
  }
  return normalizePomodoroHistory(next);
}

export function completePomodoroDaySession(dailyStats, history, today = getLocalDateString()) {
  const sameDay = dailyStats?.date === today;
  const prev = Math.max(0, Math.floor(Number(dailyStats?.count)) || 0);
  return {
    dailyStats: { date: today, count: sameDay ? prev + 1 : 1 },
    pomodoroHistory: sameDay ? normalizePomodoroHistory(history) : archiveDailyStatsToHistory(history, dailyStats),
  };
}

export const Prefs = {
  defaults: {
    language:        'zh-CN',
    theme:           'carbon',
    shaderBg:        'none',
    wallpaperUrl:    'https://images.unsplash.com/photo-1505118380757-91f5f5632de0?w=1920&q=80',
    wallpaperBlur:   0,
    wallpaperDarken: 0.3,
    grainOpacity:    0.035,
    searchEngine:    'default',
    clockFormat:     '24h',
    dashboardFont:   'poppins',
    textDepth:       true,
    editLayoutMode:  false,
    showClock:       true,
    showWeather:     true,
    weatherCity:     '',
    weatherUnit:     'c',
    showSearchBar:   true,
    showQuotes:      true,
    quoteCategory:   'focus',
    customQuote:     '',
    showToDoList:    true,
    showQuickTools:  true,
    showZenButton:   true,
    ambienceType:    'none',
    ambienceVolume:  0.5,
    pomodoroConfig: {
      pomodoro: 25,
      shortBreak: 5,
      longBreak: 30,
      longBreakInterval: 4,
    },
    minimalMode:   false,
    desktopLayout: 'atom',
    atomLayoutConfig: {
      sidebarSide:       'right',
      sidebarAutoHide:   false,
      carouselDirection: 'vertical',
      panelWidth:        76,
      iconSize:          70,
      iconGap:           44,
      iconRadius:        20,
      clockScale:        100,
      searchWidth:       780,
      searchHeight:      54,
      searchRadius:      18,
      wheelPaging:       true,
      clockPosInMinimal: 'below',
    },
    dockConfig: {
      enabled:           true,
      autoHide:          false,
      reflection:        true,
      maxWidth:          70,
      borderRadius:      14,
      wholeOpacity:      100,
      bgEnabled:         true,
      borderEnabled:     true,
      bgOpacity:         15,
      bgBlur:            0,
      waveEnabled:       true,
      waveScale:         50,
      adaptiveTint:      true,
      minimalVisibility: 'both',
    },
    layoutOffsets: {
      clockX: 0, clockY: 0,
      centerX: 0, centerY: 0,
      quoteX: 0, quoteY: 0,
      atomStageX: 0, atomStageY: 0,
      atomSidebarX: 0, atomSidebarY: 0,
      rbDockX: 0, rbDockY: 0,
      tasksX: 0, tasksY: 0,
      zenX: 0, zenY: 0,
    },
  },

  async get(key) {
    const res = await chrome.storage.sync.get(key);
    return res[key] ?? this.defaults[key];
  },

  async getAll() {
    const raw = await chrome.storage.sync.get(null);
    const merged = { ...this.defaults, ...raw };
    merged.clockFormat = cleanClockFormat(merged.clockFormat);
    merged.dashboardFont = cleanFont(merged.dashboardFont);
    merged.searchEngine = cleanEngine(merged.searchEngine);
    return merged;
  },

  async set(key, value) {
    let next = value;
    if (key === 'clockFormat') next = cleanClockFormat(value);
    else if (key === 'dashboardFont') next = cleanFont(value);
    else if (key === 'searchEngine') next = cleanEngine(value);
    await chrome.storage.sync.set({ [key]: next });
  },

  async setMany(patch) {
    const next = { ...patch };
    if ('clockFormat' in next) next.clockFormat = cleanClockFormat(next.clockFormat);
    if ('dashboardFont' in next) next.dashboardFont = cleanFont(next.dashboardFont);
    if ('searchEngine' in next) next.searchEngine = cleanEngine(next.searchEngine);
    await chrome.storage.sync.set(next);
  },

  onChange(listener) {
    const wrapped = (changes) => {
      const flat = {};
      for (const k in changes) flat[k] = changes[k].newValue;
      listener(flat);
    };
    chrome.storage.sync.onChanged.addListener(wrapped);
    return () => chrome.storage.sync.onChanged.removeListener(wrapped);
  },
};

export const Store = {
  async get(key, fallback = null) {
    const res = await chrome.storage.local.get(key);
    return res[key] ?? fallback;
  },
  async set(key, value) {
    await chrome.storage.local.set({ [key]: value });
  },
  async setMany(obj) {
    await chrome.storage.local.set(obj);
  },
  async getDockItems() {
    const list = await this.get('rainbowDockItems', null);
    return Array.isArray(list) ? list : null;
  },
  async setDockItems(items) {
    await this.set('rainbowDockItems', items);
  },
  async getAtomGroups() {
    const list = await this.get('atomLayoutGroups', null);
    return Array.isArray(list) ? list : null;
  },
  async setAtomGroups(groups) {
    await this.set('atomLayoutGroups', groups);
  },
  async getTasks() {
    return (await this.get('tasks', [])) || [];
  },
  async setTasks(tasks) {
    await this.set('tasks', tasks);
  },
  async getNoteIds() {
    return (await this.get('noteIds', [])) || [];
  },
  async getNote(id) {
    return this.get(`note_${id}`, null);
  },
  async getAllNotes() {
    const ids = await this.getNoteIds();
    if (!ids.length) return [];
    const keys = ids.map((id) => `note_${id}`);
    const map = await chrome.storage.local.get(keys);
    return keys.map((k) => map[k]).filter(Boolean);
  },
  async saveNote(note) {
    const ids = await this.getNoteIds();
    const update = { [`note_${note.id}`]: note };
    if (!ids.includes(note.id)) {
      ids.unshift(note.id);
      update.noteIds = ids;
    }
    await chrome.storage.local.set(update);
  },
  async deleteNote(id) {
    const ids = (await this.getNoteIds()).filter((x) => x !== id);
    await Promise.all([
      chrome.storage.local.set({ noteIds: ids }),
      chrome.storage.local.remove(`note_${id}`),
    ]);
  },
  async getTimerState() {
    return (await this.get('timerState', null)) || { mode: 'pomodoro', isRunning: false, timeLeft: 1500, endTime: 0 };
  },
  async setTimerState(state) {
    await this.set('timerState', state);
  },
  async getDailyStats() {
    const today = getLocalDateString();
    const saved = await this.get('dailyStats', null);
    return saved?.date === today ? saved : { date: today, count: 0 };
  },
  async setDailyStats(stats) {
    await this.set('dailyStats', stats);
  },
  async getPomodoroHistory() {
    return normalizePomodoroHistory(await this.get('pomodoroHistory', []));
  },
  onChange(listener) {
    const wrapped = (changes) => {
      const flat = {};
      for (const k in changes) flat[k] = changes[k].newValue;
      listener(flat);
    };
    chrome.storage.local.onChanged.addListener(wrapped);
    return () => chrome.storage.local.onChanged.removeListener(wrapped);
  },
};
