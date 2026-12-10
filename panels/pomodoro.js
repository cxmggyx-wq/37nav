// 37°NAV — 升级版番茄钟（发光双层进度环、专注目标联动、4轮周期、7日趋势、自定义时长、Web Audio 风铃与白噪音）
import { Prefs, Store, getLocalDateString, completePomodoroDaySession } from '../modules/storage.js';
import { toast } from '../modules/toast.js';
import { el } from '../modules/ui-shared.js';
import { AMBIENCE_PRESETS, setAmbience, setAmbienceVolume, getAmbienceState, playChime } from '../modules/ambience.js';

const MODES = [
  { id: 'pomodoro',   label: '专注', defaultMin: 25 },
  { id: 'shortBreak', label: '短休', defaultMin: 5 },
  { id: 'longBreak',  label: '长休', defaultMin: 30 },
];

const AMB_LABELS = {
  none:     '🔇 关闭',
  rain:     '🌧️ 细雨',
  waves:    '🌊 海浪',
  campfire: '🔥 篝火',
  brown:    '🌫️ 棕噪',
};

const RING_R = 72;
const RING_C = 2 * Math.PI * RING_R;

let config = { pomodoro: 25, shortBreak: 5, longBreak: 30, longBreakInterval: 4, autoStartNext: false, soundEnabled: true };
let state = { mode: 'pomodoro', isRunning: false, timeLeft: 1500, endTime: 0, cycleCount: 0, focusTask: '' };
let dailyStats = { date: '', count: 0 };
let history = [];
let tickTimer = 0;

function modeSeconds(modeId) {
  const m = Number(config[modeId]) || MODES.find((x) => x.id === modeId)?.defaultMin || 25;
  return Math.max(60, Math.round(m * 60));
}

function fmtClock(sec) {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function playWindChime() {
  if (config.soundEnabled !== false) playChime();
}

function buildLast7Days(todayStats, histList) {
  const map = new Map();
  (histList || []).forEach((item) => map.set(item.date, item.count));
  if (todayStats?.date) map.set(todayStats.date, Math.max(map.get(todayStats.date) || 0, todayStats.count || 0));
  const out = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const iso = getLocalDateString(d);
    const label = i === 0 ? '今' : `${d.getDate()}`;
    out.push({ iso, label, count: map.get(iso) || 0, isToday: i === 0 });
  }
  return out;
}

