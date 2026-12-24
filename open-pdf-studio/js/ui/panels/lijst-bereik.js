// Shift+klik in een lijst met koppen (#1603): de rijen van het anker tot en
// met de aangeklikte rij, in de volgorde die de lijst toont. Koppen en rijen
// in een dichtgeklapte groep doen niet mee: wat niet te zien is, wordt niet
// stil geselecteerd.

/**
 * @param {Array} items     de platte lijst (koppen: isHeader)
 * @param {Set} dicht       de sleutels van dichtgeklapte groepen
 * @param {*} ankerId       de rij waar het bereik begint
 * @param {*} doelId        de aangeklikte rij
 * @returns {Array} de id's van het bereik; alleen het doel als het anker niet
 *   (meer) in beeld staat
 */
export function lijstBereik(items, dicht, ankerId, doelId) {
  const ids = (items || []).filter((i) => !i.isHeader && !dicht?.has(i.groupKey)).map((i) => i.id);
  const van = ids.indexOf(ankerId);
  const tot = ids.indexOf(doelId);
  if (tot < 0 || van < 0) return [doelId];
  return ids.slice(Math.min(van, tot), Math.max(van, tot) + 1);
}
