// The Properties panel before drawing with a construction tool (#1609): the
// values the next wall, beam or rebar series gets.

import { buildAnnotationProps } from '../../tools/annotation-creators.js';
import { STANDAARD_VELDEN } from '../../plattegrond/constructie-standaarden.js';
import { getActiveDocument } from '../../core/state.js';
import { showToolDefaults } from './propertiesStore.js';

export function toonGereedschapVelden(tool, shouldShow = null) {
  const props = buildAnnotationProps(tool, 0, 0, 100, 0);
  const velden = { page: getActiveDocument()?.currentPage || 1 };
  for (const veld of STANDAARD_VELDEN[tool] || []) velden[veld] = props?.[veld];
  velden.color = props?.color;
  return showToolDefaults(tool, velden, shouldShow);
}
