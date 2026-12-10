// 37°NAV — 统一五标签偏好设置抽屉（外观 / 桌面 / Dock / 组件 / 关于）
import { Prefs } from '../modules/storage.js';
import { t, getLang, setLanguage } from '../modules/i18n.js';
import { openWhatsNew } from '../modules/whats-new.js';
import {
  setTheme,
  setWallpaper,
  clearWallpaper,
  setGrain,
  getAvailableThemes,
  setWallpaperAppearance,
  getCurrentTheme,
  LOCAL_VIDEO_SENTINEL,
  isDailyWallpaperEnabled,
  setDailyWallpaperEnabled,
  applyDailyWallpaper,
} from '../modules/background.js';
import { SHADERS, setShaderBackground } from '../modules/shaders.js';
import { saveVideoBlob, deleteVideoBlob } from '../modules/video-store.js';
import { toast } from '../modules/toast.js';
import { bus } from '../modules/event-bus.js';
import { DOM } from '../modules/dom.js';
import { resetLayoutOffsets, setLayoutEditMode, setTextDepth } from '../modules/preferences.js';
import { el } from '../modules/ui-shared.js';
import {
  loadSyncConfig, saveSyncConfig, generateStrongSyncKey,
  collectFullSnapshot, applyFullSnapshot,
  getAuthSession, sendEmailOtp, verifyEmailOtp, logoutEmailSession,
  pushToGist, fetchFromGist, restoreFromGistSnapshot,
  pushToCloudflareKv, fetchFromCloudflareKv, restoreFromCloudflareSnapshot,
  pushToCloudflareR2, fetchFromCloudflareR2, restoreFromCloudflareR2,
} from '../modules/cloud-sync.js';
import { pickAndImportBookmarksFile } from '../modules/bookmark-import.js';

const THEME_SWATCHES = {
  carbon: '#0a0a0a', midnight: '#0f0f23', 'deep-blue': '#021b37', aurora: '#003840',
  'rose-noir': '#2d0320', espresso: '#1c0f0a', forest: '#0d1f0f', synthwave: '#1a0533',
};

