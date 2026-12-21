// Eén maatvoering voor sub-/superscript in editor, canvas en PDF-appearance.
export const scriptScale = script => script === 'super' || script === 'sub' ? 0.7 : 1;
// Positief is omhoog (PDF); het canvas trekt dit van zijn basislijn af.
export const scriptRise = (script, fontSize) => fontSize * (script === 'super' ? 0.35 : script === 'sub' ? -0.15 : 0);
export const validScript = script => script === 'super' || script === 'sub' ? script : null;
