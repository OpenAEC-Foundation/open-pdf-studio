// Match every site before changing anything. Partial updates and dependency drift fail closed.
export function exactBackport(source, replacements, name) {
  const count = part => source.split(part).length - 1;
  if (replacements.every(([before, after]) => count(after) === 1
    && count(before) === (after.includes(before) ? 1 : 0))) return source;
  if (!replacements.every(([before, after]) => count(before) === 1 && count(after) === 0)) {
    throw new Error(`PDF.js ${name} backport no longer matches; qualify the dependency before updating.`);
  }
  for (const [before, after] of replacements) source = source.replace(before, after);
  return source;
}