const FONT_LIST = [
  { id: 'system',     label: '系统默认',       family: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" },
  { id: 'poppins',    label: 'Poppins',        family: "'Poppins', sans-serif" },
  { id: 'gloria',     label: 'Gloria 手写体',   family: "'Gloria Hallelujah', cursive" },
  { id: 'silkscreen', label: 'Silkscreen 像素', family: "'Silkscreen', monospace" },
];

const WALLPAPER_PRESETS = [
  ['alpine',          'Alpine',       'photo-1506905925346-21bda4d32df4'],
  ['starry',          'Starry Night', 'photo-1507400492013-162706c8c05e'],
  ['dark-ocean',      'Dark Ocean',   'photo-1505118380757-91f5f5632de0'],
  ['abstract-blue',   'Silk Blue',    'photo-1557682250-33bd709cbe85'],
  ['northern-lights', 'Aurora',       'photo-1531366936337-7c912a4589a7'],
  ['misty-forest',    'Misty Forest', 'photo-1448375240586-882707db888b'],
  ['sunset',          'Sunset',       'photo-1495616811223-4d98c6e9c869'],
  ['city-night',      'City Night',   'photo-1519501025264-65ba15a82390'],
].map(([id, label, pid]) => ({
  id, label,
  url: `https://images.unsplash.com/${pid}?w=1920&q=80`,
  thumb: `https://images.unsplash.com/${pid}?w=400&q=60`,
}));

let overlayEl = null;
let prefs = {};
let onCloseFn = null;
let escListener = null;
let themeListener = null;
let widgetsExpanded = false;
let confirmEl = null;

const sectionTitle = (text) => el('div', { class: 'settings-section-label', text });
const rowCopy = (title, desc) => el('div', { class: 'settings-row-copy' },
  el('div', { class: 'settings-row-title', text: title }),
  desc ? el('div', { class: 'settings-row-description', text: desc }) : null
);
const toggleBtn = (on, onClick, label) => el('button', {
  type: 'button',
  class: `settings-toggle${on ? ' is-on' : ''}`,
  'aria-pressed': String(on),
  'aria-label': label,
  onClick: (e) => { e.preventDefault(); onClick(); },
}, el('div', { class: 'settings-toggle-thumb' }));

const toggleRow = (title, desc, on, onClick) => el('div', { class: 'settings-row' }, rowCopy(title, desc), toggleBtn(on, onClick, title));
const compactRow = (title, on, onClick) => el('div', { class: 'settings-widget-compact-row' },
  el('div', { class: 'settings-widget-compact-title', text: title }),
  toggleBtn(on, onClick, title)
);
const actionRow = (title, desc, btnText, onClick) => el('div', { class: 'settings-row settings-row-action' },
  rowCopy(title, desc),
  el('button', { type: 'button', class: 'settings-inline-action', text: btnText, onClick: (e) => { e.preventDefault(); onClick(); } })
);
const selectRow = (title, desc, value, opts, onChange) => {
  const sel = el('select', { class: 'settings-select', onChange: () => onChange(sel.value) },
    opts.map(([v, lbl]) => el('option', { value: v, text: lbl, selected: v === value }))
  );
  return el('div', { class: 'settings-row' }, rowCopy(title, desc), sel);
};
function sliderRow(label, value, min, max, step, unit, onInput) {
  const valEl = el('span', { text: `${value}${unit}`, style: 'font-size:0.78rem;color:var(--text-muted);' });
  const range = el('input', {
    type: 'range', min, max, step, value,
    style: 'width:100%;accent-color:rgba(255,255,255,0.85);cursor:pointer;',
    onInput: () => { valEl.textContent = `${range.value}${unit}`; onInput(parseFloat(range.value)); },
  });
  return el('div', { style: 'margin-bottom:10px;' },
    el('div', { style: 'display:flex;justify-content:space-between;margin-bottom:4px;' },
      el('span', { text: label, style: 'font-size:0.78rem;color:var(--text-secondary);' }), valEl
    ),
    range
  );
}

function askConfirm(message, { title = '确认操作', confirmLabel = '确认', danger = false } = {}) {
  return new Promise((resolve) => {
    confirmEl?.remove();
    const finish = (ok) => { confirmEl?.remove(); confirmEl = null; resolve(ok); };
    const btnCss = 'padding:8px 16px;border-radius:10px;font-size:0.86rem;font-weight:600;cursor:pointer;';
    confirmEl = el('div', { class: 'modal-overlay', onClick: (e) => { if (e.target === confirmEl) finish(false); } },
      el('div', { class: 'modal-box', role: 'alertdialog', 'aria-modal': 'true' },
        el('div', { style: 'display:flex;flex-direction:column;gap:14px;' },
          el('h2', { text: title, style: 'font-size:1.05rem;font-weight:700;color:#fff;' }),
          el('p', { text: message, style: 'font-size:0.9rem;color:var(--text-secondary);line-height:1.5;white-space:pre-line;' }),
          el('div', { style: 'display:flex;justify-content:flex-end;gap:8px;' },
            el('button', { type: 'button', text: '取消', style: `${btnCss}background:var(--glass-subtle);border:1px solid var(--glass-border-soft);color:#fff;`, onClick: () => finish(false) }),
            el('button', {
              type: 'button', text: confirmLabel,
              style: `${btnCss}${danger ? 'background:rgba(248,113,113,0.2);border:1px solid rgba(248,113,113,0.45);color:#fca5a5;' : 'background:rgba(96,165,250,0.2);border:1px solid rgba(96,165,250,0.45);color:#bfdbfe;'}`,
              onClick: () => finish(true),
            })
          )
        )
      )
    );
    document.body.appendChild(confirmEl);
  });
}

async function exportBackup() {
  const payload = JSON.stringify(await collectFullSnapshot(), null, 2);
  const url = URL.createObjectURL(new Blob([payload], { type: 'application/json' }));
  const a = el('a', { href: url, download: `37nav-backup-${new Date().toISOString().split('T')[0]}.json` });
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function importBackup() {
  return new Promise((resolve, reject) => {
    const inp = el('input', { type: 'file', accept: '.json,application/json', style: 'display:none;' });
    inp.addEventListener('change', async () => {
      const file = inp.files?.[0];
      inp.remove();
      if (!file) { resolve(false); return; }
      try {
        const data = JSON.parse(await file.text());
        if (!data?._meta || (data._meta.app !== '37°NAV' && data._meta.app !== 'Acrylic')) {
          throw new Error('该文件不是有效的 37°NAV 备份');
        }
        const ok = await askConfirm('此操作将覆盖当前所有 37°NAV 配置、待办、便签、桌面图标与日程，是否继续？', {
          title: '从备份恢复', confirmLabel: '恢复', danger: true,
        });
        if (!ok) { resolve(false); return; }
        await applyFullSnapshot(data);
        resolve(true);
      } catch (err) { reject(err); }
    });
    document.body.appendChild(inp);
    inp.click();
  });
}

function buildAppearanceCard() {
  let subTab = 'wallpapers';
  const subBtns = {};
  const subPanes = {};
  const switchSub = (id) => {
    subTab = id;
    Object.entries(subBtns).forEach(([k, b]) => b.classList.toggle('is-active', k === id));
    Object.entries(subPanes).forEach(([k, p]) => p.classList.toggle('is-active', k === id));
  };

  const tabBar = el('div', { class: 'appearance-tabs' },
    [['wallpapers', '壁纸'], ['palette', '主题与着色器'], ['custom', '自定义']].map(([id, label]) => {
      const b = el('button', { type: 'button', class: `appearance-tab${id === subTab ? ' is-active' : ''}`, text: label, onClick: () => switchSub(id) });
      subBtns[id] = b;
      return b;
    })
  );

  const darkenVal = el('span', { class: 'appearance-darken-value', text: `${Math.round(prefs.wallpaperDarken * 100)}%` });
  const darkenSlider = el('input', {
    type: 'range', class: 'appearance-darken-slider', min: 0, max: 90, step: 5,
    value: Math.round(prefs.wallpaperDarken * 100), 'aria-label': '壁纸暗度',
    onInput: () => {
      const v = parseFloat(darkenSlider.value) / 100;
      darkenVal.textContent = `${darkenSlider.value}%`;
      prefs.wallpaperDarken = v;
      setWallpaperAppearance(prefs.wallpaperBlur, v);
      Prefs.set('wallpaperDarken', v);
    },
  });

  const presetsGrid = el('div', { class: 'wallpaper-presets-grid' });
  const renderPresets = () => {
    presetsGrid.textContent = '';
    WALLPAPER_PRESETS.forEach((p) => {
      const active = Boolean(prefs.wallpaperUrl && prefs.wallpaperUrl.split('?')[0] === p.url.split('?')[0]);
      const card = el('button', {
        type: 'button',
        class: `wallpaper-preset-card${active ? ' is-active' : ''}`,
        'aria-label': `应用 ${p.label} 壁纸`,
        onClick: async () => {
          card.style.opacity = '0.7';
          try {
            prefs.wallpaperUrl = await setWallpaper(p.url, prefs.wallpaperBlur, prefs.wallpaperDarken);
            renderPresets(); rebuildCustomControls();
            toast.success(`已应用「${p.label}」壁纸`);
          } catch (err) {
            if (err?.message !== 'Wallpaper request was superseded') toast.error(err?.message || '壁纸应用失败');
          } finally { card.style.opacity = '1'; }
        },
      },
        el('img', { src: p.thumb, alt: p.label, loading: 'lazy' }),
        el('div', { class: 'preset-check', html: '<svg viewBox="0 0 24 24" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>' })
      );
      presetsGrid.appendChild(card);
    });
  };

  const randomBtn = el('button', {
    type: 'button', class: 'random-wallpaper-btn', text: '🎲 随机壁纸',
    onClick: async () => {
      const pick = WALLPAPER_PRESETS[Math.floor(Math.random() * WALLPAPER_PRESETS.length)];
      randomBtn.disabled = true;
      try {
        prefs.wallpaperUrl = await setWallpaper(pick.url, prefs.wallpaperBlur, prefs.wallpaperDarken);
        renderPresets(); rebuildCustomControls();
        toast.success(`随机壁纸：${pick.label}`);
      } catch { toast.error('随机壁纸加载失败'); }
      finally { randomBtn.disabled = false; }
    },
  });

  let dailyOn = isDailyWallpaperEnabled();
  const dailyBtnWrap = el('span');
  const renderDailyBtn = () => {
    dailyBtnWrap.textContent = '';
    dailyBtnWrap.appendChild(toggleBtn(dailyOn, async () => {
      dailyOn = !dailyOn;
      setDailyWallpaperEnabled(dailyOn);
      renderDailyBtn();
      if (dailyOn) {
        try {
          prefs.wallpaperUrl = await applyDailyWallpaper(false);
          renderPresets(); rebuildCustomControls();
          toast.success('已开启每日壁纸并应用今日美图');
        } catch {
          toast.info('已开启每日自动更换壁纸');
        }
      } else {
        toast.info('已关闭每日自动更换壁纸');
      }
    }, '每日自动更换壁纸'));
  };
  renderDailyBtn();

  const dailyToggleRow = el('div', { class: 'settings-row', style: 'padding: 10px 0 2px; border-bottom: none;' },
    el('div', { class: 'settings-row-copy' },
      el('div', { class: 'settings-row-title', text: '每日自动更换壁纸', style: 'font-size: 0.84rem;' }),
      el('div', { class: 'settings-row-description', text: '每天首次打开自动更新 Bing 每日一图（离线回退精选库）' })
    ),
    dailyBtnWrap
  );

  subPanes.wallpapers = el('div', { class: 'appearance-pane is-active' },
    el('div', { class: 'appearance-presets-header' },
      el('span', { class: 'appearance-presets-label', text: '精选壁纸' }),
      el('div', { class: 'appearance-darken-inline' }, darkenVal, darkenSlider)
    ),
    presetsGrid,
    randomBtn,
    dailyToggleRow
  );

  const paletteGrid = el('div', { class: 'palette-grid' });
  const shaderGrid = el('div', { class: 'shader-grid' });
  const renderShaders = () => {
    shaderGrid.textContent = '';
    const cur = prefs.shaderBg || 'none';
    SHADERS.forEach((s) => {
      shaderGrid.appendChild(el('button', {
        type: 'button',
        class: `shader-card-btn${cur === s.id ? ' is-active' : ''}`,
        onClick: async () => { prefs.shaderBg = s.id; await setShaderBackground(s.id); renderShaders(); },
      }, el('div', { class: 'shader-swatch', style: { background: s.preview } }), el('span', { class: 'shader-label', text: s.label })));
    });
  };
  const renderPalette = () => {
    paletteGrid.textContent = '';
    getAvailableThemes().forEach((th) => {
      const on = prefs.theme === th.id;
      paletteGrid.appendChild(el('button', {
        type: 'button',
        class: `palette-swatch-btn${on ? ' is-active' : ''}`,
        'aria-pressed': String(on),
        onClick: () => {
          setTheme(th.id);
          prefs.theme = th.id;
          if (prefs.shaderBg && prefs.shaderBg !== 'none') { prefs.shaderBg = 'none'; setShaderBackground('none'); renderShaders(); }
          if (prefs.wallpaperUrl) { clearWallpaper(); prefs.wallpaperUrl = ''; renderPresets(); rebuildCustomControls(); }
          renderPalette();
        },
      }, el('div', { class: 'palette-swatch', style: { background: THEME_SWATCHES[th.id] || '#111' } }), el('span', { class: 'palette-label', text: th.label })));
    });
  };
  subPanes.palette = el('div', { class: 'appearance-pane' },
    paletteGrid,
    el('div', { class: 'shader-section-title', text: t('settings.liveShaders') }),
    shaderGrid
  );

  const urlInput = el('input', {
    type: 'text', class: 'custom-wallpaper-input', placeholder: '输入图片、MP4 或 YouTube 链接',
    value: prefs.wallpaperUrl && prefs.wallpaperUrl !== LOCAL_VIDEO_SENTINEL ? prefs.wallpaperUrl : '',
  });
  const applyBtn = el('button', {
    type: 'button', class: 'custom-wallpaper-apply', text: '应用',
    onClick: async () => {
      const u = urlInput.value.trim();
      if (!u) return;
      applyBtn.disabled = true; applyBtn.textContent = '加载中…';
      try {
        prefs.wallpaperUrl = await setWallpaper(u, prefs.wallpaperBlur, prefs.wallpaperDarken);
        renderPresets(); rebuildCustomControls();
        toast.success('壁纸已应用');
      } catch (err) { toast.error(err?.message || '壁纸加载失败'); }
      finally { applyBtn.disabled = false; applyBtn.textContent = '应用'; }
    },
  });
  const fileInput = el('input', {
    type: 'file', accept: 'image/*,video/mp4,video/webm', style: 'display:none;',
    onChange: async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      if (file.size > 50 * 1024 * 1024) { toast.error('文件超过 50MB 上限'); return; }
      try {
        await saveVideoBlob(file);
        prefs.wallpaperUrl = await setWallpaper(LOCAL_VIDEO_SENTINEL, prefs.wallpaperBlur, prefs.wallpaperDarken);
        urlInput.value = ''; renderPresets(); rebuildCustomControls();
        toast.success('本地媒体壁纸已应用');
      } catch { toast.error('保存本地媒体失败'); }
    },
  });
  const customCtrlWrap = el('div');
  const rebuildCustomControls = () => {
    customCtrlWrap.textContent = '';
    if (!prefs.wallpaperUrl) return;
    const isLocal = prefs.wallpaperUrl === LOCAL_VIDEO_SENTINEL;
    customCtrlWrap.appendChild(el('div', { class: 'custom-controls-group' },
      sliderRow('模糊度', prefs.wallpaperBlur, 0, 20, 1, 'px', (v) => { prefs.wallpaperBlur = v; setWallpaperAppearance(v, prefs.wallpaperDarken); Prefs.set('wallpaperBlur', v); }),
      sliderRow('暗度', prefs.wallpaperDarken, 0, 0.9, 0.05, '', (v) => {
        prefs.wallpaperDarken = v; setWallpaperAppearance(prefs.wallpaperBlur, v); Prefs.set('wallpaperDarken', v);
        darkenSlider.value = String(Math.round(v * 100)); darkenVal.textContent = `${Math.round(v * 100)}%`;
      }),
      sliderRow('颗粒感', prefs.grainOpacity, 0, 0.1, 0.005, '', (v) => { prefs.grainOpacity = v; setGrain(v); }),
      el('button', {
        type: 'button', class: 'custom-clear-btn', text: isLocal ? '✕ 移除本地媒体' : '✕ 清除壁纸',
        onClick: async () => {
          clearWallpaper();
          if (isLocal) await deleteVideoBlob().catch(() => {});
          prefs.wallpaperUrl = ''; urlInput.value = ''; fileInput.value = '';
          rebuildCustomControls(); renderPresets();
        },
      })
    ));
  };

  subPanes.custom = el('div', { class: 'appearance-pane' },
    el('div', { class: 'custom-wallpaper-desc', text: '粘贴图片 / MP4 / YouTube 链接，或上传本地文件（最大 50MB）' }),
    el('div', { class: 'custom-wallpaper-row' }, urlInput, applyBtn),
    el('label', { style: 'display:flex;align-items:center;justify-content:center;padding:12px;border:1px dashed var(--glass-border-soft);border-radius:12px;cursor:pointer;font-size:0.82rem;color:var(--text-primary);' },
      '点击选择本地图片或视频', fileInput
    ),
    customCtrlWrap
  );

  renderPresets(); renderPalette(); renderShaders(); rebuildCustomControls();
  return el('div', { class: 'settings-card' },
    el('div', { class: 'appearance-section-label', text: t('settings.appearance') }),
    tabBar, subPanes.wallpapers, subPanes.palette, subPanes.custom
  );
}

function buildFontCard() {
  const grid = el('div', { class: 'settings-font-grid' });
  const render = () => {
    grid.textContent = '';
    const active = FONT_LIST.some((f) => f.id === prefs.dashboardFont) ? prefs.dashboardFont : 'poppins';
    FONT_LIST.forEach((f) => {
      grid.appendChild(el('button', {
        type: 'button',
        class: `settings-font-option${active === f.id ? ' is-active' : ''}`,
        text: f.label,
        style: { fontFamily: f.family },
        onClick: async () => { prefs.dashboardFont = f.id; await Prefs.set('dashboardFont', f.id); render(); },
      }));
    });
  };
  render();
  return el('div', { class: 'settings-card' }, sectionTitle('时间字体'), grid);
}

function buildDesktopTab() {
  const atomCfg = { ...Prefs.defaults.atomLayoutConfig, ...(prefs.atomLayoutConfig || {}) };
  const saveAtom = async (patch) => { Object.assign(atomCfg, patch); prefs.atomLayoutConfig = { ...atomCfg }; await Prefs.set('atomLayoutConfig', { ...atomCfg }); };

  const modeBody = el('div');
  const renderMode = () => {
    modeBody.textContent = '';
    modeBody.append(
      selectRow('桌面布局模式', '自由网格支持多尺寸图标、文件夹与右侧分类栏', prefs.desktopLayout === 'classic' ? 'classic' : 'atom',
        [['atom', '网格桌面'], ['classic', '极简桌面']], async (v) => { prefs.desktopLayout = v; await Prefs.set('desktopLayout', v); renderMode(); }),
      toggleRow('极简模式 (Ctrl+D)', '隐藏桌面图标与周边元素，专注搜索与时钟', Boolean(prefs.minimalMode), async () => {
        prefs.minimalMode = !prefs.minimalMode; await Prefs.set('minimalMode', prefs.minimalMode); renderMode();
      }),
      selectRow('极简模式时钟位置', null, atomCfg.clockPosInMinimal || 'below', [['below', '搜索栏下方'], ['above', '搜索栏上方']], (v) => saveAtom({ clockPosInMinimal: v })),
      sliderRow('时间 · 日历 · 天气大小', Number(atomCfg.clockScale) || 100, 50, 160, 5, '%', (v) => saveAtom({ clockScale: v })),
      sliderRow('搜索框宽度', Number(atomCfg.searchWidth) || 780, 380, 1040, 20, 'px', (v) => saveAtom({ searchWidth: v })),
      sliderRow('搜索框高度', Number(atomCfg.searchHeight) || 54, 40, 76, 2, 'px', (v) => saveAtom({ searchHeight: v })),
      sliderRow('搜索框圆角', Number(atomCfg.searchRadius ?? 18) || 18, 8, 38, 2, 'px', (v) => saveAtom({ searchRadius: v }))
    );
  };

  const dispBody = el('div');
  const renderDisp = () => {
    dispBody.textContent = '';
    dispBody.append(
      toggleRow('文字景深阴影', '添加柔和阴影，使文字在浅色壁纸上更清晰易读', prefs.textDepth !== false, async () => {
        prefs.textDepth = prefs.textDepth === false; await setTextDepth(prefs.textDepth, { persist: true }); renderDisp();
      }),
      toggleRow('编辑布局', '开启自由拖拽模式，调整各组件与角落按钮位置', prefs.editLayoutMode === true, async () => {
        const next = prefs.editLayoutMode !== true;
        prefs.editLayoutMode = next;
        await setLayoutEditMode(next, { persist: true });
        renderDisp();
        if (next) window.setTimeout(closeSettings, 160);
      }),
      actionRow('重置布局', '恢复默认桌面组件位置', '重置', () => resetLayoutOffsets({ persist: true, announce: true }))
    );
  };

  const sideBody = el('div');
  const renderSide = () => {
    sideBody.textContent = '';
    sideBody.append(
      selectRow('分类侧边栏位置', null, atomCfg.sidebarSide || 'right', [['right', '右侧'], ['left', '左侧']], (v) => saveAtom({ sidebarSide: v })),
      toggleRow('侧边栏自动隐蔽', '平时保持半透明，鼠标悬停时清晰显示', Boolean(atomCfg.sidebarAutoHide), async () => { await saveAtom({ sidebarAutoHide: !atomCfg.sidebarAutoHide }); renderSide(); }),
      selectRow('分页切换方向', null, atomCfg.carouselDirection || 'vertical', [['vertical', '上下平滑翻页'], ['horizontal', '左右滑动翻页']], (v) => saveAtom({ carouselDirection: v })),
      toggleRow('鼠标滚轮切换分类页', '在桌面空白处滚动滚轮即可快速切换分类', atomCfg.wheelPaging !== false, async () => { await saveAtom({ wheelPaging: atomCfg.wheelPaging === false }); renderSide(); })
    );
  };

  renderMode(); renderDisp(); renderSide();
  return el('div', { class: 'settings-tab-stack' },
    el('div', { class: 'settings-card' }, sectionTitle('桌面模式与视图'), modeBody),
    el('div', { class: 'settings-card' }, sectionTitle('显示与布局'), dispBody),
    el('div', { class: 'settings-card' }, sectionTitle('侧边分类栏与翻页'), sideBody),
    el('div', { class: 'settings-card' }, sectionTitle('图标网格尺寸'),
      sliderRow('桌面网格宽度', Number(atomCfg.panelWidth) || 76, 50, 92, 2, '%', (v) => saveAtom({ panelWidth: v })),
      sliderRow('图标大小', Number(atomCfg.iconSize) || 70, 52, 92, 2, 'px', (v) => saveAtom({ iconSize: v })),
      sliderRow('图标间距', Number(atomCfg.iconGap) || 44, 18, 68, 2, 'px', (v) => saveAtom({ iconGap: v })),
      sliderRow('图标圆角', Number(atomCfg.iconRadius) || 20, 8, 36, 2, 'px', (v) => saveAtom({ iconRadius: v }))
    )
  );
}

function buildDockTab() {
  const dockCfg = { ...Prefs.defaults.dockConfig, ...(prefs.dockConfig || {}) };
  const saveDock = async (patch) => { Object.assign(dockCfg, patch); prefs.dockConfig = { ...dockCfg }; await Prefs.set('dockConfig', { ...dockCfg }); };
  const coreBody = el('div');
  const styleBody = el('div');

  const renderCore = () => {
    coreBody.textContent = '';
    coreBody.append(
      toggleRow('显示底部 Dock', '开启后底部展示常用站点 Dock，图标按点击频次自动排序', dockCfg.enabled !== false, async () => { await saveDock({ enabled: dockCfg.enabled === false }); renderCore(); }),
      selectRow('首页显示策略', '控制常规与极简模式下的 Dock 可见性', dockCfg.minimalVisibility || 'both',
        [['both', '都显示'], ['normal', '仅常规模式显示'], ['minimal', '仅极简模式显示'], ['hidden', '隐藏']], (v) => saveDock({ minimalVisibility: v })),
      toggleRow('自动隐藏', '鼠标移至屏幕底部边缘时呼出 Dock', Boolean(dockCfg.autoHide), async () => { await saveDock({ autoHide: !dockCfg.autoHide }); renderCore(); }),
      toggleRow('底部镜面倒影', '开启悬浮图标倒影效果（开启时自动隐藏容器底框）', Boolean(dockCfg.reflection), async () => {
        const next = !dockCfg.reflection;
        await saveDock(next ? { reflection: true, bgEnabled: false, borderEnabled: false } : { reflection: false });
        renderCore(); renderStyle();
      }),
      actionRow('重置点击排序', '清空未固定图标的点击计数，恢复默认顺序', '重置', () => bus.dispatchEvent(new CustomEvent('dock:resetClicks')))
    );
  };
  const renderStyle = () => {
    styleBody.textContent = '';
    styleBody.append(
      toggleRow('鼠标悬浮波浪放大', '悬停 Dock 图标时产生类 macOS 物理波浪放大', dockCfg.waveEnabled !== false, async () => { await saveDock({ waveEnabled: dockCfg.waveEnabled === false }); renderStyle(); }),
      toggleRow('壁纸自适应染色', null, dockCfg.adaptiveTint !== false, async () => { await saveDock({ adaptiveTint: dockCfg.adaptiveTint === false }); renderStyle(); }),
      toggleRow('容器背景', null, Boolean(dockCfg.bgEnabled), async () => { await saveDock({ bgEnabled: !dockCfg.bgEnabled }); renderStyle(); }),
      toggleRow('容器边框', null, Boolean(dockCfg.borderEnabled), async () => { await saveDock({ borderEnabled: !dockCfg.borderEnabled }); renderStyle(); })
    );
  };

  renderCore(); renderStyle();
  return el('div', { class: 'settings-tab-stack' },
    el('div', { class: 'settings-card' }, sectionTitle('Dock 栏行为与显示'), coreBody),
    el('div', { class: 'settings-card' }, sectionTitle('外观与动效'), styleBody),
    el('div', { class: 'settings-card' }, sectionTitle('尺寸与透明度'),
      sliderRow('波浪放大幅度', Number(dockCfg.waveScale) || 40, 10, 100, 5, '%', (v) => saveDock({ waveScale: v })),
      sliderRow('最大宽度', Number(dockCfg.maxWidth) || 70, 40, 95, 5, '%', (v) => saveDock({ maxWidth: v })),
      sliderRow('容器圆角', Number(dockCfg.borderRadius) || 14, 0, 36, 2, 'px', (v) => saveDock({ borderRadius: v })),
      sliderRow('背景不透明度', Number(dockCfg.bgOpacity) || 60, 0, 100, 5, '%', (v) => saveDock({ bgOpacity: v })),
      sliderRow('背景模糊', Number(dockCfg.bgBlur) || 8, 0, 32, 2, 'px', (v) => saveDock({ bgBlur: v })),
      sliderRow('整体不透明度', Number(dockCfg.wholeOpacity) || 100, 25, 100, 5, '%', (v) => saveDock({ wholeOpacity: v }))
    )
  );
}

function buildWidgetsTab() {
  const widgetBody = el('div');
  const secondary = [
    ['showWeather', '实时天气'], ['showQuotes', '每日一言'], ['showSearchBar', '搜索栏'],
    ['showToDoList', '待办清单'], ['showQuickTools', '番茄钟和便签'], ['showZenButton', '专注模式按钮'],
  ];
  const toggleWidget = async (k) => { prefs[k] = prefs[k] === false; await Prefs.set(k, prefs[k]); renderWidgets(); };
  const renderWidgets = () => {
    widgetBody.textContent = '';
    const primary = toggleRow('时间与日期', '显示或隐藏顶部时间、日期与天气', prefs.showClock !== false, () => toggleWidget('showClock'));
    primary.classList.add('settings-widget-primary-last');
    const expanded = el('div', { class: `settings-widget-expanded${widgetsExpanded ? ' is-open' : ''}`, 'aria-hidden': String(!widgetsExpanded) },
      secondary.map(([k, lbl]) => compactRow(lbl, prefs[k] !== false, () => toggleWidget(k)))
    );
    const disc = el('button', {
      type: 'button',
      class: `settings-widget-disclosure${widgetsExpanded ? ' is-open' : ''}`,
      'aria-expanded': String(widgetsExpanded),
      html: `<span class="settings-widget-disclosure-copy"><span class="settings-widget-disclosure-label">${widgetsExpanded ? '收起更多组件' : '更多组件'}</span><span class="settings-widget-disclosure-meta">共 ${secondary.length} 项</span></span><svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>`,
      onClick: () => { widgetsExpanded = !widgetsExpanded; renderWidgets(); },
    });
    widgetBody.append(primary, disc, expanded);
  };
  renderWidgets();

  const clockCard = el('div', { class: 'settings-card' }, sectionTitle('时钟'));
  const renderClock = () => {
    while (clockCard.childNodes.length > 1) clockCard.removeChild(clockCard.lastChild);
    const is24 = prefs.clockFormat === '24h';
    clockCard.appendChild(toggleRow('24 小时制', '在 12 小时制与 24 小时制之间切换', is24, () => {
      prefs.clockFormat = is24 ? '12h' : '24h';
      Prefs.set('clockFormat', prefs.clockFormat);
      renderClock();
    }));
  };
  renderClock();

  const langCard = el('div', { class: 'settings-card' },
    sectionTitle('语言'),
    selectRow('界面语言', '切换后页面将自动刷新生效', getLang(), [['zh-CN', '简体中文'], ['en', 'English']], async (val) => {
      await setLanguage(val); window.location.reload();
    })
  );

  return [el('div', { class: 'settings-card' }, sectionTitle('桌面组件'), widgetBody), clockCard, langCard];
}

function buildAboutTab() {
  const mkCard = (iconCls, svg, title, desc, onClick) => {
    const titleEl = el('div', { class: 'about-card-sm-title', text: title });
    const btn = el('button', { type: 'button', class: 'about-card about-card-full' },
      el('div', { class: `about-card-icon ${iconCls}`, html: svg, 'aria-hidden': 'true' }),
      el('div', null, titleEl, el('div', { class: 'about-card-sm-desc', text: desc }))
    );
    btn.onclick = () => onClick(btn, titleEl);
    return btn;
  };
  const card = el('div', { class: 'settings-card' },
    sectionTitle('关于与本地数据'),
    el('div', { class: 'about-grid' },
      mkCard('about-icon-amber', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>', '更新日志', '查看 37°NAV 核心特性与更新记录', () => openWhatsNew()),
      mkCard('about-icon-violet', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/></svg>', '导入书签', '导入 Chrome / Edge 书签 HTML', async (b, tEl) => {
        if (b.disabled) return;
        b.disabled = true; tEl.textContent = '解析中…';
        try {
          const res = await pickAndImportBookmarksFile();
          if (!res) { tEl.textContent = '导入书签'; b.disabled = false; return; }
          if (res.addedLinks === 0) {
            toast.info(`未发现新书签（跳过 ${res.skippedDup} 个重复项）`);
            tEl.textContent = '导入书签'; b.disabled = false;
            return;
          }
          tEl.textContent = `已导入 ${res.addedLinks} 项 ✓`;
          toast.success(`已导入 ${res.addedLinks} 个书签（新增 ${res.addedGroups} 个分类），正在刷新…`);
          setTimeout(() => location.reload(), 1000);
        } catch (err) {
          toast.error(err?.message || '书签导入失败');
          tEl.textContent = '导入书签'; b.disabled = false;
        }
      }),
      mkCard('about-icon-blue', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>', '导出数据', '下载 JSON 格式本地备份', async (b, tEl) => {
        if (b.disabled) return;
        b.disabled = true; tEl.textContent = '导出中…';
        try { await exportBackup(); tEl.textContent = '已下载 ✓'; setTimeout(() => { tEl.textContent = '导出数据'; b.disabled = false; }, 2000); }
        catch { tEl.textContent = '导出数据'; b.disabled = false; }
      }),
      mkCard('about-icon-green', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>', '导入数据', '从 JSON 备份文件恢复', async (b, tEl) => {
        if (b.disabled) return;
        b.disabled = true; tEl.textContent = '选择文件…';
        try {
          if (await importBackup()) { tEl.textContent = '已恢复 ✓'; toast.success('数据已恢复，正在刷新…'); setTimeout(() => location.reload(), 1000); }
          else { tEl.textContent = '导入数据'; b.disabled = false; }
        } catch (err) { toast.error(err?.message || '导入失败'); tEl.textContent = '导入数据'; b.disabled = false; }
      })
    )
  );

  // 跨设备私有云同步卡片（支持邮箱免密登录 + Cloudflare R2 / Cloudflare KV / GitHub Gist）
  const syncCfg = loadSyncConfig();
  let syncProvider = ['r2', 'cf', 'gist'].includes(syncCfg.provider) ? syncCfg.provider : 'r2';
  let authEmail = '';
  let authCooldownTimer = null;

  const fmtSyncTime = (iso, action) => {
    if (!iso) return '尚未同步 · 登录邮箱即可跨设备免密同步，无需记同步码';
    try {
      const s = new Date(iso).toLocaleString('zh-CN', { hour12: false });
      return `上次${action === 'pull' ? '拉取' : '上传'}：${s}`;
    } catch { return '已同步'; }
  };
  const syncStatusEl = el('div', { class: 'cloud-sync-status', text: fmtSyncTime(syncCfg.lastSyncAt, syncCfg.lastAction) });

  // 邮箱免密登录模块
  const authBox = el('div', { class: 'cloud-auth-box' });
  const emailInput = el('input', {
    type: 'email',
    class: 'cloud-sync-input',
    placeholder: '输入邮箱（如 QQ / 163 / Gmail）免密登录',
    autocomplete: 'email',
  });
  const sendOtpBtn = el('button', { type: 'button', class: 'cloud-sync-gen-btn', text: '发验证码' });
  const otpInput = el('input', {
    type: 'text',
    inputMode: 'numeric',
    maxLength: 6,
    class: 'cloud-sync-input',
    placeholder: '输入 6 位邮箱验证码',
    autocomplete: 'one-time-code',
  });
  const verifyOtpBtn = el('button', { type: 'button', class: 'cloud-sync-gen-btn is-accent', text: '登录' });
  const authHintEl = el('div', { class: 'cloud-auth-hint', text: '📧 登录后自动绑定专属 R2 / KV 云端空间（30 天免登录），无需同步码' });

  const startCooldown = (sec = 60) => {
    let left = sec;
    sendOtpBtn.disabled = true;
    sendOtpBtn.textContent = `${left}s`;
    clearInterval(authCooldownTimer);
    authCooldownTimer = setInterval(() => {
      left -= 1;
      if (left <= 0) {
        clearInterval(authCooldownTimer);
        authCooldownTimer = null;
        sendOtpBtn.disabled = false;
        sendOtpBtn.textContent = '发验证码';
      } else {
        sendOtpBtn.textContent = `${left}s`;
      }
    }, 1000);
  };

  sendOtpBtn.onclick = async () => {
    if (sendOtpBtn.disabled) return;
    sendOtpBtn.disabled = true;
    sendOtpBtn.textContent = '发送中…';
    try {
      const res = await sendEmailOtp(emailInput.value);
      toast.success('验证码已发送到你的邮箱，10 分钟内有效');
      startCooldown(res.cooldown || 60);
      otpInput.focus();
    } catch (err) {
      toast.error(err?.message || '发送验证码失败');
      sendOtpBtn.disabled = false;
      sendOtpBtn.textContent = '发验证码';
    }
  };

  const doVerifyOtp = async () => {
    if (verifyOtpBtn.disabled) return;
    verifyOtpBtn.disabled = true;
    verifyOtpBtn.textContent = '验证中…';
    try {
      const res = await verifyEmailOtp(emailInput.value, otpInput.value);
      authEmail = res.email || emailInput.value.trim();
      otpInput.value = '';
      renderAuthBox();
      toast.success(`已登录 ${authEmail}，现在可直接云同步 ✓`);
    } catch (err) {
      toast.error(err?.message || '验证失败');
    } finally {
      verifyOtpBtn.disabled = false;
      verifyOtpBtn.textContent = '登录';
    }
  };
  verifyOtpBtn.onclick = doVerifyOtp;
  otpInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') doVerifyOtp(); });

  // Cloudflare R2 & KV 共用个人同步码（未登录邮箱时作为备用方式）
  const cfKeyInput = el('input', {
    type: 'password',
    class: 'cloud-sync-input',
    placeholder: '备用：个人同步码（未登录邮箱时可用，至少 8 位）',
    value: syncCfg.cfSyncKey,
    autocomplete: 'off',
    onChange: () => saveSyncConfig({ cfSyncKey: cfKeyInput.value.trim() }),
  });
  const cfGenBtn = el('button', {
    type: 'button',
    class: 'cloud-sync-gen-btn',
    title: '生成高强度随机同步码并复制',
    text: '🎲 生成',
    onClick: () => {
      const fresh = generateStrongSyncKey();
      cfKeyInput.value = fresh;
      cfKeyInput.type = 'text';
      saveSyncConfig({ cfSyncKey: fresh });
      navigator.clipboard?.writeText(fresh).catch(() => {});
      toast.success('已生成同步码并复制到剪贴板，请妥善保存');
    },
  });
  const r2EndpointInput = el('input', {
    type: 'text',
    class: 'cloud-sync-input',
    placeholder: 'R2 同步接口地址（默认 /api/r2-sync）',
    value: syncCfg.r2Endpoint || '/api/r2-sync',
    autocomplete: 'off',
    onChange: () => saveSyncConfig({ r2Endpoint: r2EndpointInput.value.trim() || '/api/r2-sync' }),
  });
  const cfEndpointInput = el('input', {
    type: 'text',
    class: 'cloud-sync-input',
    placeholder: 'KV 同步接口地址（默认 /api/sync）',
    value: syncCfg.cfEndpoint || '/api/sync',
    autocomplete: 'off',
    onChange: () => saveSyncConfig({ cfEndpoint: cfEndpointInput.value.trim() || '/api/sync' }),
  });
  const r2HintEl = el('div', { class: 'cloud-sync-status', text: '✨ R2 支持连同本地上传的图片/视频壁纸一起同步（最大 50MB）' });
  const cfKeyRow = el('div', { class: 'cloud-sync-key-row' }, cfKeyInput, cfGenBtn);
  const cfFields = el('div', { class: 'cloud-sync-fields' }, cfKeyRow, r2EndpointInput, cfEndpointInput, r2HintEl);

  const renderAuthBox = () => {
    authBox.textContent = '';
    const isCfMode = syncProvider !== 'gist';
    authBox.style.display = isCfMode ? '' : 'none';
    cfKeyRow.style.display = authEmail ? 'none' : '';
    if (!isCfMode) return;
    if (authEmail) {
      const logoutBtn = el('button', {
        type: 'button',
        class: 'cloud-auth-logout',
        text: '退出',
        onClick: async () => {
          logoutBtn.disabled = true;
          try {
            await logoutEmailSession();
            authEmail = '';
            renderAuthBox();
            toast.info('已退出邮箱登录');
          } catch {
            toast.error('退出登录失败');
            logoutBtn.disabled = false;
          }
        },
      });
      authBox.append(
        el('div', { class: 'cloud-auth-bar' },
          el('span', { class: 'cloud-auth-dot' }),
          el('span', { class: 'cloud-auth-email', text: authEmail, title: authEmail }),
          logoutBtn
        ),
        el('div', { class: 'cloud-auth-hint', text: '✓ 已通过邮箱绑定云端空间，换设备登录同一邮箱即可恢复，无需同步码' })
      );
    } else {
      authBox.append(
        el('div', { class: 'cloud-sync-key-row' }, emailInput, sendOtpBtn),
        el('div', { class: 'cloud-sync-key-row' }, otpInput, verifyOtpBtn),
        authHintEl
      );
    }
  };

  // GitHub Gist 字段
  const tokenInput = el('input', {
    type: 'password',
    class: 'cloud-sync-input',
    placeholder: 'GitHub Token（仅需勾选 gist 权限）',
    value: syncCfg.token,
    autocomplete: 'off',
    onChange: () => saveSyncConfig({ token: tokenInput.value.trim() }),
  });
  const gistIdInput = el('input', {
    type: 'text',
    class: 'cloud-sync-input',
    placeholder: 'Gist ID（首次可留空，自动创建或发现私有备份）',
    value: syncCfg.gistId,
    autocomplete: 'off',
    onChange: () => saveSyncConfig({ gistId: gistIdInput.value.trim() }),
  });
  const gistFields = el('div', { class: 'cloud-sync-fields' }, tokenInput, gistIdInput);

  const r2TabBtn = el('button', { type: 'button', class: 'cloud-sync-tab', text: '🪣 CF R2' });
  const cfTabBtn = el('button', { type: 'button', class: 'cloud-sync-tab', text: '☁️ CF KV' });
  const gistTabBtn = el('button', { type: 'button', class: 'cloud-sync-tab', text: '🐙 Gist' });
  const switchProvider = (next) => {
    syncProvider = ['r2', 'cf', 'gist'].includes(next) ? next : 'r2';
    saveSyncConfig({ provider: syncProvider });
    r2TabBtn.classList.toggle('is-active', syncProvider === 'r2');
    cfTabBtn.classList.toggle('is-active', syncProvider === 'cf');
    gistTabBtn.classList.toggle('is-active', syncProvider === 'gist');
    cfFields.style.display = syncProvider === 'gist' ? 'none' : '';
    r2EndpointInput.style.display = syncProvider === 'r2' ? '' : 'none';
    r2HintEl.style.display = syncProvider === 'r2' ? '' : 'none';
    cfEndpointInput.style.display = syncProvider === 'cf' ? '' : 'none';
    gistFields.style.display = syncProvider === 'gist' ? '' : 'none';
    renderAuthBox();
  };
  r2TabBtn.onclick = () => switchProvider('r2');
  cfTabBtn.onclick = () => switchProvider('cf');
  gistTabBtn.onclick = () => switchProvider('gist');
  switchProvider(syncProvider);

  // 异步检测线上登录态（不阻塞设置页打开）
  getAuthSession().then((s) => {
    if (s.loggedIn && s.email) {
      authEmail = s.email;
      renderAuthBox();
    } else if (s.available && !s.mailConfigured) {
      authHintEl.textContent = '⚠️ 尚未配置 RESEND_API_KEY 环境变量（配置后即可收验证码免密登录）';
    }
  });

  const pushBtn = el('button', { type: 'button', class: 'cloud-sync-btn is-primary', text: '⬆ 上传到云端' });
  const pullBtn = el('button', { type: 'button', class: 'cloud-sync-btn', text: '⬇ 从云端恢复' });

  pushBtn.onclick = async () => {
    if (pushBtn.disabled) return;
    pushBtn.disabled = true; pullBtn.disabled = true;
    pushBtn.textContent = '上传中…';
    const useSession = Boolean(authEmail);
    try {
      if (syncProvider === 'r2') {
        const res = await pushToCloudflareR2({ syncKey: cfKeyInput.value, endpoint: r2EndpointInput.value, useSession });
        syncStatusEl.textContent = fmtSyncTime(res.syncedAt, 'push');
        const extra = res.mediaUploaded ? `（含 ${(res.mediaSize / 1048576).toFixed(1)}MB 壁纸媒体）` : '';
        toast.success(`已同步到 Cloudflare R2${extra} ✓`);
      } else if (syncProvider === 'cf') {
        const res = await pushToCloudflareKv({ syncKey: cfKeyInput.value, endpoint: cfEndpointInput.value, useSession });
        syncStatusEl.textContent = fmtSyncTime(res.syncedAt, 'push');
        toast.success('已同步最新配置到 Cloudflare KV ✓');
      } else {
        const res = await pushToGist({ token: tokenInput.value, gistId: gistIdInput.value });
        gistIdInput.value = res.gistId;
        syncStatusEl.textContent = fmtSyncTime(res.syncedAt, 'push');
        toast.success(res.created ? '已创建私有 Gist 并完成上传 ✓' : '已同步最新配置到 GitHub Gist ✓');
      }
    } catch (err) {
      toast.error(err?.message || '云端上传失败');
    } finally {
      pushBtn.disabled = false; pullBtn.disabled = false;
      pushBtn.textContent = '⬆ 上传到云端';
    }
  };

  pullBtn.onclick = async () => {
    if (pullBtn.disabled) return;
    pushBtn.disabled = true; pullBtn.disabled = true;
    pullBtn.textContent = '拉取中…';
    const useSession = Boolean(authEmail);
    try {
      if (syncProvider === 'r2') {
        const { snapshot, exportedAt, hasMedia, mediaSize } = await fetchFromCloudflareR2({ syncKey: cfKeyInput.value, endpoint: r2EndpointInput.value, useSession });
        const timeLabel = exportedAt ? new Date(exportedAt).toLocaleString('zh-CN', { hour12: false }) : '未知时间';
        const mediaNote = hasMedia ? `（含 ${(mediaSize / 1048576).toFixed(1)}MB 本地壁纸媒体）` : '';
        const ok = await askConfirm(`检测到 Cloudflare R2 云端备份（更新时间：${timeLabel}）${mediaNote}。恢复将覆盖本机当前配置、桌面图标、待办与便签，是否继续？`, {
          title: '从 Cloudflare R2 恢复', confirmLabel: '立即恢复', danger: true,
        });
        if (ok) {
          await restoreFromCloudflareR2({ syncKey: cfKeyInput.value, endpoint: r2EndpointInput.value, snapshot, hasMedia, useSession });
          toast.success('R2 云端数据已恢复，正在刷新…');
          setTimeout(() => location.reload(), 900);
        }
      } else if (syncProvider === 'cf') {
        const { snapshot, exportedAt } = await fetchFromCloudflareKv({ syncKey: cfKeyInput.value, endpoint: cfEndpointInput.value, useSession });
        const timeLabel = exportedAt ? new Date(exportedAt).toLocaleString('zh-CN', { hour12: false }) : '未知时间';
        const ok = await askConfirm(`检测到 Cloudflare KV 云端备份（更新时间：${timeLabel}）。恢复将覆盖本机当前配置、桌面图标、待办与便签，是否继续？`, {
          title: '从 Cloudflare KV 恢复', confirmLabel: '立即恢复', danger: true,
        });
        if (ok) {
          await restoreFromCloudflareSnapshot(snapshot);
          toast.success('云端数据已恢复，正在刷新…');
          setTimeout(() => location.reload(), 900);
        }
      } else {
        const { gistId, snapshot, exportedAt } = await fetchFromGist({ token: tokenInput.value, gistId: gistIdInput.value });
        gistIdInput.value = gistId;
        const timeLabel = exportedAt ? new Date(exportedAt).toLocaleString('zh-CN', { hour12: false }) : '未知时间';
        const ok = await askConfirm(`检测到 GitHub Gist 云端备份（更新时间：${timeLabel}）。恢复将覆盖本机当前配置、桌面图标、待办与便签，是否继续？`, {
          title: '从 GitHub Gist 恢复', confirmLabel: '立即恢复', danger: true,
        });
        if (ok) {
          await restoreFromGistSnapshot(gistId, snapshot);
          toast.success('云端数据已恢复，正在刷新…');
          setTimeout(() => location.reload(), 900);
        }
      }
    } catch (err) {
      toast.error(err?.message || '云端拉取失败');
    } finally {
      pushBtn.disabled = false; pullBtn.disabled = false;
      pullBtn.textContent = '⬇ 从云端恢复';
    }
  };

  const cloudCard = el('div', { class: 'settings-card cloud-sync-card' },
    sectionTitle('跨设备私有云同步'),
    el('div', { class: 'cloud-sync-tabs' }, r2TabBtn, cfTabBtn, gistTabBtn),
    authBox,
    cfFields,
    gistFields,
    el('div', { class: 'cloud-sync-actions' }, pushBtn, pullBtn),
    syncStatusEl
  );

  const footer = el('div', { class: 'about-footer-strip' },
    el('span', { class: 'about-footer-meta', text: `37°NAV v${chrome.runtime.getManifest().version} · 通透玻璃桌面导航` })
  );
  return [card, cloudCard, footer];
}

