// 37°NAV — 沉浸专注模式（翻页时钟 / 专注倒计时 / 多氛围背景 / 白噪音与目标联动）
import { Prefs, Store, completePomodoroDaySession } from './storage.js';
import { DOM } from './dom.js';
import { el } from './ui-shared.js';
import { AMBIENCE_PRESETS, setAmbience, setAmbienceVolume, getAmbienceState, playChime } from './ambience.js';

const ZEN_PREFS_KEY = '37nav_zen_prefs_v1';
const TIMER_PRESETS = [15, 25, 45, 60];

const BG_MODES = [
  { id: 'glass',  label: '通透' },
  { id: 'aurora', label: '极光' },
  { id: 'oled',   label: '纯黑' },
];

const AMBIENCE_META = {
  none:     { icon: '🔇', label: '关闭' },
  rain:     { icon: '🌧️', label: '细雨' },
  waves:    { icon: '🌊', label: '海浪' },
  campfire: { icon: '🔥', label: '篝火' },
  brown:    { icon: '🌫️', label: '棕噪' },
};

function loadZenPrefs() {
  try {
    const raw = localStorage.getItem(ZEN_PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        bgMode: ['glass', 'aurora', 'oled'].includes(parsed.bgMode) ? parsed.bgMode : 'glass',
        viewMode: parsed.viewMode === 'timer' ? 'timer' : 'clock',
        showSeconds: Boolean(parsed.showSeconds),
        timerMinutes: TIMER_PRESETS.includes(Number(parsed.timerMinutes)) ? Number(parsed.timerMinutes) : 25,
        focusGoal: typeof parsed.focusGoal === 'string' ? parsed.focusGoal : '',
      };
    }
  } catch { /* ignore */ }
  return { bgMode: 'glass', viewMode: 'clock', showSeconds: false, timerMinutes: 25, focusGoal: '' };
}

function saveZenPrefs(prefs) {
  try { localStorage.setItem(ZEN_PREFS_KEY, JSON.stringify(prefs)); } catch { /* ignore */ }
}

const playZenChime = () => playChime([523.25, 659.25, 783.99, 1046.5]);

function createFlipCard(isSmall = false) {
  const digit = el('span', { class: 'zen-flip-digit', text: '0' });
  const card = el('div', { class: `zen-flip-card${isSmall ? ' is-small' : ''}` },
    el('div', { class: 'zen-flip-shine', 'aria-hidden': 'true' }),
    digit
  );
  let lastVal = '0';
  let flipTimer = 0;

  return {
    card,
    setValue(nextVal, animate = true) {
      const str = String(nextVal ?? '0');
      if (str === lastVal) return;
      lastVal = str;
      digit.textContent = str;
      if (animate) {
        card.classList.remove('is-flipping');
        void card.offsetWidth;
        card.classList.add('is-flipping');
        clearTimeout(flipTimer);
        flipTimer = window.setTimeout(() => card.classList.remove('is-flipping'), 320);
      }
    },
  };
}

