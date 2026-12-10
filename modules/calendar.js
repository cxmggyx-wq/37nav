import { toast } from './toast.js';
import { el } from './ui-shared.js';
const EVENTS_KEY = 'acrylic:calendarEventsV1';
const WEEKDAYS_MON = ['一', '二', '三', '四', '五', '六', '日'];
const WEEKDAYS_SUN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const LUNAR_DAYS = [
  '', '初一', '初二', '初三', '初四', '初五', '初六', '初七', '初八', '初九', '初十',
  '十一', '十二', '十三', '十四', '十五', '十六', '十七', '十八', '十九', '二十',
  '廿一', '廿二', '廿三', '廿四', '廿五', '廿六', '廿七', '廿八', '廿九', '三十',
];
const STEMS = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸'];
const BRANCHES = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];
const ANIMALS = ['鼠', '牛', '虎', '兔', '龙', '蛇', '马', '羊', '猴', '鸡', '狗', '猪'];
const SOLAR_TERM_NAMES = [
  '小寒', '大寒', '立春', '雨水', '惊蛰', '春分',
  '清明', '谷雨', '立夏', '小满', '芒种', '夏至',
  '小暑', '大暑', '立秋', '处暑', '白露', '秋分',
  '寒露', '霜降', '立冬', '小雪', '大雪', '冬至',
];
const SOLAR_TERM_C21 = [
  5.4055, 20.12, 3.87, 18.73, 5.63, 20.646,
  4.81, 20.1, 5.52, 21.04, 5.678, 21.37,
  7.108, 22.83, 7.5, 23.13, 7.646, 23.042,
  8.318, 23.438, 7.438, 22.36, 7.18, 21.94,
];
function getSolarTerm(date) {
  const y = date.getFullYear();
  if (y < 2000 || y > 2099) return '';
  const m = date.getMonth(); // 0..11
  const d = date.getDate();
  const yy = y % 100;
  const leap = Math.floor((yy - 1) / 4);
  for (let k = 0; k < 2; k++) {
    const idx = m * 2 + k;
    const termDay = Math.floor(yy * 0.2422 + SOLAR_TERM_C21[idx]) - (idx < 2 ? Math.floor((yy - 1) / 4) : leap);
    if (d === termDay) return SOLAR_TERM_NAMES[idx];
  }
  return '';
}
const SOLAR_FESTIVALS = {
  '1-1': '元旦节',
  '2-14': '情人节',
  '3-8': '妇女节',
  '3-12': '植树节',
  '4-1': '愚人节',
  '5-1': '劳动节',
  '5-4': '青年节',
  '6-1': '儿童节',
  '7-1': '建党节',
  '8-1': '建军节',
  '9-10': '教师节',
  '10-1': '国庆节',
  '10-31': '万圣节',
  '12-24': '平安夜',
  '12-25': '圣诞节',
};
const LUNAR_FESTIVALS = {
  '正月-初一': '春节',
  '正月-十五': '元宵节',
  '二月-初二': '龙抬头',
  '五月-初五': '端午节',
  '七月-初七': '七夕节',
  '七月-十五': '中元节',
  '八月-十五': '中秋节',
  '九月-初九': '重阳节',
  '腊月-初八': '腊八节',
  '腊月-廿三': '小年',
};
const HOLIDAY_BADGES = {
  '2026-01-01': '假', '2026-01-02': '假', '2026-01-03': '假', '2026-01-04': '班',
  '2026-02-14': '班', '2026-02-15': '假', '2026-02-16': '假', '2026-02-17': '假',
  '2026-02-18': '假', '2026-02-19': '假', '2026-02-20': '假', '2026-02-21': '假', '2026-02-22': '假', '2026-02-28': '班',
  '2026-04-04': '假', '2026-04-05': '假', '2026-04-06': '假',
  '2026-05-01': '假', '2026-05-02': '假', '2026-05-03': '假', '2026-05-04': '假', '2026-05-05': '假', '2026-05-09': '班',
  '2026-06-19': '假', '2026-06-20': '假', '2026-06-21': '假',
  '2026-09-25': '假', '2026-09-26': '假', '2026-09-27': '假',
  '2026-10-01': '假', '2026-10-02': '假', '2026-10-03': '假', '2026-10-04': '假',
  '2026-10-05': '假', '2026-10-06': '假', '2026-10-07': '假', '2026-10-10': '班',
  '2027-01-01': '假', '2027-01-02': '假', '2027-01-03': '假',
  '2027-02-05': '假', '2027-02-06': '假', '2027-02-07': '假', '2027-02-08': '假',
  '2027-02-09': '假', '2027-02-10': '假', '2027-02-11': '假', '2027-02-12': '假', '2027-02-13': '假', '2027-02-14': '班',
  '2027-04-03': '假', '2027-04-04': '假', '2027-04-05': '假',
  '2027-05-01': '假', '2027-05-02': '假', '2027-05-03': '假', '2027-05-04': '假', '2027-05-05': '假',
  '2027-06-09': '假', '2027-06-10': '假', '2027-06-11': '假',
  '2027-09-15': '假', '2027-09-16': '假', '2027-09-17': '假',
  '2027-10-01': '假', '2027-10-02': '假', '2027-10-03': '假', '2027-10-04': '假',
  '2027-10-05': '假', '2027-10-06': '假', '2027-10-07': '假',
};
const QUICK_HOLIDAYS = [
  { name: '元旦节', date: '2027-01-01', days: 3 },
  { name: '春节',   date: '2027-02-06', days: 9 },
  { name: '清明节', date: '2027-04-05', days: 3 },
  { name: '劳动节', date: '2027-05-01', days: 5 },
  { name: '端午节', date: '2027-06-09', days: 3 },
  { name: '中秋节', date: '2027-09-15', days: 3 },
  { name: '国庆节', date: '2027-10-01', days: 7 },
];
const YI_POOL = ['祭祀', '祈福', '出行', '会友', '求学', '整理', '读书', '沐浴', '纳财', '开市', '栽种', '修造'];
const JI_POOL = ['动土', '安葬', '词讼', '熬夜', '远行', '破土', '置产', '争执', '急躁', '移徙'];
const lunarFormatter = (() => {
  try {
    return new Intl.DateTimeFormat('zh-CN-u-ca-chinese', { month: 'long', day: 'numeric' });
  } catch {
    return null;
  }
})();
let backdropEl = null;
let keyHandler = null;
let selectedDate = new Date();
let viewYear = selectedDate.getFullYear();
let viewMonth = selectedDate.getMonth();
let openPopover = null; // 'holidays' | 'year' | null
let eventsMap = {}; // { 'YYYY-MM-DD': [{ id, text, done }] }
let lastWheelTs = 0;
function loadEvents() {
  try {
    const raw = localStorage.getItem(EVENTS_KEY);
    const parsed = JSON.parse(raw || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}
function saveEvents() {
  try {
    localStorage.setItem(EVENTS_KEY, JSON.stringify(eventsMap));
  } catch {
  }
}
function toIsoDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
function isSameDay(a, b) {
  return a.getFullYear() === b.getFullYear()
    && a.getMonth() === b.getMonth()
    && a.getDate() === b.getDate();
}
function getIsoWeekNumber(date) {
  const tmp = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = tmp.getUTCDay() || 7;
  tmp.setUTCDate(tmp.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
  return Math.ceil((((tmp - yearStart) / 86400000) + 1) / 7);
}
function getLunarInfo(date) {
  if (!lunarFormatter) return { month: '', day: '', short: '', full: '' };
  try {
    const parts = lunarFormatter.formatToParts(date);
    const monthPart = parts.find((p) => p.type === 'month')?.value || '';
    const dayNum = parseInt(parts.find((p) => p.type === 'day')?.value || '1', 10);
    const monthName = monthPart.replace(/^十一月$/, '冬月').replace(/^十二月$/, '腊月').replace(/^一月$/, '正月');
    const dayName = LUNAR_DAYS[dayNum] || String(dayNum);
    return {
      month: monthName,
      day: dayName,
      short: dayNum === 1 ? monthName : dayName,
      full: `${monthName}${dayName}`,
    };
  } catch {
    return { month: '', day: '', short: '', full: '' };
  }
}
function getGanZhiYear(year) {
  const offset = (year - 4) % 60;
  const idx = offset < 0 ? offset + 60 : offset;
  return `${STEMS[idx % 10]}${BRANCHES[idx % 12]}年 · ${ANIMALS[idx % 12]}年`;
}
function getZodiacSign(month, day) {
  const m = month + 1;
  const bounds = [
    [1, 20, '摩羯座'], [2, 19, '水瓶座'], [3, 21, '双鱼座'], [4, 20, '白羊座'],
    [5, 21, '金牛座'], [6, 22, '双子座'], [7, 23, '巨蟹座'], [8, 23, '狮子座'],
    [9, 23, '处女座'], [10, 24, '天秤座'], [11, 23, '天蝎座'], [12, 22, '射手座'],
  ];
  for (let i = 0; i < bounds.length; i++) {
    if (m === bounds[i][0]) return day < bounds[i][1] ? bounds[i][2] : bounds[(i + 1) % 12][2];
  }
  return '射手座';
}
function getFestival(date, lunar) {
  const lunarKey = `${lunar.month}-${lunar.day}`;
  if (LUNAR_FESTIVALS[lunarKey]) return LUNAR_FESTIVALS[lunarKey];
  const tomorrow = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
  const tomLunar = getLunarInfo(tomorrow);
  if (tomLunar.month === '正月' && tomLunar.day === '初一') return '除夕';
  const solarKey = `${date.getMonth() + 1}-${date.getDate()}`;
  if (SOLAR_FESTIVALS[solarKey]) return SOLAR_FESTIVALS[solarKey];
  return '';
}
function getAlmanac(date) {
  const seed = date.getFullYear() * 372 + (date.getMonth() + 1) * 31 + date.getDate();
  const yi = [];
  const ji = [];
  for (let i = 0; i < 4; i++) yi.push(YI_POOL[(seed + i * 3) % YI_POOL.length]);
  for (let i = 0; i < 3; i++) ji.push(JI_POOL[(seed + i * 2 + 1) % JI_POOL.length]);
  return { yi: [...new Set(yi)], ji: [...new Set(ji)] };
}
function getYearProgress(date) {
  const start = new Date(date.getFullYear(), 0, 1);
  const end = new Date(date.getFullYear() + 1, 0, 1);
  const total = Math.round((end - start) / 86400000);
  const dayOfYear = Math.floor((new Date(date.getFullYear(), date.getMonth(), date.getDate()) - start) / 86400000) + 1;
  const pct = Math.round((dayOfYear / total) * 1000) / 10;
  return { dayOfYear, total, remaining: total - dayOfYear, pct };
}
function diffDaysFromToday(date) {
  const now = new Date();
  const a = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const b = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.round((b - a) / 86400000);
}
function getRelativeDayText(date) {
  const diff = diffDaysFromToday(date);
  if (diff === 0) return '今天';
  if (diff === 1) return '明天';
  if (diff === -1) return '昨天';
  return diff > 0 ? `${diff}天后` : `${Math.abs(diff)}天前`;
}
function getNextUpcomingHoliday() {
  const today = new Date();
  const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  for (const h of QUICK_HOLIDAYS) {
    const [y, m, d] = h.date.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    const diff = Math.round((dt - todayStart) / 86400000);
    if (diff >= 0) return { ...h, diff, y, m, d };
  }
  return null;
}
function monthHasEvents(year, month) {
  const prefix = `${year}-${String(month + 1).padStart(2, '0')}-`;
  return Object.keys(eventsMap).some((k) => k.startsWith(prefix) && Array.isArray(eventsMap[k]) && eventsMap[k].length > 0);
}
function closeCalendarModal() {
  if (!backdropEl) return;
  const el = backdropEl;
  backdropEl = null;
  openPopover = null;
  if (keyHandler) {
    document.removeEventListener('keydown', keyHandler);
    keyHandler = null;
  }
  el.classList.remove('is-open');
  window.setTimeout(() => el.remove(), 220);
}
function selectDateAndRender(year, month, day) {
  const daysInTarget = new Date(year, month + 1, 0).getDate();
  const safeDay = Math.min(day, daysInTarget);
  selectedDate = new Date(year, month, safeDay);
  viewYear = selectedDate.getFullYear();
  viewMonth = selectedDate.getMonth();
  openPopover = null;
  renderCalendar();
}
function renderCalendar() {
  if (!backdropEl) return;
  const shell = backdropEl.querySelector('.rb-cal-shell');
  if (!shell) return;
  const existingClose = shell.querySelector('.rb-modal-close-btn');
  shell.textContent = '';
  if (existingClose) shell.appendChild(existingClose);
  const today = new Date();
  const monthsCol = document.createElement('aside');
  monthsCol.className = 'rb-cal-months';
  const yearHead = document.createElement('button');
  yearHead.type = 'button';
  yearHead.className = 'rb-cal-year-chip';
  yearHead.textContent = `${viewYear}`;
  yearHead.title = '切换年份';
  yearHead.onclick = (e) => {
    e.stopPropagation();
    openPopover = openPopover === 'year' ? null : 'year';
    renderCalendar();
  };
  monthsCol.appendChild(yearHead);
  for (let m = 0; m < 12; m++) {
    const btn = document.createElement('button');
    btn.type = 'button';
    const isCurMonth = viewYear === today.getFullYear() && m === today.getMonth();
    const hasEv = monthHasEvents(viewYear, m);
    btn.className = `rb-cal-month-btn${m === viewMonth ? ' is-active' : ''}${isCurMonth ? ' is-current-month' : ''}`;
    btn.textContent = `${m + 1}月`;
    if (hasEv) {
      const dot = document.createElement('span');
      dot.className = 'rb-cal-month-dot';
      btn.appendChild(dot);
    }
    btn.onclick = () => selectDateAndRender(viewYear, m, selectedDate.getDate());
    monthsCol.appendChild(btn);
  }
  const centerCol = document.createElement('section');
  centerCol.className = 'rb-cal-center';
  centerCol.addEventListener('wheel', (e) => {
    const now = Date.now();
    if (now - lastWheelTs < 340 || Math.abs(e.deltaY) < 24) return;
    e.preventDefault();
    lastWheelTs = now;
    const step = e.deltaY > 0 ? 1 : -1;
    const next = new Date(viewYear, viewMonth + step, 1);
    selectDateAndRender(next.getFullYear(), next.getMonth(), selectedDate.getDate());
  }, { passive: false });
  const nextHol = getNextUpcomingHoliday();
  const toolbar = el('div', { class: 'rb-cal-toolbar' },
    el('div', { class: 'rb-cal-tool-group' },
      el('button', { type: 'button', class: 'rb-cal-tool-btn', text: '假期安排 ▾', onClick: (e) => { e.stopPropagation(); openPopover = openPopover === 'holidays' ? null : 'holidays'; renderCalendar(); } }),
      nextHol ? el('button', {
        type: 'button', class: 'rb-cal-countdown-pill',
        text: nextHol.diff === 0 ? `🎉 今天是${nextHol.name}` : `距${nextHol.name} ${nextHol.diff} 天`,
        title: `点击跳转至 ${nextHol.date}（放假 ${nextHol.days} 天）`,
        onClick: () => selectDateAndRender(nextHol.y, nextHol.m - 1, nextHol.d),
      }) : null
    ),
    el('div', { class: 'rb-cal-nav' },
      el('button', { type: 'button', class: 'rb-cal-nav-arrow', text: '‹', title: '上个月', onClick: () => { const n = new Date(viewYear, viewMonth - 1, 1); selectDateAndRender(n.getFullYear(), n.getMonth(), selectedDate.getDate()); } }),
      el('button', { type: 'button', class: 'rb-cal-current-date', text: `${viewYear}年${viewMonth + 1}月`, title: '点击切换年份', onClick: (e) => { e.stopPropagation(); openPopover = openPopover === 'year' ? null : 'year'; renderCalendar(); } }),
      el('button', { type: 'button', class: 'rb-cal-nav-arrow', text: '›', title: '下个月', onClick: () => { const n = new Date(viewYear, viewMonth + 1, 1); selectDateAndRender(n.getFullYear(), n.getMonth(), selectedDate.getDate()); } })
    ),
    el('button', { type: 'button', class: 'rb-cal-tool-btn rb-cal-today-btn', text: '回到今天', disabled: isSameDay(selectedDate, today), onClick: () => selectDateAndRender(today.getFullYear(), today.getMonth(), today.getDate()) })
  );
  if (openPopover === 'holidays') {
    toolbar.appendChild(el('div', { class: 'rb-cal-popover rb-cal-holiday-list' },
      QUICK_HOLIDAYS.map((h) => {
        const [y, m, d] = h.date.split('-').map(Number);
        const diff = diffDaysFromToday(new Date(y, m - 1, d));
        return el('button', { type: 'button', class: 'rb-cal-holiday-item', onClick: () => selectDateAndRender(y, m - 1, d) },
          el('span', { text: `${h.name}（${h.days}天）` }),
          el('span', { class: 'rb-cal-holiday-meta', text: diff > 0 ? `${m}/${d} · ${diff}天后` : (diff === 0 ? '今天' : `${m}/${d}`) })
        );
      })
    ));
  } else if (openPopover === 'year') {
    toolbar.appendChild(el('div', { class: 'rb-cal-popover rb-cal-year-picker' },
      Array.from({ length: 9 }, (_, i) => viewYear - 4 + i).map((y) => el('button', {
        type: 'button', class: `rb-cal-month-btn${y === viewYear ? ' is-active' : ''}`, text: `${y}年`,
        onClick: () => selectDateAndRender(y, viewMonth, selectedDate.getDate()),
      }))
    ));
  }
  const weekdaysRow = el('div', { class: 'rb-cal-weekdays' },
    WEEKDAYS_MON.map((w, idx) => el('span', { class: idx >= 5 ? 'is-weekend' : '', text: `周${w}` }))
  );
  const grid = el('div', { class: 'rb-cal-grid' });
  const firstOfMonth = new Date(viewYear, viewMonth, 1);
  const gridStart = new Date(viewYear, viewMonth, 1 - ((firstOfMonth.getDay() + 6) % 7));
  for (let i = 0; i < 42; i++) {
    const cellDate = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
    const iso = toIsoDate(cellDate);
    const lunar = getLunarInfo(cellDate);
    const festival = getFestival(cellDate, lunar);
    const solarTerm = getSolarTerm(cellDate);
    const badgeType = HOLIDAY_BADGES[iso];
    const dayEvents = eventsMap[iso] || [];
    const isTodayCell = isSameDay(cellDate, today);
    const isWeekend = cellDate.getDay() === 0 || cellDate.getDay() === 6;
    const cls = [
      'rb-cal-cell',
      cellDate.getMonth() !== viewMonth && 'is-other-month',
      (isWeekend || badgeType === '假') && 'is-weekend',
      badgeType === '假' && 'is-holiday',
      isTodayCell && 'is-today-cell',
      isSameDay(cellDate, selectedDate) && 'is-selected',
    ].filter(Boolean).join(' ');
    const cell = el('button', {
      type: 'button', class: cls,
      title: (festival || solarTerm) ? [festival, solarTerm].filter(Boolean).join(' · ') : undefined,
      onClick: () => selectDateAndRender(cellDate.getFullYear(), cellDate.getMonth(), cellDate.getDate()),
    },
      el('span', { class: 'rb-cal-day-num', text: String(cellDate.getDate()) }),
      el('span', { class: `rb-cal-day-sub${festival ? ' is-festival' : (solarTerm ? ' is-term' : '')}`, text: festival || solarTerm || lunar.short }),
      dayEvents.length ? el('span', { class: 'rb-cal-ev-dots' }, dayEvents.slice(0, 3).map((ev) => el('i', { class: ev?.done ? 'is-done' : '' }))) : null,
      isTodayCell ? el('span', { class: 'rb-cal-badge is-today', text: '今' })
        : badgeType === '假' ? el('span', { class: 'rb-cal-badge is-holiday', text: '假' })
        : badgeType === '班' ? el('span', { class: 'rb-cal-badge is-work', text: '班' }) : null
    );
    grid.appendChild(cell);
  }
  centerCol.append(toolbar, weekdaysRow, grid, el('div', { class: 'rb-cal-grid-hint', text: '支持滚轮切换月份、方向键选择日期、点击右侧添加日程备忘' }));
  const selIso = toIsoDate(selectedDate);
  const selLunar = getLunarInfo(selectedDate);
  const selFest = getFestival(selectedDate, selLunar);
  const selTerm = getSolarTerm(selectedDate);
  const progress = getYearProgress(selectedDate);
  const almanac = getAlmanac(selectedDate);
  const dayList = eventsMap[selIso] || [];
  const schedInput = el('input', { type: 'text', class: 'rb-cal-schedule-input', placeholder: '添加日程或备忘…' });
  const addScheduleItem = () => {
    const text = schedInput.value.trim();
    if (!text) return;
    if (!Array.isArray(eventsMap[selIso])) eventsMap[selIso] = [];
    eventsMap[selIso].push({ id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, text, done: false });
    saveEvents();
    toast.success('已添加日程');
    renderCalendar();
  };
  schedInput.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') addScheduleItem(); });
  const detailCol = el('aside', { class: 'rb-cal-detail' },
    el('div', { class: 'rb-cal-hero-row' },
      el('div', { class: 'rb-cal-detail-big', text: String(selectedDate.getDate()) }),
      el('div', { class: 'rb-cal-hero-meta' },
        el('div', { class: 'rb-cal-detail-iso', text: `${selectedDate.getFullYear()}年${selectedDate.getMonth() + 1}月 · ${WEEKDAYS_SUN[selectedDate.getDay()]}` }),
        el('div', { class: 'rb-cal-detail-lunar', text: `农历${selLunar.full}` }),
        el('div', { class: 'rb-cal-detail-ganzhi', text: `${getRelativeDayText(selectedDate)} · 第 ${getIsoWeekNumber(selectedDate)} 周 · ${getZodiacSign(selectedDate.getMonth(), selectedDate.getDate())}` })
      )
    ),
    el('div', { class: 'rb-cal-tag-row' },
      el('span', { class: 'rb-cal-mini-tag', text: getGanZhiYear(selectedDate.getFullYear()) }),
      selFest ? el('span', { class: 'rb-cal-mini-tag is-fest', text: selFest }) : null,
      selTerm ? el('span', { class: 'rb-cal-mini-tag is-term', text: `节气 · ${selTerm}` }) : null
    ),
    el('div', { class: 'rb-cal-year-prog' },
      el('div', { class: 'rb-cal-year-head' }, el('span', { text: `今年第 ${progress.dayOfYear}/${progress.total} 天` }), el('b', { text: `${progress.pct}%` })),
      el('div', { class: 'rb-cal-year-track' }, el('div', { class: 'rb-cal-year-fill', style: { width: `${progress.pct}%` } }))
    ),
    el('div', { class: 'rb-cal-schedule-card' },
      el('div', { class: 'rb-cal-schedule-head' }, el('span', { text: '当日日程 / 备忘' }), el('span', { class: 'rb-cal-schedule-count', text: `${dayList.length} 项` })),
      el('div', { class: 'rb-cal-schedule-form' }, schedInput, el('button', { type: 'button', class: 'rb-cal-schedule-add', text: '+', title: '添加日程', onClick: addScheduleItem })),
      el('div', { class: 'rb-cal-schedule-list' },
        dayList.length === 0
          ? el('div', { class: 'rb-cal-schedule-empty', text: '暂无日程，在上方输入即可记录' })
          : dayList.map((ev) => el('div', { class: `rb-cal-schedule-item${ev.done ? ' is-done' : ''}` },
              el('button', { type: 'button', class: 'rb-cal-schedule-chk', text: ev.done ? '✓' : '', title: ev.done ? '标记未完成' : '标记已完成', onClick: () => { ev.done = !ev.done; saveEvents(); renderCalendar(); } }),
              el('span', { class: 'rb-cal-schedule-text', text: ev.text }),
              el('button', { type: 'button', class: 'rb-cal-schedule-del', text: '×', title: '删除日程', onClick: () => { eventsMap[selIso] = (eventsMap[selIso] || []).filter((x) => x.id !== ev.id); if (!eventsMap[selIso].length) delete eventsMap[selIso]; saveEvents(); renderCalendar(); } })
            ))
      )
    ),
    el('div', { class: 'rb-cal-almanac' },
      el('div', { class: 'rb-cal-almanac-col' }, el('span', { class: 'rb-cal-almanac-badge is-yi', text: '宜' }), el('div', { text: almanac.yi.join(' · ') })),
      el('div', { class: 'rb-cal-almanac-col' }, el('span', { class: 'rb-cal-almanac-badge is-ji', text: '忌' }), el('div', { text: almanac.ji.join(' · ') }))
    )
  );
  shell.append(monthsCol, centerCol, detailCol);
}
export function openCalendarModal() {
  if (backdropEl) return;
  eventsMap = loadEvents();
  selectedDate = new Date();
  viewYear = selectedDate.getFullYear();
  viewMonth = selectedDate.getMonth();
  openPopover = null;
  backdropEl = el('div', {
    class: 'rb-modal-backdrop',
    onClick: (e) => {
      if (e.target === backdropEl) closeCalendarModal();
      else if (openPopover) { openPopover = null; renderCalendar(); }
    },
  },
    el('div', { class: 'rb-modal-shell rb-cal-shell', role: 'dialog', 'aria-label': '日历' },
      el('button', { type: 'button', class: 'rb-modal-close-btn', text: '✕', title: '关闭 (Esc)', onClick: closeCalendarModal })
    )
  );
  document.body.appendChild(backdropEl);
  renderCalendar();
  requestAnimationFrame(() => backdropEl?.classList.add('is-open'));
  keyHandler = (e) => {
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') {
      if (e.key === 'Escape') document.activeElement.blur();
      return;
    }
    if (e.key === 'Escape') {
      if (openPopover) {
        openPopover = null;
        renderCalendar();
      } else {
        closeCalendarModal();
      }
      return;
    }
    const deltaMap = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (e.key in deltaMap) {
      e.preventDefault();
      const next = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), selectedDate.getDate() + deltaMap[e.key]);
      selectDateAndRender(next.getFullYear(), next.getMonth(), next.getDate());
    }
  };
  document.addEventListener('keydown', keyHandler);
}
export function initCalendar() {
  const dateEl = document.getElementById('date-text');
  if (!dateEl) return;
  dateEl.classList.add('is-calendar-trigger');
  dateEl.title = '点击打开日历';
  dateEl.setAttribute('role', 'button');
  dateEl.setAttribute('tabindex', '0');
  dateEl.addEventListener('click', (e) => {
    e.stopPropagation();
    openCalendarModal();
  });
  dateEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openCalendarModal();
    }
  });
}