function closeSettings() {
  if (!overlayEl) return;
  const closing = overlayEl;
  overlayEl = null;
  document.body?.classList.remove('is-settings-open');
  closing.classList.remove('is-open');
  closing.setAttribute('aria-hidden', 'true');
  if (escListener) { document.removeEventListener('keydown', escListener); escListener = null; }
  if (themeListener) { bus.removeEventListener('themeChanged', themeListener); themeListener = null; }
  window.setTimeout(() => {
    closing.remove();
    onCloseFn?.();
    onCloseFn = null;
  }, 420);
}

export async function initSettings(onClose, initialTab = 'appearance') {
  if (overlayEl) return;
  onCloseFn = onClose;
  prefs = await Prefs.getAll();

  const tabs = [
    ['appearance', '外观', () => [buildAppearanceCard(), buildFontCard()]],
    ['desktop',    '桌面', () => [buildDesktopTab()]],
    ['dock',       'Dock', () => [buildDockTab()]],
    ['widgets',    '组件', () => buildWidgetsTab()],
    ['about',      '关于', () => buildAboutTab()],
  ];
  let activeTab = tabs.some(([id]) => id === initialTab) ? initialTab : 'appearance';
  const navBar = el('div', { class: 'settings-nav-tabs', role: 'tablist' });
  const body = el('div', { class: 'settings-scroll-body' });
  const panes = {};
  const btns = {};

  const activate = (id) => {
    activeTab = id;
    tabs.forEach(([tid]) => {
      const on = tid === id;
      btns[tid]?.classList.toggle('is-active', on);
      btns[tid]?.setAttribute('aria-selected', String(on));
      panes[tid]?.classList.toggle('is-active', on);
    });
    body.scrollTop = 0;
  };

  tabs.forEach(([id, label, build]) => {
    panes[id] = el('div', { class: 'settings-tab-pane' }, ...build());
    btns[id] = el('button', { type: 'button', class: 'settings-nav-tab', role: 'tab', text: label, onClick: () => activate(id) });
    navBar.appendChild(btns[id]);
    body.appendChild(panes[id]);
  });
  activate(activeTab);

  overlayEl = el('div', {
    class: 'modal-overlay settings-overlay', 'aria-hidden': 'true',
    onClick: (e) => { if (e.target === overlayEl) closeSettings(); },
  },
    el('div', {
      class: 'modal-box settings-box settings-panel',
      style: 'position:relative;display:flex;flex-direction:column;gap:18px;',
      onClick: (e) => e.stopPropagation(),
    },
      el('div', { style: 'display:flex;justify-content:space-between;align-items:center;flex-shrink:0;' },
        el('h2', { text: t('settings.title'), style: 'font-size:1.2rem;font-weight:700;color:var(--text-primary);' }),
        el('button', {
          type: 'button',
          class: 'settings-close-btn',
          'aria-label': '关闭偏好设置',
          title: '关闭 (Esc)',
          html: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
          onClick: closeSettings,
        })
      ),
      navBar,
      body
    )
  );

  (DOM.settingsModalMount || document.body).appendChild(overlayEl);
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (!overlayEl) return;
    document.body?.classList.add('is-settings-open');
    overlayEl.classList.add('is-open');
    overlayEl.setAttribute('aria-hidden', 'false');
  }));

  escListener = (e) => {
    if (e.key === 'Escape' && !confirmEl && !document.querySelector('.whats-new-overlay.is-open')) closeSettings();
  };
  document.addEventListener('keydown', escListener);
  themeListener = () => { prefs.theme = getCurrentTheme(); };
  bus.addEventListener('themeChanged', themeListener);
}