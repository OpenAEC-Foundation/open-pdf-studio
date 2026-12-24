import { createSignal } from 'solid-js';

// The quiet notice of a startup check (#1276): { versie, soort, update } or null.
const [updateNotice, setUpdateNotice] = createSignal(null);

export { updateNotice, setUpdateNotice };
