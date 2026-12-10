// 37°NAV — 顶部时间组件（等宽防抖、可选秒数与质感、点击弹出时间中心与世界时钟）
import { Prefs } from './storage.js';
import { DOM } from './dom.js';
import { el } from './ui-shared.js';

const CLOCK_PREFS_KEY = '37nav_clock_prefs_v1';
const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const WEEKDAYS_FULL = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
const LUNAR_DAYS = [
  '', '初一', '初二', '初三', '初四', '初五', '初六', '初七', '初八', '初九', '初十',
  '十一', '十二', '十三', '十四', '十五', '十六', '十七', '十八', '十九', '二十',
  '廿一', '廿二', '廿三', '廿四', '廿五', '廿六', '廿七', '廿八', '廿九', '三十',
];

const WORLD_CITY_PRESETS = [
  { tz: 'Asia/Tokyo',          name: '东京',   region: '日本' },
  { tz: 'Asia/Seoul',          name: '首尔',   region: '韩国' },
  { tz: 'Asia/Singapore',      name: '新加坡', region: '新加坡' },
  { tz: 'Australia/Sydney',    name: '悉尼',   region: '澳大利亚' },
  { tz: 'Asia/Dubai',          name: '迪拜',   region: '阿联酋' },
  { tz: 'Europe/London',       name: '伦敦',   region: '英国' },
  { tz: 'Europe/Paris',        name: '巴黎',   region: '法国' },
  { tz: 'Europe/Berlin',       name: '柏林',   region: '德国' },
  { tz: 'America/New_York',    name: '纽约',   region: '美国东部' },
  { tz: 'America/Los_Angeles', name: '旧金山', region: '美国西部' },
  { tz: 'America/Vancouver',   name: '温哥华', region: '加拿大' },
  { tz: 'Pacific/Auckland',    name: '奥克兰', region: '新西兰' },
];

const CLOCK_STYLES = [
  { id: 'solid',    label: '纯白' },
  { id: 'gradient', label: '流光' },
  { id: 'glow',     label: '微光' },
];

const chineseCalFmt = (() => {
  try {
    return new Intl.DateTimeFormat('zh-CN-u-ca-chinese', { month: 'long', day: 'numeric' });
  } catch {
    return null;
  }
})();

function loadClockPrefs() {
  try {
    const raw = JSON.parse(localStorage.getItem(CLOCK_PREFS_KEY) || '{}');
    return {
      showSeconds: Boolean(raw.showSeconds),
      blinkColon: raw.blinkColon !== false,
      clockStyle: ['solid', 'gradient', 'glow'].includes(raw.clockStyle) ? raw.clockStyle : 'solid',
      worldCities: Array.isArray(raw.worldCities)
        ? raw.worldCities.filter((tz) => WORLD_CITY_PRESETS.some((c) => c.tz === tz))
        : ['Asia/Tokyo', 'Europe/London', 'America/New_York'],
    };
  } catch {
    return {
      showSeconds: false,
      blinkColon: true,
      clockStyle: 'solid',
      worldCities: ['Asia/Tokyo', 'Europe/London', 'America/New_York'],
    };
  }
}

function saveClockPrefs(p) {
  try { localStorage.setItem(CLOCK_PREFS_KEY, JSON.stringify(p)); } catch { /* ignore */ }
}

function formatLunar(date) {
  if (!chineseCalFmt) return '';
  try {
    const parts = chineseCalFmt.formatToParts(date);
    const monthRaw = parts.find((p) => p.type === 'month')?.value || '';
    const dayNum = parseInt(parts.find((p) => p.type === 'day')?.value || '1', 10);
    const month = monthRaw.replace(/^十一月$/, '冬月').replace(/^十二月$/, '腊月').replace(/^一月$/, '正月');
    return `${month}${LUNAR_DAYS[dayNum] || ''}`;
  } catch {
    return '';
  }
}

function getTzParts(date, timeZone) {
  try {
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = {};
    fmt.formatToParts(date).forEach((p) => { parts[p.type] = p.value; });
    const h = Number(parts.hour) % 24;
    const m = Number(parts.minute);
    const y = Number(parts.year);
    const mo = Number(parts.month);
    const d = Number(parts.day);
    return { y, mo, d, h, m };
  } catch {
    return { y: date.getFullYear(), mo: date.getMonth() + 1, d: date.getDate(), h: date.getHours(), m: date.getMinutes() };
  }
}

