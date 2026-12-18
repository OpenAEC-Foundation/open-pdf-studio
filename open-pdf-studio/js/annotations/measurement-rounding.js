// Rounding is a physical length, not a number in whichever unit happens to
// be displayed (#1513). Legacy numeric preferences were labelled millimetres.
const MM_PER_UNIT = Object.freeze({ mm: 1, cm: 10, m: 1000, in: 25.4, ft: 304.8, pt: 25.4 / 72 });

export function roundingLength(preference) {
  const match = /^(\d+(?:\.\d+)?)(mm|in)?$/.exec(String(preference));
  if (!match || !Number.isFinite(Number(match[1])) || !(Number(match[1]) > 0)) return null;
  return { value: Number(match[1]), unit: match[2] || 'mm' };
}

/** Increment in the displayed length unit; areas, angles and pixels are not lengths. */
export function roundingStep(preference, unit) {
  const length = roundingLength(preference);
  return length && Object.hasOwn(MM_PER_UNIT, unit)
    ? length.value * MM_PER_UNIT[length.unit] / MM_PER_UNIT[unit] : 0;
}

/** Keep a saved increment visible when changing systems, without relabelling it. */
export function roundingChoices(system, current, noneLabel) {
  const values = system === 'imperial' ? ['0.01in', '0.1in', '1in'] : ['1', '5', '10'];
  if (roundingLength(current) && !values.includes(current)) values.push(current);
  return [{ value: 'none', label: noneLabel }, ...values.map(value => {
    const length = roundingLength(value);
    return { value, label: `${length.value} ${length.unit}` };
  })];
}
