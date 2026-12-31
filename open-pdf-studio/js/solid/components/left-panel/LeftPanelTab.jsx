import { isTabActive } from '../../stores/leftPanelStore.js';
import { switchLeftPanelTab } from '../../../ui/panels/left-panel.js';

export default function LeftPanelTab(props) {
  return (
    <button
      class={`left-panel-tab${isTabActive(props.panelId) ? ' active' : ''}`}
      data-panel={props.panelId}
      title={props.title}
      onPointerDown={props.drag.down}
      onPointerMove={props.drag.move}
      onPointerUp={props.drag.up}
      onLostPointerCapture={props.drag.cancel}
      onClick={e => { if (!props.drag.suppressClick(e)) switchLeftPanelTab(props.panelId); }}
    >
      <span innerHTML={props.icon}></span>
      <span class="tab-label">{props.label}</span>
    </button>
  );
}