function getRelativeDayAndOffset(now, timeZone) {
  const local = { y: now.getFullYear(), mo: now.getMonth() + 1, d: now.getDate(), h: now.getHours(), m: now.getMinutes() };
  const target = getTzParts(now, timeZone);
  const localUtc = Date.UTC(local.y, local.mo - 1, local.d, local.h, local.m);
  const targetUtc = Date.UTC(target.y, target.mo - 1, target.d, target.h, target.m);
  const diffHours = Math.round((targetUtc - localUtc) / 3600000);
  const offsetText = diffHours === 0 ? '同区' : (diffHours > 0 ? `+${diffHours}h` : `${diffHours}h`);

  const localDay = Date.UTC(local.y, local.mo - 1, local.d);
  const targetDay = Date.UTC(target.y, target.mo - 1, target.d);
  const dayDiff = Math.round((targetDay - localDay) / 86400000);
  const dayText = dayDiff > 0 ? '明天' : (dayDiff < 0 ? '昨天' : '今天');
  return { target, offsetText, dayText };
}

function getYearStats(now) {
  const start = new Date(now.getFullYear(), 0, 1);
  const end = new Date(now.getFullYear() + 1, 0, 1);
  const totalDays = Math.round((end - start) / 86400000);
  const dayOfYear = Math.floor((now - start) / 86400000) + 1;
  const weekOfYear = Math.ceil((dayOfYear + start.getDay()) / 7);
  const yearPct = ((now - start) / (end - start)) * 100;

  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dayPct = ((now - dayStart) / 86400000) * 100;
  return { totalDays, dayOfYear, weekOfYear, yearPct, dayPct };
}

function getLocalGmtLabel(now) {
  const mins = -now.getTimezoneOffset();
  const sign = mins >= 0 ? '+' : '-';
  const abs = Math.abs(mins);
  const hh = Math.floor(abs / 60);
  const mm = abs % 60;
  return mm ? `GMT${sign}${hh}:${String(mm).padStart(2, '0')}` : `GMT${sign}${hh}`;
}

