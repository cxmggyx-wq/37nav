import { Prefs, Store } from './storage.js';
import { generateId, sanitizeUrl, isValidUrl, safeInject } from './utils.js';
import { toast } from './toast.js';
import { bus } from './event-bus.js';
import { discoverAllCandidatesForPicker, clampFormTitle, getTwoGraphemes, fallbackTitleFromUrl } from './site-meta.js';
import { getOriginCacheKey, getCustomIconCacheKey, scheduleOrphanCleanup } from './icon-cache.js';
import {
  ICON_STORE as ICON_STORE_PRESETS,
  resolveBrandStyle,
  renderCandidateGrid,
  el,
  loadIconPaths,
  createDrawerController,
  createContextMenuController,
  renderSmartIcon,
} from './ui-shared.js';
const DEFAULT_DOCK_KEYS = ['github', 'chatgpt', 'bilibili', 'gmail', 'notion', 'youtube'];
const SOLID_COLORS = ['#38bdf8', '#818cf8', '#a78bfa', '#f472b6', '#fb7185', '#fb923c', '#facc15', '#34d399', '#2dd4bf', '#64748b'];
const PLUS_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`;
let iconPathsMap = {};
let dockItems = [];
let dockConfig = { ...Prefs.defaults.dockConfig };
let isMinimalMode = false;
let isBatchDelete = false;
let dragSourceId = null;
let undoSnapshot = null;
let undoTimer = 0;
let autoHideTimer = 0;
let rootEl = null;
let barEl = null;
let stripEl = null;
let hotspotEl = null;
let tooltipEl = null;
let folderPopupEl = null;
let openFolderId = null;
let batchDoneBtnEl = null;
let undoToastEl = null;
const ctxMenu = createContextMenuController();
const drawer = createDrawerController(() => ctxMenu.close());
function createDefaultItems() {
  return DEFAULT_DOCK_KEYS.map((key) => {
    const preset = ICON_STORE_PRESETS.find((p) => p.key === key);
    if (!preset) return null;
    return {
      id: generateId(),
      type: 'link',
      title: preset.title,
      url: preset.url,
      iconType: preset.faviconOnly ? 'favicon' : 'preset',
      iconKey: preset.key,
    };
  }).filter(Boolean);
}
function sortDockItems() {
  const pinned = [];
  const unpinned = [];
  dockItems.forEach((item, idx) => {
    const entry = { item, idx };
    if (item.pinned) pinned.push(entry);
    else unpinned.push(entry);
  });
  unpinned.sort((a, b) => {
    const diff = (Number(b.item.clicks) || 0) - (Number(a.item.clicks) || 0);
    return diff !== 0 ? diff : a.idx - b.idx;
  });
  dockItems = [...pinned.map((e) => e.item), ...unpinned.map((e) => e.item)];
}
async function persistItems() {
  sortDockItems();
  await Store.setDockItems(dockItems);
}
function showUndoToast(label, snapshot) {
  clearTimeout(undoTimer);
  undoToastEl?.remove();
  undoSnapshot = snapshot;
  undoToastEl = el('div', { class: 'rb-undo-toast' },
    el('span', { text: label }),
    el('button', {
      type: 'button',
      class: 'rb-undo-btn',
      text: '撤销',
      onClick: async () => {
        if (undoSnapshot) {
          dockItems = JSON.parse(undoSnapshot);
          undoSnapshot = null;
          await persistItems();
          closeFolderPopup();
          renderDockItems();
        }
        undoToastEl?.remove();
        undoToastEl = null;
      },
    })
  );
  document.body.appendChild(undoToastEl);
  undoTimer = window.setTimeout(() => { undoToastEl?.remove(); undoToastEl = null; undoSnapshot = null; }, 6000);
}
function isCacheKeyUsedInDock(targetKey) {
  const flat = dockItems.flatMap((it) => (it.type === 'folder' ? (it.items || []) : [it]));
  return flat.some((it) => (it.customIcon ? getCustomIconCacheKey(it.customIcon) : getOriginCacheKey(it.url)) === targetKey);
}
function renderDockLetterFallback(container, item, bg, fg, mini) {
  container.textContent = '';
  container.classList.remove('icon-contrast-light', 'icon-contrast-dark');
  container.appendChild(el('div', {
    class: 'rb-dock-color-tile',
    style: { background: bg, color: fg, ...(mini ? { fontSize: '0.46rem' } : {}) },
    text: getTwoGraphemes(item.title || fallbackTitleFromUrl(item.url)),
  }));
}
function renderLinkIconInto(container, item, mini = false) {
  const { bg, fg } = resolveBrandStyle(item);
  renderSmartIcon({
    container,
    item,
    iconPathsMap,
    bgVar: '--dock-tile-bg',
    bg,
    fg,
    renderFallback: () => renderDockLetterFallback(container, item, bg, fg, mini),
  });
}
function hideTooltip() {
  tooltipEl?.classList.remove('is-visible');
}
function showTooltipFor(tileEl, text) {
  if (!tooltipEl || !tileEl || !text) return;
  const rect = tileEl.getBoundingClientRect();
  tooltipEl.textContent = text;
  const maxScale = dockConfig.waveEnabled !== false ? (1 + (Number(dockConfig.waveScale) || 40) / 100) : 1;
  tooltipEl.style.left = `${rect.left + rect.width / 2}px`;
  tooltipEl.style.top = `${rect.bottom - 42 * maxScale - 2}px`;
  tooltipEl.classList.add('is-visible');
}
function resetWaveEffect() {
  if (!stripEl) return;
  stripEl.querySelectorAll('.rb-dock-slot').forEach((slot) => {
    slot.style.marginLeft = '';
    slot.style.marginRight = '';
  });
  stripEl.querySelectorAll('.rb-dock-item').forEach((el) => {
    el.style.transform = '';
  });
  hideTooltip();
}
function applyWaveAtClientX(clientX) {
  if (!stripEl || !dockConfig.waveEnabled || isBatchDelete || dragSourceId) return;
  const slots = [...stripEl.querySelectorAll('.rb-dock-slot')];
  const maxBoost = Math.max(0.08, (Number(dockConfig.waveScale) || 50) / 100);
  const influenceRadius = 128;
  let closestTile = null;
  let closestDist = Infinity;
  slots.forEach((slot) => {
    const tile = slot.querySelector('.rb-dock-item');
    if (!tile) return;
    const rect = slot.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const dist = Math.abs(clientX - centerX);
    if (dist < closestDist) {
      closestDist = dist;
      closestTile = tile;
    }
    if (dist < influenceRadius) {
      const ratio = Math.cos((dist / influenceRadius) * (Math.PI / 2));
      const scale = 1 + maxBoost * ratio * ratio;
      const delta = 42 * (scale - 1);
      tile.style.transform = `scale(${scale.toFixed(4)})`;
      slot.style.marginLeft = `${(8 + delta / 2).toFixed(2)}px`;
      slot.style.marginRight = `${(8 + delta / 2).toFixed(2)}px`;
    } else {
      tile.style.transform = '';
      slot.style.marginLeft = '';
      slot.style.marginRight = '';
    }
  });
  if (closestTile && closestDist < 38) {
    showTooltipFor(closestTile, closestTile.dataset.tooltip || '');
  } else {
    hideTooltip();
  }
}
function applyConfigStyles() {
  if (!rootEl || !barEl || !hotspotEl) return;
  rootEl.style.setProperty('--rb-dock-max-w', `${dockConfig.maxWidth}vw`);
  rootEl.style.setProperty('--rb-dock-radius', `${dockConfig.borderRadius}px`);
  rootEl.style.setProperty('--rb-dock-whole-opacity', String((dockConfig.wholeOpacity ?? 100) / 100));
  rootEl.style.setProperty('--rb-dock-bg-opacity', String((dockConfig.bgOpacity ?? 60) / 100));
  rootEl.style.setProperty('--rb-dock-blur', `${dockConfig.bgBlur ?? 8}px`);
  const hasReflect = Boolean(dockConfig.reflection);
  rootEl.classList.toggle('has-reflection', hasReflect);
  rootEl.classList.toggle('is-adaptive-tint', dockConfig.adaptiveTint !== false);
  rootEl.classList.toggle('is-autohide', Boolean(dockConfig.autoHide));
  hotspotEl.classList.toggle('is-enabled', Boolean(dockConfig.autoHide));
  stripEl?.querySelectorAll('.rb-dock-item').forEach((el) => {
    el.classList.toggle('dock-reflect', hasReflect);
  });
  barEl.classList.toggle('no-bg', dockConfig.bgEnabled === false);
  barEl.classList.toggle('no-border', dockConfig.borderEnabled === false);
  const vis = dockConfig.minimalVisibility || 'both';
  const hiddenByMode =
    !dockConfig.enabled ||
    vis === 'hidden' ||
    (vis === 'normal' && isMinimalMode) ||
    (vis === 'minimal' && !isMinimalMode);
  rootEl.classList.toggle('is-hidden-mode', hiddenByMode);
  document.body.classList.toggle('minimal-mode', isMinimalMode);
}
function openContextMenu(e, item) {
  e.preventDefault();
  e.stopPropagation();
  hideTooltip();
  const menu = ctxMenu.create();
  const addAction = (label, fn, danger = false) => ctxMenu.addBtn(menu, label, fn, danger);
  const addSep = () => ctxMenu.addSep(menu);
  addAction(item.pinned ? '取消固定' : '📌 固定在最前', async () => {
    item.pinned = !item.pinned;
    await persistItems();
    renderDockItems();
    toast.success(item.pinned ? `已固定「${item.title}」` : `已取消固定「${item.title}」`);
  });
  if (item.type === 'folder') {
    const count = item.items?.length || 0;
    addAction(`打开所有 (${count})`, () => (item.items || []).forEach((c) => window.open(c.url, '_blank', 'noopener')));
    addAction('释放文件夹', async () => {
      const snap = JSON.stringify(dockItems);
      const idx = dockItems.findIndex((x) => x.id === item.id);
      if (idx >= 0) {
        dockItems.splice(idx, 1, ...(item.items || []));
        await persistItems();
        closeFolderPopup();
        renderDockItems();
        showUndoToast('已释放文件夹', snap);
      }
    });
    addAction('重命名', () => openFolderPopup(item.id, true));
    addSep();
    addAction('批量删除', enterBatchDelete);
    addAction('删除文件夹', async () => {
      const snap = JSON.stringify(dockItems);
      dockItems = dockItems.filter((x) => x.id !== item.id);
      await persistItems();
      closeFolderPopup();
      renderDockItems();
      showUndoToast(`已删除「${item.title}」`, snap);
    }, true);
  } else {
    addAction('编辑', () => openAddOrEditDrawer(item));
    addAction('在新标签页打开', async () => {
      item.clicks = (Number(item.clicks) || 0) + 1;
      await persistItems();
      renderDockItems();
      window.open(item.url, '_blank', 'noopener');
    });
    addAction('克隆', async () => {
      const idx = dockItems.findIndex((x) => x.id === item.id);
      dockItems.splice(idx + 1, 0, { ...item, id: generateId() });
      await persistItems();
      renderDockItems();
    });
    addSep();
    addAction('批量删除', enterBatchDelete);
    addAction('删除', async () => {
      const snap = JSON.stringify(dockItems);
      const delKey = item.customIcon ? getCustomIconCacheKey(item.customIcon) : getOriginCacheKey(item.url);
      dockItems = dockItems.filter((x) => x.id !== item.id);
      await persistItems();
      renderDockItems();
      if (delKey) scheduleOrphanCleanup(delKey, isCacheKeyUsedInDock, 5000);
      showUndoToast(`已删除「${item.title}」`, snap);
    }, true);
  }
  ctxMenu.position(menu, e.clientX, Math.max(10, e.clientY - 206));
}
function enterBatchDelete() {
  isBatchDelete = true;
  rootEl?.classList.add('is-batch-delete');
  resetWaveEffect();
  renderDockItems();
  batchDoneBtnEl?.remove();
  batchDoneBtnEl = document.createElement('button');
  batchDoneBtnEl.type = 'button';
  batchDoneBtnEl.className = 'rb-batch-done-btn';
  batchDoneBtnEl.textContent = '完成批量删除';
  batchDoneBtnEl.onclick = exitBatchDelete;
  document.body.appendChild(batchDoneBtnEl);
}
function exitBatchDelete() {
  isBatchDelete = false;
  rootEl?.classList.remove('is-batch-delete');
  batchDoneBtnEl?.remove();
  batchDoneBtnEl = null;
  renderDockItems();
}
function closeFolderPopup() {
  folderPopupEl?.remove();
  folderPopupEl = null;
  openFolderId = null;
}
function openFolderPopup(folderId, focusTitle = false) {
  const folder = dockItems.find((x) => x.id === folderId && x.type === 'folder');
  if (!folder) return;
  closeFolderPopup();
  openFolderId = folderId;
  const popup = document.createElement('div');
  popup.className = 'rb-folder-popup';
  const head = document.createElement('div');
  head.className = 'rb-folder-head';
  const titleInput = document.createElement('input');
  titleInput.type = 'text';
  titleInput.className = 'rb-folder-title-input';
  titleInput.value = folder.title || '文件夹';
  titleInput.onchange = async () => {
    folder.title = titleInput.value.trim() || '文件夹';
    await persistItems();
    renderDockItems();
  };
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'rb-drawer-close';
  closeBtn.textContent = '✕';
  closeBtn.onclick = closeFolderPopup;
  head.append(titleInput, closeBtn);
  const grid = document.createElement('div');
  grid.className = 'rb-folder-items';
  (folder.items || []).forEach((child) => {
    const card = document.createElement('div');
    card.className = 'rb-folder-child';
    card.onclick = () => { window.location.href = child.url; };
    const iconWrap = document.createElement('div');
    iconWrap.className = 'rb-folder-child-icon';
    renderLinkIconInto(iconWrap, child);
    const label = document.createElement('span');
    label.className = 'rb-folder-child-label';
    label.textContent = child.title;
    const ejectBtn = document.createElement('button');
    ejectBtn.type = 'button';
    ejectBtn.className = 'rb-folder-eject';
    ejectBtn.textContent = '↗';
    ejectBtn.title = '移回 Dock 栏';
    ejectBtn.onclick = async (ev) => {
      ev.stopPropagation();
      folder.items = (folder.items || []).filter((c) => c.id !== child.id);
      const fIdx = dockItems.findIndex((x) => x.id === folder.id);
      dockItems.splice(fIdx + 1, 0, child);
      if (folder.items.length === 1) {
        dockItems.splice(fIdx, 1, folder.items[0]);
        closeFolderPopup();
      } else if (folder.items.length === 0) {
        dockItems.splice(fIdx, 1);
        closeFolderPopup();
      } else {
        openFolderPopup(folder.id);
      }
      await persistItems();
      renderDockItems();
    };
    card.append(iconWrap, label, ejectBtn);
    grid.appendChild(card);
  });
  popup.append(head, grid);
  document.body.appendChild(popup);
  folderPopupEl = popup;
  if (focusTitle) {
    titleInput.focus();
    titleInput.select();
  }
}
function openAddOrEditDrawer(editingItem = null) {
  const isEdit = Boolean(editingItem);
  const body = drawer.open(isEdit ? '编辑 Dock 图标' : '添加 Dock 图标');
  let activeTab = isEdit ? 'custom' : 'store';
  const tabsRow = document.createElement('div');
  tabsRow.className = 'rb-drawer-tabs';
  const content = document.createElement('div');
  content.style.display = 'flex';
  content.style.flexDirection = 'column';
  content.style.gap = '10px';
  const renderTab = () => {
    tabsRow.textContent = '';
    content.textContent = '';
    if (!isEdit) {
      [
        ['store', '图标商店'],
        ['custom', '图标自定义'],
      ].forEach(([id, label]) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `rb-drawer-tab${activeTab === id ? ' is-active' : ''}`;
        btn.textContent = label;
        btn.onclick = () => { activeTab = id; renderTab(); };
        tabsRow.appendChild(btn);
      });
    }
    if (activeTab === 'store') {
      const searchInput = document.createElement('input');
      searchInput.type = 'text';
      searchInput.className = 'rb-field-input';
      searchInput.placeholder = '搜索常用站点...';
      const grid = document.createElement('div');
      grid.className = 'rb-store-grid';
      const renderStoreGrid = (filter = '') => {
        grid.textContent = '';
        const q = filter.trim().toLowerCase();
        ICON_STORE_PRESETS
          .filter((p) => !q || p.title.toLowerCase().includes(q) || p.url.toLowerCase().includes(q))
          .forEach((preset) => {
            const card = document.createElement('button');
            card.type = 'button';
            card.className = 'rb-store-card';
            const iconBox = document.createElement('div');
            iconBox.style.width = '24px';
            iconBox.style.height = '24px';
            iconBox.style.display = 'flex';
            iconBox.style.alignItems = 'center';
            iconBox.style.justifyContent = 'center';
            renderLinkIconInto(iconBox, {
              title: preset.title,
              url: preset.url,
              iconType: preset.faviconOnly ? 'favicon' : 'preset',
              iconKey: preset.key,
            });
            const lbl = document.createElement('span');
            lbl.textContent = preset.title;
            card.append(iconBox, lbl);
            card.onclick = async () => {
              dockItems.push({
                id: generateId(),
                type: 'link',
                title: preset.title,
                url: preset.url,
                iconType: preset.faviconOnly ? 'favicon' : 'preset',
                iconKey: preset.key,
              });
              await persistItems();
              renderDockItems();
              toast.success(`已添加 ${preset.title}`);
            };
            grid.appendChild(card);
          });
      };
      searchInput.oninput = () => renderStoreGrid(searchInput.value);
      renderStoreGrid();
      content.append(searchInput, grid);
      return;
    }
    const urlRow = document.createElement('div');
    urlRow.className = 'site-meta-url-row';
    const urlInput = document.createElement('input');
    urlInput.type = 'text';
    urlInput.className = 'rb-field-input';
    urlInput.placeholder = '网址，例如 https://github.com';
    urlInput.value = editingItem?.url || '';
    const smartBtn = document.createElement('button');
    smartBtn.type = 'button';
    smartBtn.className = 'site-meta-fetch-btn';
    smartBtn.textContent = '✨ 识别';
    urlRow.append(urlInput, smartBtn);
    const titleInput = document.createElement('input');
    titleInput.type = 'text';
    titleInput.className = 'rb-field-input';
    titleInput.maxLength = 64;
    titleInput.placeholder = '名称（留空自动智能识别）';
    titleInput.value = editingItem?.title || '';
    let userEditedTitle = Boolean(editingItem?.title);
    let iconMode = editingItem?.iconType === 'color'
      ? 'color'
      : editingItem?.iconType === 'custom'
        ? 'custom'
        : 'favicon';
    let selectedColor = editingItem?.colorBg || SOLID_COLORS[0];
    let uploadedDataUrl = editingItem?.customIcon || '';
    let discoveredCandidates = [];
    let fetchTimer = 0;
    const candidatesBox = document.createElement('div');
    candidatesBox.className = 'site-meta-candidates';
    const renderCandidates = () => renderCandidateGrid(
      candidatesBox,
      discoveredCandidates,
      iconMode === 'custom' ? uploadedDataUrl : '',
      (cand) => {
        iconMode = 'custom';
        uploadedDataUrl = cand.sourceUrl;
        renderModeControls();
        renderCandidates();
      }
    );
    const runDockDiscover = async () => {
      const safe = sanitizeUrl(urlInput.value);
      if (!isValidUrl(safe)) return;
      smartBtn.disabled = true;
      smartBtn.textContent = '识别中…';
      try {
        const { title, candidates } = await discoverAllCandidatesForPicker(safe);
        if (!userEditedTitle && title) titleInput.value = clampFormTitle(title);
        discoveredCandidates = candidates;
        if (candidates.length > 0 && iconMode === 'favicon' && !uploadedDataUrl) {
          iconMode = 'custom';
          uploadedDataUrl = candidates[0].sourceUrl;
          renderModeControls();
        } else if (candidates.length === 0 && !editingItem) {
          iconMode = 'color';
          renderModeControls();
        }
        renderCandidates();
      } catch { /* ignore */ } finally {
        smartBtn.disabled = false;
        smartBtn.textContent = '✨ 识别';
      }
    };
    smartBtn.onclick = runDockDiscover;
    titleInput.addEventListener('input', () => { userEditedTitle = titleInput.value.trim().length > 0; });
    urlInput.addEventListener('input', () => {
      clearTimeout(fetchTimer);
      if (!isEdit) {
        fetchTimer = window.setTimeout(() => {
          const safe = sanitizeUrl(urlInput.value);
          if (isValidUrl(safe)) runDockDiscover();
        }, 650);
      }
    });
    const modeRow = document.createElement('div');
    modeRow.className = 'rb-mode-pills';
    const extraArea = document.createElement('div');
    extraArea.style.display = 'flex';
    extraArea.style.flexDirection = 'column';
    extraArea.style.gap = '8px';
    const renderModeControls = () => {
      modeRow.textContent = '';
      extraArea.textContent = '';
      [
        ['favicon', '抓取图标'],
        ['color', '纯色文字'],
        ['custom', '上传图标'],
      ].forEach(([m, label]) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `rb-mode-pill${iconMode === m ? ' is-active' : ''}`;
        b.textContent = label;
        b.onclick = () => { iconMode = m; renderModeControls(); };
        modeRow.appendChild(b);
      });
      if (iconMode === 'color') {
        const swatches = document.createElement('div');
        swatches.className = 'rb-color-swatches';
        SOLID_COLORS.forEach((hex) => {
          const dot = document.createElement('button');
          dot.type = 'button';
          dot.className = `rb-color-swatch${selectedColor === hex ? ' is-active' : ''}`;
          dot.style.background = hex;
          dot.onclick = () => { selectedColor = hex; renderModeControls(); };
          swatches.appendChild(dot);
        });
        extraArea.appendChild(swatches);
      } else if (iconMode === 'custom') {
        const fileInput = document.createElement('input');
        fileInput.type = 'file';
        fileInput.accept = 'image/*';
        fileInput.className = 'rb-field-input';
        fileInput.onchange = () => {
          const file = fileInput.files?.[0];
          if (!file) return;
          const reader = new FileReader();
          reader.onload = () => { uploadedDataUrl = String(reader.result || ''); };
          reader.readAsDataURL(file);
        };
        extraArea.appendChild(fileInput);
      }
    };
    renderModeControls();
    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'rb-primary-btn';
    saveBtn.textContent = isEdit ? '保存修改' : '添加到 Dock 栏';
    saveBtn.onclick = async () => {
      const safe = sanitizeUrl(urlInput.value);
      if (!isValidUrl(safe)) {
        toast.error('请输入有效的网址');
        return;
      }
      const cleanTitle = clampFormTitle(titleInput.value.trim() || fallbackTitleFromUrl(safe) || 'Site');
      const payload = {
        id: editingItem?.id || generateId(),
        type: 'link',
        title: cleanTitle,
        url: safe,
        iconType: iconMode,
        colorBg: iconMode === 'color' ? selectedColor : undefined,
        customIcon: iconMode === 'custom' ? uploadedDataUrl : undefined,
      };
      if (isEdit) {
        const idx = dockItems.findIndex((x) => x.id === editingItem.id);
        if (idx >= 0) dockItems[idx] = payload;
      } else {
        dockItems.push(payload);
      }
      await persistItems();
      renderDockItems();
      drawer.close();
      toast.success(isEdit ? '已更新图标' : `已添加 ${cleanTitle}`);
    };
    content.append(urlRow, titleInput, candidatesBox, modeRow, extraArea, saveBtn);
  };
  if (!isEdit) body.appendChild(tabsRow);
  body.appendChild(content);
  renderTab();
}
function clearDragHighlights() {
  stripEl?.querySelectorAll('.rb-dock-slot').forEach((el) => {
    el.classList.remove('is-drop-before', 'is-drop-after');
  });
  stripEl?.querySelectorAll('.rb-dock-item').forEach((el) => {
    el.classList.remove('is-merge-target', 'is-dragging');
  });
}
function renderDockItems() {
  if (!stripEl) return;
  stripEl.textContent = '';
  const hasReflect = Boolean(dockConfig.reflection);
  dockItems.forEach((item) => {
    const slot = document.createElement('div');
    slot.className = 'rb-dock-slot';
    const tile = document.createElement('div');
    tile.className = `rb-dock-item${hasReflect ? ' dock-reflect' : ''}${item.pinned ? ' is-pinned' : ''}`;
    tile.dataset.id = item.id;
    tile.dataset.tooltip = item.pinned ? `${item.title} · 已固定` : item.title;
    tile.draggable = !isBatchDelete;
    if (item.type === 'folder') {
      tile.classList.add('is-folder');
      const grid = document.createElement('div');
      grid.className = 'rb-dock-folder-grid';
      (item.items || []).slice(0, 9).forEach((child) => {
        const mini = document.createElement('div');
        mini.className = 'rb-dock-folder-mini';
        renderLinkIconInto(mini, child, true);
        grid.appendChild(mini);
      });
      tile.appendChild(grid);
    } else {
      renderLinkIconInto(tile, item);
    }
    if (isBatchDelete) {
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'rb-dock-del-badge';
      del.textContent = '×';
      del.onclick = async (e) => {
        e.stopPropagation();
        dockItems = dockItems.filter((x) => x.id !== item.id);
        await persistItems();
        renderDockItems();
      };
      tile.appendChild(del);
    }
    if (item.pinned && !isBatchDelete) {
      const pinBadge = document.createElement('span');
      pinBadge.className = 'rb-dock-pin-badge';
      pinBadge.title = '已固定在最前';
      tile.appendChild(pinBadge);
    }
    tile.addEventListener('click', async () => {
      if (isBatchDelete) return;
      item.clicks = (Number(item.clicks) || 0) + 1;
      await persistItems();
      renderDockItems();
      if (item.type === 'folder') {
        if (openFolderId === item.id) closeFolderPopup();
        else openFolderPopup(item.id);
      } else {
        window.location.href = item.url;
      }
    });
    tile.addEventListener('contextmenu', (e) => openContextMenu(e, item));
    tile.addEventListener('dragstart', (e) => {
      dragSourceId = item.id;
      resetWaveEffect();
      tile.classList.add('is-dragging');
      e.dataTransfer?.setData('text/plain', item.id);
    });
    slot.addEventListener('dragover', (e) => {
      if (!dragSourceId || dragSourceId === item.id) return;
      e.preventDefault();
      clearDragHighlights();
      const rect = tile.getBoundingClientRect();
      const relX = (e.clientX - rect.left) / rect.width;
      const srcItem = dockItems.find((x) => x.id === dragSourceId);
      const canMerge = srcItem?.type === 'link';
      if (canMerge && relX > 0.28 && relX < 0.72) {
        tile.classList.add('is-merge-target');
      } else if (relX <= 0.5) {
        slot.classList.add('is-drop-before');
      } else {
        slot.classList.add('is-drop-after');
      }
    });
    slot.addEventListener('drop', async (e) => {
      e.preventDefault();
      if (!dragSourceId || dragSourceId === item.id) {
        clearDragHighlights();
        return;
      }
      const srcIndex = dockItems.findIndex((x) => x.id === dragSourceId);
      const tgtIndex = dockItems.findIndex((x) => x.id === item.id);
      if (srcIndex < 0 || tgtIndex < 0) return;
      const isMerge = tile.classList.contains('is-merge-target');
      const isAfter = slot.classList.contains('is-drop-after');
      clearDragHighlights();
      const snap = JSON.stringify(dockItems);
      const [moved] = dockItems.splice(srcIndex, 1);
      const adjustedTgt = dockItems.findIndex((x) => x.id === item.id);
      if (isMerge && moved.type === 'link') {
        const target = dockItems[adjustedTgt];
        if (target.type === 'folder') {
          target.items = [...(target.items || []), moved];
          await persistItems();
          renderDockItems();
          openFolderPopup(target.id);
          showUndoToast(`已移入「${target.title}」`, snap);
        } else {
          const newFolder = {
            id: generateId(),
            type: 'folder',
            title: '文件夹',
            items: [target, moved],
          };
          dockItems.splice(adjustedTgt, 1, newFolder);
          await persistItems();
          renderDockItems();
          openFolderPopup(newFolder.id);
          showUndoToast('已合并为文件夹', snap);
        }
      } else {
        const insertAt = isAfter ? adjustedTgt + 1 : adjustedTgt;
        dockItems.splice(insertAt, 0, moved);
        await persistItems();
        renderDockItems();
      }
      dragSourceId = null;
    });
    tile.addEventListener('dragend', () => {
      dragSourceId = null;
      clearDragHighlights();
    });
    slot.appendChild(tile);
    stripEl.appendChild(slot);
  });
  const addSlot = document.createElement('div');
  addSlot.className = 'rb-dock-slot';
  const addTile = document.createElement('button');
  addTile.type = 'button';
  addTile.className = `rb-dock-item rb-dock-add-btn${hasReflect ? ' dock-reflect' : ''}`;
  addTile.dataset.tooltip = '添加图标';
  safeInject(addTile, PLUS_SVG);
  addTile.onclick = () => openAddOrEditDrawer(null);
  addSlot.appendChild(addTile);
  stripEl.appendChild(addSlot);
}
export async function initRainbowDock() {
  iconPathsMap = await loadIconPaths();
  const [savedConfig, savedMinimal, storedItems] = await Promise.all([
    Prefs.get('dockConfig'),
    Prefs.get('minimalMode'),
    Store.getDockItems(),
  ]);
  dockConfig = { ...Prefs.defaults.dockConfig, ...(savedConfig || {}) };
  isMinimalMode = Boolean(savedMinimal);
  if (Array.isArray(storedItems) && storedItems.length > 0) {
    dockItems = storedItems;
    sortDockItems();
  } else {
    dockItems = createDefaultItems();
    if (dockItems[0]) dockItems[0].pinned = true;
    if (dockItems[1]) dockItems[1].pinned = true;
    await persistItems();
  }
  document.body.classList.add('rainbow-dock-active');
  hotspotEl = document.createElement('div');
  hotspotEl.className = 'rb-dock-hotspot';
  rootEl = document.createElement('div');
  rootEl.id = 'rainbow-dock-root';
  rootEl.className = 'rb-dock-root';
  barEl = document.createElement('div');
  barEl.className = 'rb-dock-bar';
  const clipEl = document.createElement('div');
  clipEl.className = 'rb-dock-clip';
  stripEl = document.createElement('div');
  stripEl.className = 'rb-dock-strip';
  let trackOffset = 0;
  clipEl.addEventListener('wheel', (e) => {
    const maxScroll = Math.max(0, stripEl.scrollWidth - clipEl.clientWidth);
    if (maxScroll <= 0) {
      if (trackOffset !== 0) {
        trackOffset = 0;
        stripEl.style.transform = 'translateX(0px)';
      }
      return;
    }
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      e.preventDefault();
      trackOffset = Math.max(0, Math.min(maxScroll, trackOffset + e.deltaY));
      stripEl.style.transform = `translateX(-${trackOffset}px)`;
    }
  }, { passive: false });
  stripEl.addEventListener('mousemove', (e) => applyWaveAtClientX(e.clientX));
  stripEl.addEventListener('mouseleave', resetWaveEffect);
  clipEl.appendChild(stripEl);
  barEl.append(clipEl);
  rootEl.appendChild(barEl);
  tooltipEl = document.createElement('div');
  tooltipEl.className = 'rb-dock-tooltip';
  const revealDock = () => {
    clearTimeout(autoHideTimer);
    rootEl.classList.add('is-revealed');
  };
  const scheduleHideDock = () => {
    clearTimeout(autoHideTimer);
    autoHideTimer = window.setTimeout(() => {
      if (!openFolderId && !drawer.isOpen()) {
        rootEl.classList.remove('is-revealed');
      }
    }, 350);
  };
  hotspotEl.addEventListener('mouseenter', revealDock);
  rootEl.addEventListener('mouseenter', revealDock);
  rootEl.addEventListener('mouseleave', scheduleHideDock);
  document.body.append(hotspotEl, rootEl, tooltipEl);
  renderDockItems();
  applyConfigStyles();
  document.addEventListener('click', (e) => {
    if (!ctxMenu.contains(e.target)) ctxMenu.close();
    if (folderPopupEl && !folderPopupEl.contains(e.target) && !rootEl.contains(e.target)) {
      closeFolderPopup();
    }
  });
  document.addEventListener('keydown', async (e) => {
    if (e.key === 'Escape') {
      ctxMenu.close();
      closeFolderPopup();
      drawer.close();
      if (isBatchDelete) exitBatchDelete();
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
      e.preventDefault();
      isMinimalMode = !isMinimalMode;
      await Prefs.set('minimalMode', isMinimalMode);
      applyConfigStyles();
      toast.info(isMinimalMode ? '已开启极简模式 (Ctrl+D 退出)' : '已退出极简模式');
    }
  });
  Prefs.onChange((changes) => {
    if ('dockConfig' in changes && changes.dockConfig) {
      dockConfig = { ...Prefs.defaults.dockConfig, ...changes.dockConfig };
      applyConfigStyles();
      renderDockItems();
    }
    if ('minimalMode' in changes) {
      isMinimalMode = Boolean(changes.minimalMode);
      applyConfigStyles();
    }
  });
  bus.addEventListener('dock:resetClicks', async () => {
    dockItems.forEach((it) => { it.clicks = 0; });
    await persistItems();
    renderDockItems();
    toast.success('已重置 Dock 点击排序');
  });
}
