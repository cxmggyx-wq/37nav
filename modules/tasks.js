// 37°NAV — 升级版待办清单（三色优先级、筛选胶囊、双击编辑、拖拽排序、撤销栏与角标）
import { DOM } from './dom.js';
import { Store } from './storage.js';
import { generateId } from './utils.js';
import { toast } from './toast.js';
import { el } from './ui-shared.js';
import { launchConfetti } from './confetti.js';

const PRIORITIES = [
  { id: 'normal', label: '普通' },
  { id: 'medium', label: '中优' },
  { id: 'high',   label: '高优' },
];
const FILTERS = [
  { id: 'all',    label: '全部' },
  { id: 'active', label: '进行中' },
  { id: 'done',   label: '已完成' },
];

let tasks = [];
let selectedPriority = 'normal';
let activeFilter = 'all';
let editingId = null;
let dragSrcId = null;
let undoSnapshot = null;
let undoTimer = 0;
let isOpen = false;

let panelEl = null;
let listEl = null;
let filterBarEl = null;
let progressFillEl = null;
let progressMetaEl = null;
let progressPctEl = null;
let inputEl = null;
let priorityBtnEl = null;
let undoBarEl = null;
let btnBadgeEl = null;

const nextPriority = (cur) => PRIORITIES[(PRIORITIES.findIndex((p) => p.id === cur) + 1) % PRIORITIES.length].id;
const prioLabel = (id) => PRIORITIES.find((p) => p.id === id)?.label || '普通';

async function saveTasks() {
  await Store.setTasks(tasks);
}

function updateLauncherBadge() {
  const btn = DOM.tasksBtn;
  if (!btn) return;
  if (!btnBadgeEl) {
    btnBadgeEl = el('span', { class: 'tasks-btn-badge', hidden: true });
    btn.appendChild(btnBadgeEl);
  }
  const activeCount = tasks.filter((t) => !t.completed).length;
  btnBadgeEl.hidden = activeCount === 0;
  btnBadgeEl.textContent = activeCount > 99 ? '99+' : String(activeCount);
}

function showUndo(message, snapshotJson) {
  clearTimeout(undoTimer);
  undoSnapshot = snapshotJson;
  if (!undoBarEl) return;
  undoBarEl.textContent = '';
  undoBarEl.hidden = false;
  undoBarEl.append(
    el('span', { class: 'tasks-undo-msg', text: message }),
    el('button', {
      type: 'button',
      class: 'tasks-undo-btn',
      text: '撤销',
      onClick: async () => {
        if (!undoSnapshot) return;
        tasks = JSON.parse(undoSnapshot);
        undoSnapshot = null;
        clearTimeout(undoTimer);
        undoBarEl.hidden = true;
        await saveTasks();
        renderAll();
        toast.success('已撤销操作');
      },
    })
  );
  undoTimer = window.setTimeout(() => {
    undoSnapshot = null;
    if (undoBarEl) undoBarEl.hidden = true;
  }, 5500);
}

function renderFilters() {
  if (!filterBarEl) return;
  filterBarEl.textContent = '';
  const total = tasks.length;
  const doneCount = tasks.filter((t) => t.completed).length;
  const activeCount = total - doneCount;
  const counts = { all: total, active: activeCount, done: doneCount };

  FILTERS.forEach((f) => {
    filterBarEl.appendChild(el('button', {
      type: 'button',
      class: `tasks-filter-pill${activeFilter === f.id ? ' is-active' : ''}`,
      onClick: () => { activeFilter = f.id; renderAll(); },
    },
      el('span', { text: f.label }),
      el('span', { class: 'tasks-filter-num', text: String(counts[f.id]) })
    ));
  });
}

function updateProgress() {
  const total = tasks.length;
  const done = tasks.filter((t) => t.completed).length;
  const remain = total - done;
  const pct = total ? Math.round((done / total) * 100) : 0;
  if (progressMetaEl) progressMetaEl.textContent = total ? `剩余 ${remain} 项 · 已完成 ${done}/${total}` : '今天还没有待办任务';
  if (progressPctEl) progressPctEl.textContent = `${pct}%`;
  if (progressFillEl) progressFillEl.style.width = `${pct}%`;
  updateLauncherBadge();
}

