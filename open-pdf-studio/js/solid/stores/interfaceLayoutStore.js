// De eigen inrichting van lint, tekenpalet en linkerpaneel lezen en bewaren
// (#1395, #1612, #1615, #1616). De regels staan in core/interface-layout.js;
// de waarde is één voorkeur en dus reactief te lezen.
import { state } from '../../core/state.js';
import { bewaarLayoutVoorkeur } from '../../core/layout-voorkeur.js';
import { groepStand, metGroepStand, herstelDeel } from '../../core/interface-layout.js';

export const inrichting = () => state.preferences.interfaceLayout;
export const zetInrichting = (nieuw) => bewaarLayoutVoorkeur('interfaceLayout', nieuw);

export const standVanGroep = (id) => groepStand(inrichting(), id);
export const zetGroepStand = (id, stand) => zetInrichting(metGroepStand(inrichting(), id, stand));

/** 'ribbon', 'palette' of 'panels' terug naar de standaard. */
export const zetDeelTerug = (deel) => zetInrichting(herstelDeel(inrichting(), deel));
