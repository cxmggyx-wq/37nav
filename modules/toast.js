// 37°NAV — 轻量级毛玻璃消息提示
import { DOM } from './dom.js';

function pushToast(message, variant = 'info', ttlMs = 3000) {
  const host = DOM.toastContainer;
  if (!host || !message) return;
  const item = document.createElement('div');
  item.className = `toast ${variant}`;
  item.setAttribute('role', 'status');
  item.textContent = String(message);
  host.appendChild(item);

  window.setTimeout(() => {
    item.classList.add('dismissing');
    window.setTimeout(() => item.remove(), 340);
  }, ttlMs);
}

export const toast = {
  info: (msg, ttl) => pushToast(msg, 'info', ttl),
  success: (msg, ttl) => pushToast(msg, 'success', ttl),
  error: (msg, ttl) => pushToast(msg, 'error', ttl),
};
