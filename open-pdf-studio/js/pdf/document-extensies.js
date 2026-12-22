// De bestandstypen die de app als document opent: via Bestand > Openen, de
// opdrachtregel en Verkenner, een tweede start en slepen (#1602). Eén lijst,
// document-extensies.json; de Rust-kant leest hetzelfde bestand
// (src-tauri/src/document_extensies.rs). Puur.
import PER_SOORT from './document-extensies.json' with { type: 'json' };

/** Alle extensies, zonder punt, in de volgorde van de bestandskiezer. */
export const DOCUMENT_EXTENSIES = Object.values(PER_SOORT).flat();

/**
 * @param {unknown} pad pad of bestandsnaam
 * @returns {'pdf'|'epub'|'cad'|'dwf'|null} hoe dit bestand opengaat
 */
export function documentSoort(pad) {
  // Een naam moet vóór de extensie staan: "dwg" of "map/.dxf" tellen niet.
  const m = /[^\\/]\.([a-z]+)$/i.exec(String(pad ?? ''));
  if (!m) return null;
  const ext = m[1].toLowerCase();
  return Object.keys(PER_SOORT).find((soort) => PER_SOORT[soort].includes(ext)) ?? null;
}