function renderList() {
  if (!listEl) return;
  listEl.textContent = '';
  updateProgress();
  renderFilters();

  const filtered = tasks.filter((t) => {
    if (activeFilter === 'active') return !t.completed;
    if (activeFilter === 'done') return t.completed;
    return true;
  });

  if (!filtered.length) {
    const emptyText = activeFilter === 'done'
      ? '还没有已完成的待办'
      : activeFilter === 'active'
        ? '太棒了，所有待办都已完成！'
        : '暂无待办，在上方输入按回车添加';
    listEl.appendChild(el('div', { class: 'tasks-empty', text: emptyText }));
    return;
  }

  filtered.forEach((item) => {
    const prio = item.priority || 'normal';
    const isEditing = editingId === item.id;

    let contentNode;
    if (isEditing) {
      const editInput = el('input', {
        type: 'text',
        class: 'task-inline-input',
        value: item.text,
        maxLength: 140,
      });
      const commit = async () => {
        const val = editInput.value.trim();
        editingId = null;
        if (val && val !== item.text) {
          item.text = val;
          await saveTasks();
        }
        renderAll();
      };
      editInput.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key === 'Enter') { e.preventDefault(); commit(); }
        else if (e.key === 'Escape') { editingId = null; renderAll(); }
      });
      editInput.addEventListener('blur', commit);
      contentNode = editInput;
      requestAnimationFrame(() => { editInput.focus(); editInput.select(); });
    } else {
      contentNode = el('span', {
        class: 'task-text',
        text: item.text,
        title: '双击编辑内容',
        onDblclick: () => { editingId = item.id; renderAll(); },
      });
    }

    const row = el('div', {
      class: `task-item prio-${prio}${item.completed ? ' is-done' : ''}`,
      draggable: !isEditing,
    },
      el('span', { class: 'task-prio-bar', 'aria-hidden': 'true' }),
      el('button', {
        type: 'button',
        class: `task-check${item.completed ? ' is-checked' : ''}`,
        'aria-label': item.completed ? '标记未完成' : '标记完成',
        text: item.completed ? '✓' : '',
        onClick: async () => {
          item.completed = !item.completed;
          await saveTasks();
          renderAll();
          if (item.completed && tasks.length > 0 && tasks.every((t) => t.completed)) {
            launchConfetti?.();
            toast.success('今日待办全部完成！');
          }
        },
      }),
      contentNode,
      el('button', {
        type: 'button',
        class: 'tasks-priority-badge',
        dataset: { priority: prio },
        title: '点击切换优先级',
        text: prioLabel(prio),
        onClick: async () => {
          item.priority = nextPriority(prio);
          await saveTasks();
          renderAll();
        },
      }),
      el('button', {
        type: 'button',
        class: 'task-del-btn',
        'aria-label': '删除待办',
        title: '删除',
        text: '×',
        onClick: async () => {
          const snap = JSON.stringify(tasks);
          tasks = tasks.filter((t) => t.id !== item.id);
          await saveTasks();
          renderAll();
          showUndo(`已删除「${item.text.slice(0, 12)}」`, snap);
        },
      })
    );

    row.addEventListener('dragstart', (e) => {
      dragSrcId = item.id;
      row.classList.add('is-dragging');
      if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
    });
    row.addEventListener('dragend', () => {
      dragSrcId = null;
      row.classList.remove('is-dragging');
      listEl.querySelectorAll('.is-drag-over').forEach((n) => n.classList.remove('is-drag-over'));
    });
    row.addEventListener('dragover', (e) => {
      if (!dragSrcId || dragSrcId === item.id) return;
      e.preventDefault();
      row.classList.add('is-drag-over');
    });
    row.addEventListener('dragleave', () => row.classList.remove('is-drag-over'));
    row.addEventListener('drop', async (e) => {
      e.preventDefault();
      row.classList.remove('is-drag-over');
      if (!dragSrcId || dragSrcId === item.id) return;
      const from = tasks.findIndex((t) => t.id === dragSrcId);
      const to = tasks.findIndex((t) => t.id === item.id);
      if (from < 0 || to < 0) return;
      const [moved] = tasks.splice(from, 1);
      tasks.splice(to, 0, moved);
      await saveTasks();
      renderAll();
    });

    listEl.appendChild(row);
  });
}

function renderAll() {
  renderList();
}

