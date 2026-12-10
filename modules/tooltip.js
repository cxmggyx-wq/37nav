// 37°NAV — 全站统一 Dock 风格纯透明胶囊悬浮提示（接管所有原生 title 悬停）
const SKIP_SELECTOR = '.rb-dock-item, .atom-group-btn, .atom-tile';

let tipEl = null;
let activeTarget = null;
let stashedTitle = '';
let showTimer = 0;

function ensureTip() {
  if (tipEl && document.body.contains(tipEl)) return tipEl;
  tipEl = document.createElement('div');
  tipEl.id = 'global-dock-tooltip';
  tipEl.className = 'global-dock-tooltip';
  tipEl.setAttribute('role', 'tooltip');
  tipEl.setAttribute('aria-hidden', 'true');
  document.body.appendChild(tipEl);
  return tipEl;
}

function restoreTitle() {
  if (activeTarget && stashedTitle) {
    if (!activeTarget.getAttribute('title')) {
      activeTarget.setAttribute('title', stashedTitle);
    }
  }
  activeTarget = null;
  stashedTitle = '';
}

function hideTip() {
  clearTimeout(showTimer);
  showTimer = 0;
  restoreTitle();
  if (!tipEl) return;
  tipEl.classList.remove('is-visible', 'is-below');
  tipEl.setAttribute('aria-hidden', 'true');
}

function positionTip(target, text) {
  const el = ensureTip();
  el.textContent = text;
  el.classList.remove('is-below');
  el.style.left = '-9999px';
  el.style.top = '-9999px';

  const rect = target.getBoundingClientRect();
  const tipRect = el.getBoundingClientRect();
  const gap = 8;
  const pad = 10;

  let centerX = rect.left + rect.width / 2;
  const halfW = tipRect.width / 2;
  if (centerX - halfW < pad) centerX = pad + halfW;
  if (centerX + halfW > window.innerWidth - pad) centerX = window.innerWidth - pad - halfW;

  const placeBelow = rect.top - tipRect.height - gap < pad;
  const top = placeBelow ? rect.bottom + gap : rect.top - gap;

  el.classList.toggle('is-below', placeBelow);
  el.style.left = `${Math.round(centerX)}px`;
  el.style.top = `${Math.round(top)}px`;
  el.setAttribute('aria-hidden', 'false');
  requestAnimationFrame(() => {
    if (activeTarget === target) el.classList.add('is-visible');
  });
}

function findTitledAncestor(node) {
  let cur = node instanceof Element ? node : node?.parentElement;
  while (cur && cur !== document.body && cur !== document.documentElement) {
    if (cur.matches?.(SKIP_SELECTOR)) return null;
    const t = cur.getAttribute?.('title');
    if (t && t.trim()) return cur;
    cur = cur.parentElement;
  }
  return null;
}

export function initGlobalTooltip() {
  document.addEventListener('mouseover', (e) => {
    const target = findTitledAncestor(e.target);
    if (!target) {
      if (activeTarget && !activeTarget.contains(e.target)) hideTip();
      return;
    }
    if (target === activeTarget) return;

    hideTip();
    const text = target.getAttribute('title')?.trim();
    if (!text) return;

    activeTarget = target;
    stashedTitle = text;
    target.removeAttribute('title');

    clearTimeout(showTimer);
    showTimer = window.setTimeout(() => {
      if (activeTarget !== target || !target.isConnected) return;
      positionTip(target, text);
    }, 140);
  }, { passive: true });

  document.addEventListener('mouseout', (e) => {
    if (!activeTarget) return;
    const to = e.relatedTarget;
    if (to && activeTarget.contains(to)) return;
    hideTip();
  }, { passive: true });

  document.addEventListener('mousedown', hideTip, { passive: true });
  document.addEventListener('keydown', hideTip, { passive: true });
  document.addEventListener('scroll', hideTip, { passive: true, capture: true });
  window.addEventListener('blur', hideTip, { passive: true });
}
