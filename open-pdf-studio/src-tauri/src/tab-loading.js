// Only injected into a dropped tab. At "interactive" the HTML is parsed,
// but the main module graph and saved preferences may still be loading.
document.addEventListener('readystatechange', () => {
  const root = document.getElementById('app-root');
  const invoke = window.__TAURI__?.core?.invoke;
  if (!root || root.childElementCount || !invoke) return;
  const loading = document.createElement('div');
  loading.style.cssText = 'position:fixed;inset:0;display:grid;place-content:center;justify-items:center;gap:12px;font:16px system-ui;color:var(--text-primary, #747474)';
  loading.setAttribute('data-tauri-drag-region', '');
  loading.setAttribute('role', 'status');
  loading.textContent = document.title;
  loading.append(document.createElement('progress'));
  root.before(loading);
  const mounted = new MutationObserver(() => {
    if (!root.childElementCount) return;
    mounted.disconnect();
    loading.remove();
  });
  mounted.observe(root, { childList: true });
  // The normal ready notification and watchdog share the native one-shot
  // gate. If early IPC fails, initialization will retry as usual.
  invoke('startup_window_ready').catch(() => {});
}, { once: true });