export async function initClock() {
  const prefs = loadClockPrefs();
  let is24Hour = true;
  let tickTimer = 0;
  let alignTimeout = 0;

  // Desktop clock span refs
  let hSpan = null;
  let colonSpan = null;
  let mSpan = null;
  let secSpan = null;
  let periodSpan = null;

  // Time Center modal refs
  let modalOpen = false;
  let modalBackdrop = null;
  let modalTimeEl = null;
  let modalDateEl = null;
  let dayPctText = null;
  let dayFillEl = null;
  let yearPctText = null;
  let yearFillEl = null;
  let worldListEl = null;
  let cityPickerEl = null;

  function ensureClockSpans() {
    const clockEl = DOM.clock;
    if (!clockEl) return false;
    if (!hSpan || !clockEl.contains(hSpan)) {
      clockEl.textContent = '';
      hSpan = el('span', { class: 'clock-h' });
      colonSpan = el('span', { class: 'clock-colon', text: ':' });
      mSpan = el('span', { class: 'clock-m' });
      secSpan = el('span', { class: 'clock-sec' });
      periodSpan = el('span', { class: 'clock-period' });
      clockEl.append(hSpan, colonSpan, mSpan, secSpan, periodSpan);
      clockEl.setAttribute('role', 'button');
      clockEl.setAttribute('tabindex', '0');
      clockEl.setAttribute('title', '点击打开时间中心与世界时钟');
    }
    clockEl.dataset.clockStyle = prefs.clockStyle;
    clockEl.classList.toggle('is-colon-blink', prefs.blinkColon);
    clockEl.classList.toggle('has-seconds', prefs.showSeconds);
    return true;
  }

  function formatCityTime(target) {
    const mm = String(target.m).padStart(2, '0');
    if (is24Hour) return `${String(target.h).padStart(2, '0')}:${mm}`;
    const h12 = target.h % 12 || 12;
    const ap = target.h >= 12 ? 'PM' : 'AM';
    return `${h12}:${mm} ${ap}`;
  }

  function renderWorldCities(now) {
    if (!worldListEl) return;
    worldListEl.innerHTML = '';
    if (!prefs.worldCities.length) {
      worldListEl.appendChild(el('div', { class: 'clock-world-empty', text: '点击右上角「+ 添加城市」关注其他时区' }));
      return;
    }
    prefs.worldCities.forEach((tz) => {
      const preset = WORLD_CITY_PRESETS.find((c) => c.tz === tz);
      if (!preset) return;
      const { target, offsetText, dayText } = getRelativeDayAndOffset(now, tz);
      const isDay = target.h >= 6 && target.h < 19;

      const row = el('div', { class: 'clock-world-card' },
        el('div', { class: 'clock-world-left' },
          el('span', { class: 'clock-world-icon', text: isDay ? '☀️' : '🌙', 'aria-hidden': 'true' }),
          el('div', { class: 'clock-world-meta' },
            el('div', { class: 'clock-world-name', text: preset.name }),
            el('div', { class: 'clock-world-sub', text: `${dayText} · ${offsetText}` })
          )
        ),
        el('div', { class: 'clock-world-right' },
          el('span', { class: 'clock-world-time', text: formatCityTime(target) }),
          el('button', {
            type: 'button',
            class: 'clock-world-del',
            title: `移除 ${preset.name}`,
            text: '×',
            onClick: () => {
              prefs.worldCities = prefs.worldCities.filter((id) => id !== tz);
              saveClockPrefs(prefs);
              renderWorldCities(new Date());
              syncCityPicker();
            },
          })
        )
      );
      worldListEl.appendChild(row);
    });
  }

  function syncCityPicker() {
    if (!cityPickerEl) return;
    cityPickerEl.querySelectorAll('.clock-city-chip').forEach((chip) => {
      chip.classList.toggle('is-active', prefs.worldCities.includes(chip.dataset.tz));
    });
  }

  function renderModal(now) {
    if (!modalOpen || !modalBackdrop) return;
    const hRaw = now.getHours();
    const mm = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    if (modalTimeEl) {
      if (is24Hour) {
        modalTimeEl.textContent = `${String(hRaw).padStart(2, '0')}:${mm}:${ss}`;
      } else {
        const ap = hRaw >= 12 ? 'PM' : 'AM';
        modalTimeEl.textContent = `${hRaw % 12 || 12}:${mm}:${ss} ${ap}`;
      }
    }
    if (modalDateEl) {
      const lunar = formatLunar(now);
      const base = `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日 ${WEEKDAYS_FULL[now.getDay()]}`;
      modalDateEl.textContent = lunar ? `${base} · 农历${lunar}` : base;
    }

    const stats = getYearStats(now);
    if (dayPctText && dayFillEl) {
      dayPctText.textContent = `${stats.dayPct.toFixed(1)}% · 已过 ${now.getHours()}h ${now.getMinutes()}m`;
      dayFillEl.style.width = `${Math.min(100, stats.dayPct).toFixed(2)}%`;
    }
    if (yearPctText && yearFillEl) {
      yearPctText.textContent = `${stats.yearPct.toFixed(1)}% · 第 ${stats.weekOfYear} 周 (${stats.dayOfYear}/${stats.totalDays}天)`;
      yearFillEl.style.width = `${Math.min(100, stats.yearPct).toFixed(2)}%`;
    }
    renderWorldCities(now);
  }

  function renderNow() {
    const now = new Date();
    if (ensureClockSpans()) {
      const hRaw = now.getHours();
      const mm = String(now.getMinutes()).padStart(2, '0');
      const ss = String(now.getSeconds()).padStart(2, '0');
      if (is24Hour) {
        hSpan.textContent = String(hRaw).padStart(2, '0');
        periodSpan.textContent = '';
        periodSpan.style.display = 'none';
      } else {
        hSpan.textContent = String(hRaw % 12 || 12);
        periodSpan.textContent = hRaw >= 12 ? 'PM' : 'AM';
        periodSpan.style.display = '';
      }
      mSpan.textContent = mm;
      secSpan.textContent = prefs.showSeconds ? `:${ss}` : '';
      secSpan.style.display = prefs.showSeconds ? '' : 'none';
    }

    const dateEl = DOM.date;
    if (dateEl) {
      const lunar = formatLunar(now);
      const base = `${now.getMonth() + 1}月${now.getDate()}日${WEEKDAYS[now.getDay()]}`;
      dateEl.textContent = lunar ? `${base} ${lunar}` : base;
    }

    if (modalOpen) renderModal(now);
  }

  function clearTimers() {
    clearTimeout(alignTimeout);
    clearInterval(tickTimer);
    alignTimeout = 0;
    tickTimer = 0;
  }

  function scheduleTicks() {
    clearTimers();
    if (document.hidden) return;
    const needSecondTick = prefs.showSeconds || modalOpen;
    const now = new Date();
    if (needSecondTick) {
      const msToNextSec = 1000 - now.getMilliseconds();
      alignTimeout = window.setTimeout(() => {
        renderNow();
        tickTimer = window.setInterval(renderNow, 1000);
      }, msToNextSec);
    } else {
      const msToNextMin = (60 - now.getSeconds()) * 1000 - now.getMilliseconds();
      alignTimeout = window.setTimeout(() => {
        renderNow();
        tickTimer = window.setInterval(renderNow, 60000);
      }, msToNextMin);
    }
  }

  function closeTimeCenter() {
    if (!modalOpen || !modalBackdrop) return;
    modalOpen = false;
    modalBackdrop.classList.remove('is-open');
    const ref = modalBackdrop;
    modalBackdrop = null;
    window.setTimeout(() => ref.remove(), 220);
    scheduleTicks();
  }

  function openTimeCenter() {
    if (modalOpen) { closeTimeCenter(); return; }
    if (document.body.classList.contains('is-layout-editing')) return;
    modalOpen = true;

    const now = new Date();
    modalTimeEl = el('div', { class: 'clock-center-hero-time' });
    modalDateEl = el('div', { class: 'clock-center-hero-date' });
    dayPctText = el('span', { class: 'clock-prog-val' });
    dayFillEl = el('div', { class: 'clock-prog-fill is-day' });
    yearPctText = el('span', { class: 'clock-prog-val' });
    yearFillEl = el('div', { class: 'clock-prog-fill is-year' });

    const heroCard = el('div', { class: 'clock-center-card clock-center-hero' },
      modalTimeEl,
      modalDateEl,
      el('div', { class: 'clock-prog-list' },
        el('div', { class: 'clock-prog-item' },
          el('div', { class: 'clock-prog-head' }, el('span', { text: '今日进度' }), dayPctText),
          el('div', { class: 'clock-prog-track' }, dayFillEl)
        ),
        el('div', { class: 'clock-prog-item' },
          el('div', { class: 'clock-prog-head' }, el('span', { text: '今年进度' }), yearPctText),
          el('div', { class: 'clock-prog-track' }, yearFillEl)
        )
      )
    );

    // World Clock section
    worldListEl = el('div', { class: 'clock-world-list' });
    cityPickerEl = el('div', { class: 'clock-city-picker' },
      ...WORLD_CITY_PRESETS.map((city) =>
        el('button', {
          type: 'button',
          class: `clock-city-chip${prefs.worldCities.includes(city.tz) ? ' is-active' : ''}`,
          dataset: { tz: city.tz },
          text: city.name,
          onClick: () => {
            if (prefs.worldCities.includes(city.tz)) {
              prefs.worldCities = prefs.worldCities.filter((id) => id !== city.tz);
            } else {
              prefs.worldCities = [...prefs.worldCities, city.tz];
            }
            saveClockPrefs(prefs);
            syncCityPicker();
            renderWorldCities(new Date());
          },
        })
      )
    );

    const addCityBtn = el('button', {
      type: 'button',
      class: 'clock-sec-action-btn',
      text: '+ 添加城市',
      onClick: () => {
        const opening = !cityPickerEl.classList.contains('is-open');
        cityPickerEl.classList.toggle('is-open', opening);
        addCityBtn.textContent = opening ? '完成选择' : '+ 添加城市';
      },
    });

    const worldSection = el('div', { class: 'clock-center-card' },
      el('div', { class: 'clock-sec-head' },
        el('span', { class: 'clock-sec-title', text: '世界时钟' }),
        addCityBtn
      ),
      cityPickerEl,
      worldListEl
    );

    // Quick Appearance Controls
    const fmt24Btn = el('button', {
      type: 'button',
      class: `clock-seg-btn${is24Hour ? ' is-active' : ''}`,
      text: '24 小时',
      onClick: () => {
        is24Hour = true;
        void Prefs.set('clockFormat', '24h');
        fmt24Btn.classList.add('is-active');
        fmt12Btn.classList.remove('is-active');
        renderNow();
      },
    });
    const fmt12Btn = el('button', {
      type: 'button',
      class: `clock-seg-btn${!is24Hour ? ' is-active' : ''}`,
      text: '12 小时',
      onClick: () => {
        is24Hour = false;
        void Prefs.set('clockFormat', '12h');
        fmt12Btn.classList.add('is-active');
        fmt24Btn.classList.remove('is-active');
        renderNow();
      },
    });

    const secBtn = el('button', {
      type: 'button',
      class: `clock-pill-toggle${prefs.showSeconds ? ' is-active' : ''}`,
      text: '显示秒数',
      onClick: () => {
        prefs.showSeconds = !prefs.showSeconds;
        saveClockPrefs(prefs);
        secBtn.classList.toggle('is-active', prefs.showSeconds);
        renderNow();
        scheduleTicks();
      },
    });

    const blinkBtn = el('button', {
      type: 'button',
      class: `clock-pill-toggle${prefs.blinkColon ? ' is-active' : ''}`,
      text: '冒号呼吸',
      onClick: () => {
        prefs.blinkColon = !prefs.blinkColon;
        saveClockPrefs(prefs);
        blinkBtn.classList.toggle('is-active', prefs.blinkColon);
        renderNow();
      },
    });

    const styleBtns = CLOCK_STYLES.map((s) =>
      el('button', {
        type: 'button',
        class: `clock-seg-btn${prefs.clockStyle === s.id ? ' is-active' : ''}`,
        text: s.label,
        onClick: () => {
          prefs.clockStyle = s.id;
          saveClockPrefs(prefs);
          styleBtns.forEach((b, idx) => b.classList.toggle('is-active', CLOCK_STYLES[idx].id === s.id));
          renderNow();
        },
      })
    );

    const styleSection = el('div', { class: 'clock-center-card clock-style-card' },
      el('div', { class: 'clock-ctrl-row' },
        el('span', { class: 'clock-ctrl-label', text: '时间格式' }),
        el('div', { class: 'clock-seg-group' }, fmt24Btn, fmt12Btn)
      ),
      el('div', { class: 'clock-ctrl-row' },
        el('span', { class: 'clock-ctrl-label', text: '显示细节' }),
        el('div', { class: 'clock-pill-group' }, secBtn, blinkBtn)
      ),
      el('div', { class: 'clock-ctrl-row' },
        el('span', { class: 'clock-ctrl-label', text: '时钟质感' }),
        el('div', { class: 'clock-seg-group' }, ...styleBtns)
      )
    );

    const footer = el('div', { class: 'clock-center-footer' },
      el('button', {
        type: 'button',
        class: 'clock-zen-launch-btn',
        text: '🎯 进入专注模式',
        onClick: () => {
          closeTimeCenter();
          DOM.zenModeBtn?.click();
        },
      })
    );

    const shell = el('div', { class: 'rb-modal-shell clock-center-shell', role: 'dialog', 'aria-modal': 'true', 'aria-label': '时间中心' },
      el('div', { class: 'clock-center-header' },
        el('div', { class: 'clock-center-title-wrap' },
          el('h2', { class: 'clock-center-title', text: '时间中心' }),
          el('span', { class: 'clock-tz-badge', text: `${getLocalGmtLabel(now)} · 本地` })
        ),
        el('button', {
          type: 'button',
          class: 'rb-modal-close-btn',
          'aria-label': '关闭时间中心',
          text: '×',
          onClick: closeTimeCenter,
        })
      ),
      el('div', { class: 'clock-center-body' }, heroCard, worldSection, styleSection),
      footer
    );
    shell.addEventListener('click', (e) => e.stopPropagation());

    modalBackdrop = el('div', { class: 'rb-modal-backdrop clock-center-backdrop' }, shell);
    modalBackdrop.addEventListener('click', closeTimeCenter);
    document.body.appendChild(modalBackdrop);

    renderModal(now);
    scheduleTicks();
    requestAnimationFrame(() => modalBackdrop?.classList.add('is-open'));
  }

  // Initialize
  let fmt = await Prefs.get('clockFormat');
  if (fmt === '24') {
    fmt = '24h';
    await Prefs.set('clockFormat', '24h');
  }
  is24Hour = fmt === '24h';
  renderNow();
  scheduleTicks();

  DOM.clock?.addEventListener('click', openTimeCenter);
  DOM.clock?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openTimeCenter();
    }
  });

  const onKeyDown = (e) => {
    if (e.key === 'Escape' && modalOpen) closeTimeCenter();
  };
  const onVisChange = () => {
    if (!document.hidden) renderNow();
    scheduleTicks();
  };

  document.addEventListener('keydown', onKeyDown);
  document.addEventListener('visibilitychange', onVisChange);

  Prefs.onChange((changes) => {
    if ('clockFormat' in changes) {
      is24Hour = changes.clockFormat === '24h';
      renderNow();
    }
  });

  return () => {
    clearTimers();
    document.removeEventListener('keydown', onKeyDown);
    document.removeEventListener('visibilitychange', onVisChange);
    closeTimeCenter();
  };
}
