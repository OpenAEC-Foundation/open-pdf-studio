// Use the same per-process addressing and physical coordinates as tab docking.
// Ask before extracting pages, and pin the destination at pointer release.
import { transferablePages } from '../../pdf/window-page-clipboard.js';

const channelFor = pid => new BroadcastChannel('opds-page-drop-v1-' + pid);

export function previewPageDrop({ pid, x, y }) {
  const channel = channelFor(pid);
  channel.postMessage({ type: 'preview', x, y });
  channel.close();
}

export async function sendPageDrop({ pid, x, y }, prepare) {
  const channel = channelFor(pid);
  const id = crypto.randomUUID();
  let transfer, timer, phase = 'offer';
  try {
    const inserted = await new Promise((resolve, reject) => {
      timer = setTimeout(() => resolve(false), 2500);
      channel.onmessage = async ({ data }) => {
        if (data?.id !== id) return;
        if (data.type === 'ready' && phase === 'offer') {
          phase = 'preparing';
          clearTimeout(timer);
          timer = setTimeout(() => resolve(false), 120000);
          try {
            transfer = await prepare();
            if (!transfer || phase !== 'preparing') return resolve(false);
            phase = 'sent';
            channel.postMessage({ type: 'pages', id, data: transferablePages(transfer.copy) });
          } catch (error) { reject(error); }
        } else if (data.type === 'complete') resolve(phase === 'sent' && data.ok === true);
      };
      channel.postMessage({ type: 'offer', id, x, y });
    });
    if (inserted) await transfer.finish?.();
    return inserted;
  } finally {
    phase = 'closed';
    clearTimeout(timer);
    channel.close();
  }
}

export function receivePageDrop(pid, { locate, highlight, insert }) {
  const channel = channelFor(pid);
  let timer, expiry, pending, closed = false;
  channel.onmessage = async ({ data }) => {
    const { type, id } = data || {};
    if (type === 'preview' || type === 'offer') {
      const target = locate(data.x / window.devicePixelRatio, data.y / window.devicePixelRatio);
      clearTimeout(timer);
      if (type === 'preview') {
        highlight(target?.gap || null);
        timer = setTimeout(() => highlight(null), 240);
        return;
      }
      highlight(null);
      if (typeof id !== 'string') return;
      if (!target) return channel.postMessage({ type: 'complete', id, ok: false });
      clearTimeout(expiry);
      pending = { id, target };
      expiry = setTimeout(() => { pending = null; }, 120000);
      channel.postMessage({ type: 'ready', id });
    } else if (type === 'pages' && pending && pending.id === id) {
      const { target } = pending;
      pending = null;
      clearTimeout(expiry);
      let ok = false;
      try {
        if (data.data?.bytes instanceof Uint8Array) ok = await insert(target, data.data);
      } catch (error) { console.warn('Page drop failed', error); }
      if (!closed) channel.postMessage({ type: 'complete', id, ok: ok === true });
    }
  };
  return () => { closed = true; clearTimeout(timer); clearTimeout(expiry); channel.close(); };
}