export async function mountPomodoro(container, isStale = () => false) {
  clearInterval(tickTimer);
  const [savedCfg, savedState, savedStats, savedHist, savedVol, taskList] = await Promise.all([
    Prefs.get('pomodoroConfig'),
    Store.getTimerState(),
    Store.getDailyStats(),
    Store.getPomodoroHistory(),
    Prefs.get('ambienceVolume'),
    Store.getTasks(),
  ]);
  if (isStale()) return () => {};

  config = { ...config, ...(savedCfg || {}) };
  state = { ...state, ...(savedState || {}) };
  dailyStats = savedStats;
  history = savedHist;

  // 以实际音频引擎播放状态为准，避免刷新后误亮播放态
  const liveAmb = getAmbienceState();
  let activeAmb = liveAmb.type || 'none';
  let ambVol = Number.isFinite(Number(savedVol)) ? Number(savedVol) : (liveAmb.volume ?? 0.5);
  let settingsOpen = false;
  let finishing = false;
  let expiredWhileClosed = false;

  if (state.isRunning && state.endTime > 0) {
    const remain = Math.max(0, Math.ceil((state.endTime - Date.now()) / 1000));
    state.timeLeft = remain;
    if (remain === 0) {
      state.isRunning = false;
      expiredWhileClosed = true;
    }
  }

  container.textContent = '';
  const root = el('div', { class: `pomo-root mode-${state.mode}` });

  // 顶部模式切换 + 设置开关
  const modeBtns = new Map();
  const cfgToggleBtn = el('button', {
    type: 'button',
    class: 'pomo-cfg-btn',
    title: '时长与偏好设置',
    'aria-expanded': 'false',
    text: '⚙',
    onClick: () => {
      settingsOpen = !settingsOpen;
      cfgDrawer.hidden = !settingsOpen;
      cfgToggleBtn.classList.toggle('is-active', settingsOpen);
      cfgToggleBtn.setAttribute('aria-expanded', String(settingsOpen));
    },
  });
  const topRow = el('div', { class: 'pomo-top-row' },
    el('div', { class: 'pomo-modes' },
      MODES.map((m) => {
        const btn = el('button', {
          type: 'button',
          class: `pomo-mode-btn${state.mode === m.id ? ' is-active' : ''}`,
          text: m.label,
          onClick: async () => {
            state = { ...state, mode: m.id, isRunning: false, timeLeft: modeSeconds(m.id), endTime: 0 };
            await Store.setTimerState(state);
            syncFullUI();
          },
        });
        modeBtns.set(m.id, btn);
        return btn;
      })
    ),
    cfgToggleBtn
  );

  // 折叠式时长配置面板
  const mkMinInput = (key, label, min, max) => {
    const inp = el('input', {
      type: 'number', class: 'pomo-cfg-num', min, max, value: Number(config[key]) || 25,
      onChange: async () => {
        const v = Math.min(max, Math.max(min, Math.round(Number(inp.value) || min)));
        inp.value = String(v);
        config[key] = v;
        await Prefs.set('pomodoroConfig', { ...config });
        if (!state.isRunning && state.mode === key) {
          state.timeLeft = v * 60;
          await Store.setTimerState(state);
        }
        syncFullUI();
      },
    });
    return el('label', { class: 'pomo-cfg-field' }, el('span', { text: label }), inp);
  };
  const cfgDrawer = el('div', { class: 'pomo-cfg-drawer', hidden: true },
    el('div', { class: 'pomo-cfg-grid' },
      mkMinInput('pomodoro', '专注(分)', 5, 90),
      mkMinInput('shortBreak', '短休(分)', 1, 30),
      mkMinInput('longBreak', '长休(分)', 5, 60)
    ),
    el('div', { class: 'pomo-cfg-toggles' },
      el('label', { class: 'pomo-cfg-chk' },
        el('input', {
          type: 'checkbox', checked: Boolean(config.autoStartNext),
          onChange: (e) => { config.autoStartNext = e.target.checked; Prefs.set('pomodoroConfig', { ...config }); },
        }),
        el('span', { text: '自动开始下一轮' })
      ),
      el('label', { class: 'pomo-cfg-chk' },
        el('input', {
          type: 'checkbox', checked: config.soundEnabled !== false,
          onChange: (e) => { config.soundEnabled = e.target.checked; Prefs.set('pomodoroConfig', { ...config }); },
        }),
        el('span', { text: '结束风铃声' })
      )
    )
  );

  // 专注目标条（手动输入 + 待办联动下拉）
  const activeTasks = (taskList || []).filter((t) => t && !t.completed);
  let focusSaveTimer = 0;
  const saveFocusTask = () => {
    clearTimeout(focusSaveTimer);
    state.focusTask = focusInput.value.trim();
    void Store.setTimerState(state);
  };
  const focusInput = el('input', {
    type: 'text',
    class: 'pomo-focus-input',
    placeholder: '本次专注目标（可选）…',
    value: state.focusTask || '',
    maxLength: 60,
    onInput: () => {
      clearTimeout(focusSaveTimer);
      focusSaveTimer = window.setTimeout(saveFocusTask, 300);
    },
    onBlur: saveFocusTask,
  });
  const taskSelect = activeTasks.length
    ? el('select', {
        class: 'pomo-task-pick',
        title: '从待办清单关联目标',
        onChange: () => {
          if (!taskSelect.value) return;
          focusInput.value = taskSelect.value;
          saveFocusTask();
          taskSelect.value = '';
        },
      },
        el('option', { value: '', text: '📋 待办' }),
        activeTasks.slice(0, 10).map((t) => el('option', { value: t.text, text: t.text.slice(0, 18) }))
      )
    : null;
  const focusBar = el('div', { class: 'pomo-focus-bar' }, focusInput, taskSelect);

  // 双层发光 SVG 进度环
  const statusPill = el('span', { class: 'pomo-status-pill', text: '准备就绪' });
  const timeEl = el('div', { class: 'pomo-time', text: fmtClock(state.timeLeft) });
  const cycleDotsEl = el('div', { class: 'pomo-cycle-dots', title: '每完成 4 个番茄进入长休' });

  const svgRing = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svgRing.setAttribute('class', 'pomo-ring-svg');
  svgRing.setAttribute('viewBox', '0 0 168 168');
  const bgCircle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  bgCircle.setAttribute('class', 'pomo-ring-bg');
  bgCircle.setAttribute('cx', '84'); bgCircle.setAttribute('cy', '84'); bgCircle.setAttribute('r', String(RING_R));
  const glowCircle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  glowCircle.setAttribute('class', 'pomo-ring-glow');
  glowCircle.setAttribute('cx', '84'); glowCircle.setAttribute('cy', '84'); glowCircle.setAttribute('r', String(RING_R));
  glowCircle.style.strokeDasharray = String(RING_C);
  const fgCircle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  fgCircle.setAttribute('class', 'pomo-ring-fg');
  fgCircle.setAttribute('cx', '84'); fgCircle.setAttribute('cy', '84'); fgCircle.setAttribute('r', String(RING_R));
  fgCircle.style.strokeDasharray = String(RING_C);
  svgRing.append(bgCircle, glowCircle, fgCircle);

  // 控制按钮组
  const startBtn = el('button', {
    type: 'button',
    class: 'pomo-primary-btn',
    onClick: async () => {
      if (state.isRunning) {
        state.isRunning = false;
        state.endTime = 0;
      } else {
        if (state.timeLeft <= 0) state.timeLeft = modeSeconds(state.mode);
        state.isRunning = true;
        state.endTime = Date.now() + state.timeLeft * 1000;
      }
      await Store.setTimerState(state);
      syncFullUI();
    },
  });
  const resetBtn = el('button', {
    type: 'button', class: 'pomo-secondary-btn', text: '重置',
    onClick: async () => {
      state = { ...state, isRunning: false, timeLeft: modeSeconds(state.mode), endTime: 0 };
      await Store.setTimerState(state);
      syncFullUI();
    },
  });
  const skipBtn = el('button', {
    type: 'button', class: 'pomo-secondary-btn', text: '跳过', title: '切换到下一阶段',
    onClick: () => void finishStage(true),
  });

  // 7日专注趋势统计卡
  const statsSummaryEl = el('div', { class: 'pomo-stats-summary' });
  const weekBarsEl = el('div', { class: 'pomo-week-bars' });
  const statsCard = el('div', { class: 'pomo-stats-card' },
    el('div', { class: 'pomo-stats-head' },
      el('span', { class: 'pomo-stats-title', text: '专注统计（近 7 日）' }),
      statsSummaryEl
    ),
    weekBarsEl
  );

  // 环境白噪音卡片
  const ambChips = new Map();
  const ambBox = el('div', { class: `pomo-ambience-box${activeAmb !== 'none' ? ' is-playing' : ''}` },
    el('div', { class: 'pomo-ambience-header' },
      el('span', { class: 'pomo-ambience-title', text: '环境白噪音' }),
      el('div', { class: 'pomo-ambience-vol' },
        el('input', {
          type: 'range', class: 'pomo-ambience-slider', min: 0, max: 1, step: 0.05, value: ambVol,
          'aria-label': '白噪音音量',
          onInput: (e) => {
            ambVol = parseFloat(e.target.value);
            setAmbienceVolume(ambVol);
            void Prefs.set('ambienceVolume', ambVol);
          },
        })
      )
    ),
    el('div', { class: 'pomo-ambience-chips' },
      AMBIENCE_PRESETS.map((opt) => {
        const chip = el('button', {
          type: 'button',
          class: `pomo-ambience-chip${activeAmb === opt.id ? ' is-active' : ''}`,
          text: AMB_LABELS[opt.id] || opt.label,
          onClick: async () => {
            activeAmb = opt.id;
            setAmbienceVolume(ambVol);
            setAmbience(opt.id);
            await Prefs.set('ambienceType', opt.id);
            ambBox.classList.toggle('is-playing', activeAmb !== 'none');
            ambChips.forEach((b, id) => b.classList.toggle('is-active', id === activeAmb));
          },
        });
        ambChips.set(opt.id, chip);
        return chip;
      })
    )
  );

  root.append(
    topRow,
    cfgDrawer,
    focusBar,
    el('div', { class: 'pomo-dial' }, svgRing, el('div', { class: 'pomo-dial-center' }, statusPill, timeEl, cycleDotsEl)),
    el('div', { class: 'pomo-actions' }, startBtn, resetBtn, skipBtn),
    statsCard,
    ambBox
  );
  container.appendChild(root);

  function renderStats() {
    const mins = (dailyStats.count || 0) * (Number(config.pomodoro) || 25);
    statsSummaryEl.textContent = `今日 ${dailyStats.count || 0} 次 · ${mins} 分钟`;
    const days = buildLast7Days(dailyStats, history);
    const maxVal = Math.max(4, ...days.map((d) => d.count));
    weekBarsEl.textContent = '';
    days.forEach((d) => {
      const pct = d.count ? Math.max(16, Math.round((d.count / maxVal) * 100)) : 8;
      weekBarsEl.appendChild(el('div', { class: `pomo-week-col${d.isToday ? ' is-today' : ''}`, title: `${d.iso}：${d.count} 次` },
        el('div', { class: 'pomo-week-track' },
          el('div', { class: `pomo-week-bar${d.count > 0 ? ' has-val' : ''}`, style: { height: `${pct}%` } })
        ),
        el('span', { class: 'pomo-week-lbl', text: d.label })
      ));
    });
  }

  function syncClockFace() {
    const total = modeSeconds(state.mode);
    const ratio = Math.min(1, Math.max(0, state.timeLeft / total));
    const dashOffset = String(RING_C * (1 - ratio));
    fgCircle.style.strokeDashoffset = dashOffset;
    glowCircle.style.strokeDashoffset = dashOffset;
    timeEl.textContent = fmtClock(state.timeLeft);
  }

  function syncFullUI() {
    root.className = `pomo-root mode-${state.mode}${state.isRunning ? ' is-running' : ''}`;
    const total = modeSeconds(state.mode);
    syncClockFace();
    statusPill.textContent = state.isRunning
      ? (state.mode === 'pomodoro' ? '专注中' : '休息中')
      : (state.timeLeft < total ? '已暂停' : '准备就绪');
    startBtn.textContent = state.isRunning ? '暂停' : (state.timeLeft < total ? '继续' : '开始专注');
    modeBtns.forEach((btn, id) => btn.classList.toggle('is-active', id === state.mode));

    const interval = Math.max(2, Number(config.longBreakInterval) || 4);
    const doneInCycle = Number(state.cycleCount) || 0;
    cycleDotsEl.textContent = '';
    for (let i = 0; i < interval; i++) {
      cycleDotsEl.appendChild(el('span', { class: `pomo-cycle-dot${i < doneInCycle ? ' is-lit' : ''}` }));
    }
    renderStats();
  }

  async function finishStage(skipped = false) {
    if (finishing) return;
    finishing = true;
    try {
      state.isRunning = false;
      state.endTime = 0;
      const interval = Math.max(2, Number(config.longBreakInterval) || 4);
      if (state.mode === 'pomodoro') {
        if (!skipped) {
          playWindChime();
          const next = completePomodoroDaySession(dailyStats, history);
          dailyStats = next.dailyStats;
          history = next.pomodoroHistory;
          state.cycleCount = ((Number(state.cycleCount) || 0) + 1) % interval;
          toast.success('太棒了！完成 1 轮番茄专注');
        }
        const nextMode = (!skipped && state.cycleCount === 0) ? 'longBreak' : 'shortBreak';
        state.mode = nextMode;
        state.timeLeft = modeSeconds(nextMode);
      } else {
        if (!skipped) {
          playWindChime();
          toast.info('休息结束，准备进入下一轮专注');
        }
        state.mode = 'pomodoro';
        state.timeLeft = modeSeconds('pomodoro');
      }
      if (config.autoStartNext && !skipped) {
        state.isRunning = true;
        state.endTime = Date.now() + state.timeLeft * 1000;
      }
      await Store.setMany({ dailyStats, pomodoroHistory: history, timerState: state });
      syncFullUI();
    } finally {
      finishing = false;
    }
  }

  syncFullUI();
  if (expiredWhileClosed) {
    void finishStage(false);
  }

  tickTimer = window.setInterval(() => {
    if (!container.isConnected) { clearInterval(tickTimer); return; }
    if (!state.isRunning || !state.endTime || finishing) return;
    const remain = Math.max(0, Math.ceil((state.endTime - Date.now()) / 1000));
    if (remain === state.timeLeft) return;
    state.timeLeft = remain;
    if (remain <= 0) void finishStage(false);
    else syncClockFace();
  }, 500);

  return () => {
    clearInterval(tickTimer);
    clearTimeout(focusSaveTimer);
  };
}
