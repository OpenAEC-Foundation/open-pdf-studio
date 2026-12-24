// Twee tabbladen kunnen hetzelfde doel hebben als een ervan uit een
// werkkopie rendert. Alleen de bytes die dit tabblad zelf heeft geladen
// of opgeslagen mogen de bronhash leveren. Houd geen PDF in het geheugen
// nadat de gewone cache hem heeft vrijgegeven.
const versies = new WeakMap();

export function onthoudOpgeslagenVersie(doc, bytes) {
  versies.set(doc, new WeakSet([bytes]));
}

export function isOpgeslagenVersie(doc, bytes) {
  return !!bytes?.length && versies.get(doc)?.has(bytes) === true;
}
