// Keep the live PDF.js proxy and same-document link targets in the source.
// The broker serves page bytes only on paste, never on a background poll.
function encode(bytes) {
  let text = '';
  for (let i = 0; i < bytes.length; i += 32768) {
    text += String.fromCharCode(...bytes.subarray(i, i + 32768));
  }
  return btoa(text);
}

export function transferablePages({ pdfDoc, linkDoelen, bytes, ...metadata }) {
  return { ...JSON.parse(JSON.stringify(metadata)), bytes };
}

export function createPageClipboard({ exchange, bus, receive }) {
  let latest = null, pending = null, timer, localOnly = false;
  function cancel() {
    clearTimeout(timer);
    pending = null;
  }
  async function complete(id) {
    if (!pending || pending.id !== id) return;
    const finish = pending.finish;
    cancel();
    await finish();
  }
  async function poll() {
    if (!pending) return;
    try {
      const result = await exchange(null, latest.id);
      if (result.latest) accept(result.latest);
      else if (result.received) await complete(result.received);
    } catch (error) {
      console.warn('Page move could not be confirmed', error);
      cancel();
    }
    if (pending) timer = setTimeout(poll, 750);
  }
  let publishing = Promise.resolve();
  let ready = Promise.resolve();
  function accept(packet) {
    if (packet?.version !== 1 || packet.kind !== 'copy' || !Number.isFinite(packet.at)
        || typeof packet.id !== 'string' || !packet.data?.paginas?.length
        || typeof packet.data.bytes !== 'string' || !packet.data.bytes) return;
    if (latest && (packet.at < latest.at || (packet.at === latest.at && packet.id <= latest.id))) return;
    const raw = atob(packet.data.bytes);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    cancel();
    latest = packet;
    localOnly = false;
    receive({ ...packet.data, bytes, pdfDoc: null, linkDoelen: [] });
  }
  if (bus) {
    bus.onmessage = ({ data }) => {
      if (data?.kind === 'pasted') {
        complete(data.moveId).catch(error => console.warn('Cannot finish page move', error));
      } else if (data?.kind === 'request') {
        if (latest) bus.postMessage(latest);
      } else accept(data);
    };
    // A window can first load the page tools after the copy was made.
    bus.postMessage({ kind: 'request' });
    ready = new Promise(resolve => setTimeout(resolve, 100));
  }
  return {
    async publish(clipboard, finish) {
      cancel();
      if (finish) pending = { id: clipboard.moveId, finish };
      if (!exchange && !bus) return;
      const data = transferablePages(clipboard);
      const packet = { version: 1, kind: 'copy', id: crypto.randomUUID(),
        at: Math.max(Date.now(), (latest?.at || 0) + 1),
        data: { ...data, bytes: encode(data.bytes) } };
      latest = packet;
      localOnly = false;
      if (exchange) {
        publishing = exchange(packet, packet.id).then(result => accept(result.latest)).catch(error => {
          // A large PDF may exceed the broker frame limit. Keep the local copy
          // usable, but never let a failed publication trigger a later deletion.
          if (latest === packet) { cancel(); localOnly = true; }
          console.warn('Pages are available in this window only', error);
        });
        await publishing;
        if (pending && latest === packet) timer = setTimeout(poll, 750);
      } else bus.postMessage(packet);
    },
    async refresh() {
      await ready;
      if (!exchange) return;
      await publishing;
      let response;
      try { response = await exchange(null, latest?.id || null); }
      catch (error) {
        if (localOnly) return;
        throw error;
      }
      if (response.latest) accept(response.latest);
      else if (response.empty && latest && !localOnly) {
        try { accept((await exchange(latest, latest.id)).latest); }
        catch (error) { console.warn('Unable to restore the shared page copy', error); }
      }
    },
    async pasted(moveId) {
      if (!moveId || localOnly) return;
      if (pending?.id === moveId) return complete(moveId);
      const ack = { kind: 'pasted', moveId };
      if (exchange) await exchange(ack, latest?.id || null);
      else bus?.postMessage(ack);
    },
    cancel,
    close() { cancel(); bus?.close(); },
  };
}

export function windowPageClipboard(receive) {
  if (typeof window === 'undefined') return null;
  const invoke = window.__TAURI__?.core?.invoke;
  const channel = createPageClipboard({
    receive,
    exchange: invoke ? (candidate, known) => invoke('exchange_page_clipboard', { candidate, known }) : null,
    bus: !invoke && window.BroadcastChannel ? new window.BroadcastChannel('opds:page-clipboard:v1') : null,
  });
  window.addEventListener?.('pagehide', () => channel.close(), { once: true });
  return channel;
}
