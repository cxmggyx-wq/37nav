// 37°NAV — 更新日志毛玻璃弹窗
import { getWhatsNewNotes } from './release-notes.js';
import { el } from './ui-shared.js';

let activeOverlay = null;
let escListener = null;

export function closeWhatsNew() {
  if (!activeOverlay) return;
  const target = activeOverlay;
  activeOverlay = null;
  if (escListener) {
    document.removeEventListener('keydown', escListener);
    escListener = null;
  }
  target.classList.remove('is-open');
  window.setTimeout(() => target.remove(), 260);
}

export function openWhatsNew({ version } = {}) {
  if (activeOverlay) return;
  const manifestVer = chrome?.runtime?.getManifest?.()?.version || '1.0.0';
  const note = getWhatsNewNotes(version || manifestVer);
  if (!note) return;

  const overlay = el('div', {
    class: 'modal-overlay whats-new-overlay',
    role: 'presentation',
    onClick: (e) => { if (e.target === overlay) closeWhatsNew(); },
  },
    el('div', { class: 'modal-box whats-new-box', role: 'dialog', 'aria-modal': 'true', 'aria-label': '37°NAV 更新日志' },
      el('div', { class: 'whats-new-header' },
        el('div', { class: 'whats-new-title-wrap' },
          el('span', { class: 'whats-new-version-pill', text: `v${note.version}` }),
          el('h2', { class: 'whats-new-title', text: note.title }),
          note.subtitle ? el('p', { class: 'whats-new-subtitle', text: note.subtitle }) : null
        ),
        el('button', { type: 'button', class: 'whats-new-close', text: '✕', 'aria-label': '关闭', onClick: closeWhatsNew })
      ),
      el('div', { class: 'whats-new-list' },
        (note.highlights || []).map((item) => el('div', { class: 'whats-new-item' },
          el('div', { class: 'whats-new-item-title', text: item.title }),
          el('p', { class: 'whats-new-item-desc', text: item.description })
        ))
      ),
      el('div', { class: 'whats-new-footer' },
        el('button', { type: 'button', class: 'rb-primary-btn', text: '知道了', onClick: closeWhatsNew })
      )
    )
  );

  document.body.appendChild(overlay);
  activeOverlay = overlay;
  requestAnimationFrame(() => overlay.classList.add('is-open'));
  escListener = (e) => { if (e.key === 'Escape') closeWhatsNew(); };
  document.addEventListener('keydown', escListener);
}
