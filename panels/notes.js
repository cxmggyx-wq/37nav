// 37°NAV — 升级版便签面板（搜索过滤、6色主题、置顶排序、快捷插入、实时刷盘防丢与字数统计）
import { Store } from '../modules/storage.js';
import { generateId, truncate, copyToClipboard, downloadTextFile } from '../modules/utils.js';
import { toast } from '../modules/toast.js';
import { el } from '../modules/ui-shared.js';

const NOTE_COLORS = [
  { id: 'default', label: '通透', swatch: 'rgba(255,255,255,0.28)' },
  { id: 'blue',    label: '冰蓝', swatch: '#38bdf8' },
  { id: 'mint',    label: '薄荷', swatch: '#34d399' },
  { id: 'amber',   label: '琥珀', swatch: '#fbbf24' },
  { id: 'rose',    label: '樱粉', swatch: '#fb7185' },
  { id: 'violet',  label: '薰衣草', swatch: '#a78bfa' },
];

function formatRelativeTime(ts) {
  if (!ts) return '刚刚';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return '刚刚';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`;
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

export async function mountNotes(container, isStale = () => false) {
  let notes = await Store.getAllNotes();
  if (isStale()) return () => {};

  let activeId = null;
  let searchQuery = '';
  let saveTimer = 0;
  let dirtyNote = null;
  let currentStatusEl = null;

  const sortNotes = (list) => [...list].sort((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
    return (b.updatedAt || 0) - (a.updatedAt || 0);
  });

  async function flushSave() {
    clearTimeout(saveTimer);
    saveTimer = 0;
    if (!dirtyNote) return;
    const target = dirtyNote;
    dirtyNote = null;
    target.updatedAt = Date.now();
    await Store.saveNote(target);
    if (currentStatusEl?.isConnected) currentStatusEl.textContent = '已保存 ✓';
  }

  async function createNote() {
    await flushSave();
    const fresh = { id: generateId(), title: '', content: '', color: 'default', pinned: false, updatedAt: Date.now() };
    notes.unshift(fresh);
    activeId = fresh.id;
    await Store.saveNote(fresh);
    render(true);
  }

  function render(focusTitle = false) {
    container.textContent = '';
    currentStatusEl = null;
    const active = notes.find((n) => n.id === activeId) || null;

    // ── 列表视图 ──
    if (!active) {
      const searchInput = el('input', {
        type: 'text',
        class: 'notes-search-input',
        placeholder: '搜索便签标题或正文…',
        value: searchQuery,
        onInput: () => {
          searchQuery = searchInput.value;
          renderCards();
        },
      });
      const listWrap = el('div', { class: 'notes-list' });

      const renderCards = () => {
        listWrap.textContent = '';
        const q = searchQuery.trim().toLowerCase();
        const visible = sortNotes(notes).filter((n) => !q || (n.title || '').toLowerCase().includes(q) || (n.content || '').toLowerCase().includes(q));
        if (!visible.length) {
          listWrap.appendChild(el('div', { class: 'notes-empty', text: q ? '未找到匹配的便签' : '还没有便签，点击「+ 新建」记录灵感' }));
          return;
        }
        visible.forEach((n) => {
          const colorId = n.color || 'default';
          const textLen = (n.content || '').trim().length;
          listWrap.appendChild(el('div', {
            class: `note-card tone-${colorId}${n.pinned ? ' is-pinned' : ''}`,
            onClick: () => { activeId = n.id; render(); },
          },
            el('div', { class: 'note-card-head' },
              el('div', { class: 'note-card-title', text: `${n.pinned ? '📌 ' : ''}${n.title || '无标题便签'}` }),
              el('div', { class: 'note-card-ops' },
                el('button', {
                  type: 'button', class: 'note-card-op-btn', title: n.pinned ? '取消置顶' : '置顶便签', text: '📌',
                  onClick: async (e) => {
                    e.stopPropagation();
                    n.pinned = !n.pinned;
                    await Store.saveNote(n);
                    renderCards();
                  },
                }),
                el('button', {
                  type: 'button', class: 'note-card-op-btn is-danger', title: '删除便签', text: '×',
                  onClick: async (e) => {
                    e.stopPropagation();
                    await Store.deleteNote(n.id);
                    notes = notes.filter((x) => x.id !== n.id);
                    renderCards();
                    toast.info('已删除便签');
                  },
                })
              )
            ),
            el('div', { class: 'note-card-preview', text: truncate((n.content || '').replace(/\s+/g, ' ').trim() || '空白内容，点击开始输入…', 56) }),
            el('div', { class: 'note-card-foot' },
              el('span', { text: formatRelativeTime(n.updatedAt) }),
              el('span', { text: `${textLen} 字` })
            )
          ));
        });
      };

      renderCards();
      container.appendChild(el('div', { class: 'notes-root' },
        el('div', { class: 'notes-topbar' },
          searchInput,
          el('button', { type: 'button', class: 'notes-new-btn', text: '+ 新建', onClick: () => void createNote() })
        ),
        listWrap
      ));
      return;
    }

    // ── 编辑视图 ──
    const colorId = active.color || 'default';
    const statusEl = el('span', { class: 'notes-save-status', text: '已保存 ✓' });
    currentStatusEl = statusEl;
    const countEl = el('span', { class: 'notes-char-count', text: `${(active.content || '').length} 字` });

    const markDirty = () => {
      dirtyNote = active;
      statusEl.textContent = '保存中…';
      countEl.textContent = `${(active.content || '').length} 字`;
      clearTimeout(saveTimer);
      saveTimer = window.setTimeout(() => { void flushSave(); }, 320);
    };

    const titleInput = el('input', {
      type: 'text',
      class: 'notes-title-input',
      placeholder: '输入便签标题…',
      value: active.title || '',
      onInput: () => { active.title = titleInput.value; markDirty(); },
      onBlur: () => { void flushSave(); },
    });

    const bodyArea = el('textarea', {
      class: 'notes-textarea',
      placeholder: '随手记录想法、清单或片段…',
      value: active.content || '',
      onInput: () => { active.content = bodyArea.value; markDirty(); },
      onBlur: () => { void flushSave(); },
    });

    const insertSnippet = (snippet, needsNewline = false) => {
      const start = bodyArea.selectionStart ?? bodyArea.value.length;
      const end = bodyArea.selectionEnd ?? start;
      const before = bodyArea.value.slice(0, start);
      const prefix = needsNewline && before.length > 0 && !before.endsWith('\n') ? '\n' : '';
      const text = prefix + snippet;
      bodyArea.value = before + text + bodyArea.value.slice(end);
      const pos = start + text.length;
      bodyArea.selectionStart = pos;
      bodyArea.selectionEnd = pos;
      bodyArea.focus();
      active.content = bodyArea.value;
      markDirty();
    };

    const colorDots = [];
    const colorBar = el('div', { class: 'notes-color-bar' },
      NOTE_COLORS.map((c) => {
        const dot = el('button', {
          type: 'button',
          class: `notes-color-dot${colorId === c.id ? ' is-active' : ''}`,
          style: { background: c.swatch },
          title: `色标：${c.label}`,
          onClick: async () => {
            NOTE_COLORS.forEach((nc) => editorShell.classList.remove(`tone-${nc.id}`));
            editorShell.classList.add(`tone-${c.id}`);
            active.color = c.id;
            colorDots.forEach((d, idx) => d.classList.toggle('is-active', NOTE_COLORS[idx].id === c.id));
            dirtyNote = active;
            await flushSave();
          },
        });
        colorDots.push(dot);
        return dot;
      })
    );

    const pinBtn = el('button', {
      type: 'button',
      class: `notes-icon-btn${active.pinned ? ' is-active' : ''}`,
      title: active.pinned ? '取消置顶' : '置顶便签',
      text: '📌',
      onClick: async () => {
        active.pinned = !active.pinned;
        pinBtn.classList.toggle('is-active', active.pinned);
        pinBtn.title = active.pinned ? '取消置顶' : '置顶便签';
        dirtyNote = active;
        await flushSave();
      },
    });

    const editorShell = el('div', { class: `notes-root notes-editor-shell tone-${colorId}` },
      el('div', { class: 'notes-topbar' },
        el('button', {
          type: 'button',
          class: 'notes-back-btn',
          text: '← 列表',
          onClick: async () => {
            await flushSave();
            activeId = null;
            render();
          },
        }),
        el('div', { class: 'notes-editor-actions' },
          pinBtn,
          el('button', {
            type: 'button', class: 'notes-icon-btn', title: '复制内容', text: '复制',
            onClick: async () => {
              const ok = await copyToClipboard(active.content || active.title || '');
              toast[ok ? 'success' : 'error'](ok ? '已复制便签内容' : '复制失败');
            },
          }),
          el('button', {
            type: 'button', class: 'notes-icon-btn', title: '导出 Markdown', text: '导出',
            onClick: () => {
              const name = `${(active.title || '37nav-note').replace(/[\\/:*?"<>|]/g, '_')}.md`;
              downloadTextFile(name, `${active.title ? `# ${active.title}\n\n` : ''}${active.content || ''}`);
              toast.success('已导出为 Markdown');
            },
          }),
          el('button', {
            type: 'button', class: 'notes-icon-btn is-danger', title: '删除便签', text: '删除',
            onClick: async () => {
              clearTimeout(saveTimer);
              dirtyNote = null;
              await Store.deleteNote(active.id);
              notes = notes.filter((x) => x.id !== active.id);
              activeId = null;
              render();
              toast.info('已删除便签');
            },
          })
        )
      ),
      colorBar,
      titleInput,
      bodyArea,
      el('div', { class: 'notes-format-bar' },
        el('div', { class: 'notes-format-btns' },
          el('button', { type: 'button', class: 'notes-fmt-btn', text: '☐ 清单', onClick: () => insertSnippet('- [ ] ', true) }),
          el('button', { type: 'button', class: 'notes-fmt-btn', text: '• 要点', onClick: () => insertSnippet('• ', true) }),
          el('button', {
            type: 'button', class: 'notes-fmt-btn', text: '📅 日期',
            onClick: () => {
              const d = new Date();
              insertSnippet(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} `, false);
            },
          })
        ),
        el('div', { class: 'notes-meta-right' }, countEl, statusEl)
      )
    );

    container.appendChild(editorShell);
    if (focusTitle) titleInput.focus();
  }

  render();

  return () => {
    void flushSave();
  };
}