async function addTask() {
  const text = inputEl?.value.trim() || '';
  if (!text) return;
  tasks.unshift({
    id: generateId(),
    text,
    completed: false,
    priority: selectedPriority,
    createdAt: Date.now(),
  });
  inputEl.value = '';
  if (activeFilter === 'done') activeFilter = 'all';
  await saveTasks();
  renderAll();
}

function buildPanel() {
  progressMetaEl = el('span', { class: 'tasks-progress-label' });
  progressPctEl = el('span', { class: 'tasks-progress-pct', text: '0%' });
  progressFillEl = el('div', { class: 'tasks-progress-fill' });
  filterBarEl = el('div', { class: 'tasks-filter-bar' });
  undoBarEl = el('div', { class: 'tasks-undo-bar', hidden: true });
  listEl = el('div', { class: 'tasks-list' });

  inputEl = el('input', {
    type: 'text',
    class: 'tasks-input',
    placeholder: '添加新待办，按 Enter 快速创建…',
    maxLength: 140,
  });
  inputEl.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter') { e.preventDefault(); addTask(); }
  });

  priorityBtnEl = el('button', {
    type: 'button',
    class: 'tasks-priority-toggle',
    dataset: { priority: selectedPriority },
    title: '切换新待办优先级',
    text: prioLabel(selectedPriority),
    onClick: () => {
      selectedPriority = nextPriority(selectedPriority);
      priorityBtnEl.dataset.priority = selectedPriority;
      priorityBtnEl.textContent = prioLabel(selectedPriority);
    },
  });

  panelEl = el('aside', {
    id: 'tasks-panel',
    class: 'tasks-panel',
    role: 'dialog',
    'aria-label': '待办清单',
    'aria-hidden': 'true',
  },
    el('div', { class: 'tasks-header' },
      el('div', { class: 'tasks-title-row' },
        el('div', { class: 'tasks-title-group' },
          el('h3', { class: 'tasks-title', text: '待办清单' }),
          progressPctEl
        ),
        el('div', { class: 'tasks-header-actions' },
          el('button', {
            type: 'button',
            class: 'tasks-clear-done-btn',
            text: '清理已完成',
            onClick: async () => {
              const doneCount = tasks.filter((t) => t.completed).length;
              if (!doneCount) { toast.info('没有已完成的待办'); return; }
              const snap = JSON.stringify(tasks);
              tasks = tasks.filter((t) => !t.completed);
              await saveTasks();
              renderAll();
              showUndo(`已清理 ${doneCount} 项已完成`, snap);
            },
          }),
          el('button', {
            type: 'button',
            class: 'tasks-close-btn',
            'aria-label': '关闭待办',
            text: '✕',
            onClick: () => setPanelOpen(false),
          })
        )
      ),
      el('div', { class: 'tasks-progress-row' }, progressMetaEl),
      el('div', { class: 'tasks-progress-track' }, progressFillEl)
    ),
    filterBarEl,
    el('div', { class: 'tasks-composer' },
      inputEl,
      priorityBtnEl,
      el('button', { type: 'button', class: 'tasks-add-btn', text: '+', 'aria-label': '添加', onClick: addTask })
    ),
    undoBarEl,
    listEl,
    el('div', { class: 'tasks-footer-hint', text: '双击文字可编辑 · 支持拖拽调整排序' })
  );

  panelEl.addEventListener('click', (e) => e.stopPropagation());
  (DOM.tasksPanelMount || document.body).appendChild(panelEl);
}

function setPanelOpen(next) {
  isOpen = Boolean(next);
  panelEl?.classList.toggle('is-open', isOpen);
  panelEl?.setAttribute('aria-hidden', String(!isOpen));
  DOM.tasksBtn?.classList.toggle('active', isOpen);
  DOM.tasksBtn?.setAttribute('aria-expanded', String(isOpen));
  if (isOpen) window.setTimeout(() => inputEl?.focus(), 120);
}

export async function initTasks() {
  tasks = await Store.getTasks();
  buildPanel();
  renderAll();

  DOM.tasksBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    setPanelOpen(!isOpen);
  });
  document.addEventListener('click', (e) => {
    if (!isOpen) return;
    if (panelEl?.contains(e.target) || DOM.tasksBtn?.contains(e.target)) return;
    setPanelOpen(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isOpen && !editingId) setPanelOpen(false);
  });
  Store.onChange((changes) => {
    if (Array.isArray(changes.tasks)) {
      tasks = changes.tasks;
      renderAll();
    }
  });
}