export function initZenMode() {
  const prefs = loadZenPrefs();

  let active = false;
  let use24 = true;
  let tickTimer = 0;
  let idleTimer = 0;
  let linkedTaskId = null;

  // Countdown state
  let timerRunning = false;
  let timerRemaining = prefs.timerMinutes * 60;
  let timerEndAt = 0;
  let timerFinished = false;

  // DOM refs
  let stageEl = null;
  let hudEl = null;
  let goalInput = null;
  let taskPickerWrap = null;
  let taskMenuEl = null;
  let taskDoneBtn = null;
  let ambiencePopEl = null;
  let ambienceBtn = null;
  let ambienceVolInput = null;
  let fsBtn = null;
  let secToggleBtn = null;
  let secWrapEl = null;
  let dateEl = null;
  let timerControlsEl = null;
  let timerStartBtn = null;
  let timerProgressFill = null;
  let timerBannerEl = null;
  let flipCards = [];
  let secCards = [];
  let modeBtns = {};
  let bgBtns = {};
  let presetBtns = [];

  function closePopovers() {
    taskMenuEl?.classList.remove('is-open');
    ambiencePopEl?.classList.remove('is-open');
  }

  function wakeHud() {
    if (!stageEl || !active) return;
    stageEl.classList.remove('is-hud-idle');
    clearTimeout(idleTimer);
    idleTimer = window.setTimeout(() => {
      const popOpen = taskMenuEl?.classList.contains('is-open') || ambiencePopEl?.classList.contains('is-open');
      const inputFocused = document.activeElement === goalInput;
      if (active && !popOpen && !inputFocused) {
        stageEl?.classList.add('is-hud-idle');
      }
    }, 3800);
  }

  function applyBgMode() {
    if (!stageEl) return;
    stageEl.dataset.bgMode = prefs.bgMode;
    document.body.dataset.zenBg = prefs.bgMode;
    Object.entries(bgBtns).forEach(([id, btn]) => {
      btn.classList.toggle('is-active', id === prefs.bgMode);
    });
  }

  function applyViewMode() {
    if (!stageEl) return;
    stageEl.dataset.viewMode = prefs.viewMode;
    Object.entries(modeBtns).forEach(([id, btn]) => {
      btn.classList.toggle('is-active', id === prefs.viewMode);
    });
    if (secToggleBtn) {
      secToggleBtn.style.display = prefs.viewMode === 'clock' ? '' : 'none';
      secToggleBtn.classList.toggle('is-active', prefs.showSeconds);
    }
    if (secWrapEl) {
      secWrapEl.classList.toggle('is-visible', prefs.viewMode === 'clock' && prefs.showSeconds);
    }
    if (timerControlsEl) {
      timerControlsEl.classList.toggle('is-visible', prefs.viewMode === 'timer');
    }
    if (dateEl) {
      dateEl.style.display = prefs.viewMode === 'clock' ? '' : 'none';
    }
    renderDisplay(false);
  }

  function updateTimerUi() {
    if (!timerStartBtn || !timerProgressFill) return;
    const totalSec = prefs.timerMinutes * 60;
    const pct = totalSec > 0 ? Math.max(0, Math.min(100, ((totalSec - timerRemaining) / totalSec) * 100)) : 0;
    timerProgressFill.style.width = `${pct.toFixed(1)}%`;

    if (timerRunning) {
      timerStartBtn.textContent = '暂停专注';
      timerStartBtn.classList.add('is-running');
    } else if (timerFinished) {
      timerStartBtn.textContent = '再来一轮';
      timerStartBtn.classList.remove('is-running');
    } else if (timerRemaining < totalSec) {
      timerStartBtn.textContent = '继续专注';
      timerStartBtn.classList.remove('is-running');
    } else {
      timerStartBtn.textContent = '开始专注';
      timerStartBtn.classList.remove('is-running');
    }

    if (timerBannerEl) {
      timerBannerEl.classList.toggle('is-visible', timerFinished);
    }
    presetBtns.forEach((btn) => {
      btn.classList.toggle('is-active', Number(btn.dataset.min) === prefs.timerMinutes);
    });
  }

  function renderDisplay(animate = true) {
    if (!stageEl) return;
    if (prefs.viewMode === 'clock') {
      const now = new Date();
      const h = use24 ? now.getHours() : (now.getHours() % 12 || 12);
      const hh = String(h).padStart(2, '0');
      const mm = String(now.getMinutes()).padStart(2, '0');
      const ss = String(now.getSeconds()).padStart(2, '0');
      flipCards[0]?.setValue(hh[0], animate);
      flipCards[1]?.setValue(hh[1], animate);
      flipCards[2]?.setValue(mm[0], animate);
      flipCards[3]?.setValue(mm[1], animate);
      if (prefs.showSeconds) {
        secCards[0]?.setValue(ss[0], animate);
        secCards[1]?.setValue(ss[1], animate);
      }
      if (dateEl) {
        dateEl.textContent = now.toLocaleDateString('zh-CN', {
          year: 'numeric',
          month: 'long',
          day: 'numeric',
          weekday: 'long',
        });
      }
    } else {
      const safe = Math.max(0, Math.ceil(timerRemaining));
      const mins = Math.floor(safe / 60);
      const secs = safe % 60;
      const mm = String(Math.min(99, mins)).padStart(2, '0');
      const ss = String(secs).padStart(2, '0');
      flipCards[0]?.setValue(mm[0], animate);
      flipCards[1]?.setValue(mm[1], animate);
      flipCards[2]?.setValue(ss[0], animate);
      flipCards[3]?.setValue(ss[1], animate);
      updateTimerUi();
    }
  }

  async function onTimerComplete() {
    timerRunning = false;
    timerRemaining = 0;
    timerFinished = true;
    playZenChime();
    renderDisplay(true);
    try {
      const daily = await Store.getDailyStats();
      const history = await Store.getPomodoroHistory();
      const next = completePomodoroDaySession(daily, history);
      await Store.setDailyStats(next.dailyStats);
      await Store.set('pomodoroHistory', next.pomodoroHistory);
    } catch { /* ignore */ }
  }

  function startLoop() {
    clearInterval(tickTimer);
    tickTimer = window.setInterval(() => {
      if (!active) return;
      if (prefs.viewMode === 'timer' && timerRunning) {
        const left = Math.max(0, Math.ceil((timerEndAt - Date.now()) / 1000));
        if (left !== timerRemaining) {
          timerRemaining = left;
          if (left <= 0) {
            void onTimerComplete();
            return;
          }
          renderDisplay(true);
        }
      } else if (prefs.viewMode === 'clock') {
        renderDisplay(true);
      }
    }, 250);
  }

  function toggleTimerRun() {
    if (timerFinished || timerRemaining <= 0) {
      timerRemaining = prefs.timerMinutes * 60;
      timerFinished = false;
    }
    if (timerRunning) {
      timerRunning = false;
      timerRemaining = Math.max(0, Math.ceil((timerEndAt - Date.now()) / 1000));
    } else {
      timerRunning = true;
      timerEndAt = Date.now() + timerRemaining * 1000;
    }
    renderDisplay(false);
    wakeHud();
  }

  function resetTimer(minutes = prefs.timerMinutes) {
    prefs.timerMinutes = minutes;
    saveZenPrefs(prefs);
    timerRunning = false;
    timerFinished = false;
    timerRemaining = minutes * 60;
    renderDisplay(false);
    wakeHud();
  }

  async function openTaskPicker() {
    if (!taskMenuEl) return;
    const willOpen = !taskMenuEl.classList.contains('is-open');
    closePopovers();
    if (!willOpen) return;

    taskMenuEl.innerHTML = '';
    let tasks = [];
    try {
      const raw = await Store.getTasks();
      tasks = Array.isArray(raw) ? raw.filter((t) => t && !t.completed) : [];
    } catch { /* ignore */ }

    if (!tasks.length) {
      taskMenuEl.appendChild(el('div', { class: 'zen-pop-empty', text: '暂无进行中的待办任务' }));
    } else {
      tasks.slice(0, 8).forEach((task) => {
        const item = el('button', {
          type: 'button',
          class: `zen-task-option${linkedTaskId === task.id ? ' is-selected' : ''}`,
          onClick: () => {
            linkedTaskId = task.id;
            prefs.focusGoal = task.text;
            saveZenPrefs(prefs);
            if (goalInput) goalInput.value = task.text;
            if (taskDoneBtn) taskDoneBtn.classList.add('is-visible');
            closePopovers();
          },
        },
          el('span', { class: `zen-task-dot is-${task.priority || 'normal'}` }),
          el('span', { class: 'zen-task-label', text: task.text })
        );
        taskMenuEl.appendChild(item);
      });
    }
    taskMenuEl.classList.add('is-open');
    wakeHud();
  }

  async function completeLinkedTask() {
    if (!linkedTaskId) return;
    try {
      const list = await Store.getTasks();
      if (Array.isArray(list)) {
        const updated = list.map((t) => (t.id === linkedTaskId ? { ...t, completed: true } : t));
        await Store.setTasks(updated);
      }
    } catch { /* ignore */ }
    linkedTaskId = null;
    prefs.focusGoal = '';
    saveZenPrefs(prefs);
    if (goalInput) goalInput.value = '';
    if (taskDoneBtn) taskDoneBtn.classList.remove('is-visible');
    playZenChime();
  }

  function syncAmbienceUi() {
    const state = getAmbienceState();
    const meta = AMBIENCE_META[state.type] || AMBIENCE_META.none;
    if (ambienceBtn) {
      ambienceBtn.classList.toggle('is-active', state.type !== 'none');
      ambienceBtn.textContent = '';
      const ico = document.createElement('span');
      ico.className = 'zen-hud-ico';
      ico.textContent = meta.icon;
      const lbl = document.createElement('span');
      lbl.textContent = state.type === 'none' ? '白噪音' : meta.label;
      ambienceBtn.append(ico, lbl);
    }
    if (ambiencePopEl) {
      ambiencePopEl.querySelectorAll('.zen-amb-chip').forEach((chip) => {
        chip.classList.toggle('is-active', chip.dataset.ambId === state.type);
      });
    }
    if (ambienceVolInput) {
      ambienceVolInput.value = String(Math.round((state.volume ?? 0.5) * 100));
    }
  }

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }

  function syncFullscreenBtn() {
    if (!fsBtn) return;
    const isFs = Boolean(document.fullscreenElement);
    fsBtn.classList.toggle('is-active', isFs);
    fsBtn.title = isFs ? '退出全屏 (F)' : '全屏沉浸 (F)';
  }

  function ensureDom() {
    if (stageEl) return;

    // Aurora ambient background orbs
    const auroraLayer = el('div', { class: 'zen-aurora-layer', 'aria-hidden': 'true' },
      el('div', { class: 'zen-aurora-orb orb-1' }),
      el('div', { class: 'zen-aurora-orb orb-2' }),
      el('div', { class: 'zen-aurora-orb orb-3' })
    );

    // Top Focus Goal Capsule
    goalInput = el('input', {
      type: 'text',
      class: 'zen-goal-input',
      placeholder: '点击设定本次专注目标…',
      maxlength: '48',
      value: prefs.focusGoal,
      'aria-label': '本次专注目标',
    });
    goalInput.addEventListener('input', () => {
      prefs.focusGoal = goalInput.value.trim();
      linkedTaskId = null;
      taskDoneBtn?.classList.remove('is-visible');
      saveZenPrefs(prefs);
    });
    goalInput.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Enter') goalInput.blur();
      e.stopPropagation();
    });

    taskDoneBtn = el('button', {
      type: 'button',
      class: 'zen-goal-action zen-goal-done-btn',
      title: '标记关联待办已完成',
      'aria-label': '标记关联待办已完成',
      text: '✓',
      onClick: () => void completeLinkedTask(),
    });

    const taskPickBtn = el('button', {
      type: 'button',
      class: 'zen-goal-action',
      title: '从待办清单选择专注目标',
      'aria-label': '从待办清单选择专注目标',
      html: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>',
      onClick: (e) => {
        e.stopPropagation();
        void openTaskPicker();
      },
    });

    taskMenuEl = el('div', { class: 'zen-popover zen-task-menu' });
    taskMenuEl.addEventListener('click', (e) => e.stopPropagation());

    taskPickerWrap = el('div', { class: 'zen-goal-wrap' },
      el('div', { class: 'zen-goal-pill' },
        el('span', { class: 'zen-goal-dot', 'aria-hidden': 'true' }),
        goalInput,
        taskDoneBtn,
        taskPickBtn
      ),
      taskMenuEl
    );

    // Center Flip Cards
    flipCards = [createFlipCard(false), createFlipCard(false), createFlipCard(false), createFlipCard(false)];
    secCards = [createFlipCard(true), createFlipCard(true)];

    const colon = el('div', { class: 'zen-flip-colon', 'aria-hidden': 'true' },
      el('span', { class: 'zen-colon-dot' }),
      el('span', { class: 'zen-colon-dot' })
    );

    secWrapEl = el('div', { class: 'zen-flip-seconds' },
      secCards[0].card,
      secCards[1].card
    );

    const flipRow = el('div', { class: 'zen-flip-group' },
      flipCards[0].card,
      flipCards[1].card,
      colon,
      flipCards[2].card,
      flipCards[3].card,
      secWrapEl
    );

    dateEl = el('div', { class: 'zen-flip-date' });

    // Timer Controls (visible in countdown mode)
    timerProgressFill = el('div', { class: 'zen-timer-progress-fill' });
    const progressBar = el('div', { class: 'zen-timer-progress' }, timerProgressFill);

    timerStartBtn = el('button', {
      type: 'button',
      class: 'zen-timer-primary-btn',
      text: '开始专注',
      onClick: toggleTimerRun,
    });

    const timerResetBtn = el('button', {
      type: 'button',
      class: 'zen-timer-ghost-btn',
      text: '重置',
      onClick: () => resetTimer(prefs.timerMinutes),
    });

    presetBtns = TIMER_PRESETS.map((min) =>
      el('button', {
        type: 'button',
        class: 'zen-preset-pill',
        dataset: { min: String(min) },
        text: `${min}m`,
        onClick: () => resetTimer(min),
      })
    );

    timerBannerEl = el('div', { class: 'zen-timer-banner', text: '✨ 本轮专注已完成，已计入今日番茄统计' });

    timerControlsEl = el('div', { class: 'zen-timer-controls' },
      progressBar,
      el('div', { class: 'zen-timer-actions' }, timerStartBtn, timerResetBtn),
      el('div', { class: 'zen-timer-presets' }, ...presetBtns),
      timerBannerEl
    );

    const centerEl = el('div', { class: 'zen-center' },
      flipRow,
      dateEl,
      timerControlsEl
    );

    // Bottom Auto-Hide Glass HUD
    modeBtns.clock = el('button', {
      type: 'button',
      class: 'zen-seg-btn',
      text: '时钟',
      onClick: () => {
        prefs.viewMode = 'clock';
        saveZenPrefs(prefs);
        applyViewMode();
        wakeHud();
      },
    });
    modeBtns.timer = el('button', {
      type: 'button',
      class: 'zen-seg-btn',
      text: '倒计时',
      onClick: () => {
        prefs.viewMode = 'timer';
        saveZenPrefs(prefs);
        applyViewMode();
        wakeHud();
      },
    });

    const modeSeg = el('div', { class: 'zen-seg-group' }, modeBtns.clock, modeBtns.timer);

    const bgSeg = el('div', { class: 'zen-seg-group' },
      ...BG_MODES.map((m) => {
        const btn = el('button', {
          type: 'button',
          class: 'zen-seg-btn',
          text: m.label,
          onClick: () => {
            prefs.bgMode = m.id;
            saveZenPrefs(prefs);
            applyBgMode();
            wakeHud();
          },
        });
        bgBtns[m.id] = btn;
        return btn;
      })
    );

    secToggleBtn = el('button', {
      type: 'button',
      class: 'zen-hud-btn',
      text: '显示秒',
      title: '切换秒数显示 (S)',
      onClick: () => {
        prefs.showSeconds = !prefs.showSeconds;
        saveZenPrefs(prefs);
        applyViewMode();
        wakeHud();
      },
    });

    // Ambience Popover
    ambienceVolInput = el('input', {
      type: 'range',
      class: 'zen-amb-slider',
      min: '0',
      max: '100',
      value: '50',
      'aria-label': '白噪音音量',
    });
    ambienceVolInput.addEventListener('input', () => {
      const vol = Number(ambienceVolInput.value) / 100;
      setAmbienceVolume(vol);
      void Prefs.set('ambienceVolume', vol);
    });

    ambiencePopEl = el('div', { class: 'zen-popover zen-amb-popover' },
      el('div', { class: 'zen-amb-grid' },
        ...AMBIENCE_PRESETS.map((p) => {
          const meta = AMBIENCE_META[p.id] || { icon: '🎵', label: p.label };
          return el('button', {
            type: 'button',
            class: 'zen-amb-chip',
            dataset: { ambId: p.id },
            onClick: () => {
              setAmbience(p.id);
              void Prefs.set('ambienceType', p.id);
              syncAmbienceUi();
              wakeHud();
            },
          },
            el('span', { text: meta.icon }),
            el('span', { text: meta.label })
          );
        })
      ),
      el('div', { class: 'zen-amb-vol-row' },
        el('span', { class: 'zen-amb-vol-label', text: '音量' }),
        ambienceVolInput
      )
    );
    ambiencePopEl.addEventListener('click', (e) => e.stopPropagation());

    ambienceBtn = el('button', {
      type: 'button',
      class: 'zen-hud-btn',
      title: '白噪音环境音',
      onClick: (e) => {
        e.stopPropagation();
        const willOpen = !ambiencePopEl.classList.contains('is-open');
        closePopovers();
        if (willOpen) {
          syncAmbienceUi();
          ambiencePopEl.classList.add('is-open');
        }
        wakeHud();
      },
    });

    const ambienceWrap = el('div', { class: 'zen-hud-pop-anchor' }, ambienceBtn, ambiencePopEl);

    fsBtn = el('button', {
      type: 'button',
      class: 'zen-hud-icon-btn',
      title: '全屏沉浸 (F)',
      'aria-label': '全屏沉浸',
      html: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/></svg>',
      onClick: () => { toggleFullscreen(); wakeHud(); },
    });

    const exitBtn = el('button', {
      type: 'button',
      class: 'zen-hud-exit-btn',
      title: '退出专注模式 (Esc)',
      'aria-label': '退出专注模式',
      html: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg><span>退出</span>',
      onClick: () => void setZen(false),
    });

    const hudBar = el('div', { class: 'zen-hud-bar' },
      modeSeg,
      el('span', { class: 'zen-hud-sep', 'aria-hidden': 'true' }),
      bgSeg,
      el('span', { class: 'zen-hud-sep', 'aria-hidden': 'true' }),
      secToggleBtn,
      ambienceWrap,
      fsBtn,
      exitBtn
    );

    const kbdHint = el('div', { class: 'zen-kbd-hint', text: 'Esc 退出  ·  Space 启停计时  ·  F 全屏' });

    hudEl = el('div', { class: 'zen-hud' }, hudBar, kbdHint);

    stageEl = el('div', { id: 'zen-stage', class: 'zen-stage', role: 'dialog', 'aria-modal': 'true', 'aria-label': '专注模式' },
      auroraLayer,
      taskPickerWrap,
      centerEl,
      hudEl
    );

    stageEl.addEventListener('mousemove', wakeHud, { passive: true });
    stageEl.addEventListener('click', () => {
      closePopovers();
      wakeHud();
    });

    document.body.appendChild(stageEl);
    document.addEventListener('fullscreenchange', syncFullscreenBtn);
  }

  async function setZen(next) {
    if (next === active) return;
    active = next;
    const body = document.body;

    if (active) {
      use24 = (await Prefs.get('clockFormat')) === '24h';
      ensureDom();
      applyBgMode();
      applyViewMode();
      syncAmbienceUi();
      syncFullscreenBtn();
      renderDisplay(false);
      startLoop();

      body.classList.add('zen-mode-entering');
      requestAnimationFrame(() => {
        body.classList.remove('zen-mode-entering');
        body.classList.add('zen-mode-active');
        wakeHud();
      });
    } else {
      clearInterval(tickTimer);
      clearTimeout(idleTimer);
      closePopovers();
      if (document.fullscreenElement) {
        document.exitFullscreen?.().catch(() => {});
      }
      body.classList.remove('zen-mode-active', 'zen-mode-entering');
      delete body.dataset.zenBg;
    }
  }

  DOM.zenModeBtn?.addEventListener('click', () => void setZen(!active));

  document.addEventListener('keydown', (e) => {
    if (!active) return;
    if (e.key === 'Escape') {
      if (taskMenuEl?.classList.contains('is-open') || ambiencePopEl?.classList.contains('is-open')) {
        closePopovers();
        return;
      }
      void setZen(false);
      return;
    }
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    if (e.code === 'Space' && prefs.viewMode === 'timer') {
      e.preventDefault();
      toggleTimerRun();
    } else if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      toggleFullscreen();
    } else if ((e.key === 's' || e.key === 'S') && !e.ctrlKey && !e.metaKey && prefs.viewMode === 'clock') {
      e.preventDefault();
      prefs.showSeconds = !prefs.showSeconds;
      saveZenPrefs(prefs);
      applyViewMode();
      wakeHud();
    }
  });
}