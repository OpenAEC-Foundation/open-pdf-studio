// Pointer-slepen blijft werken in Tauri, waar native HTML-drop voor bestanden is.
import { createOrganizerPointerDrag } from '../pdf/organizer-pointer-drag.js';
export function bindCollectionDrag(element,{place,move}) {
  const doc=element.ownerDocument;let ghost=null;let current=null;
  const clear=()=>{ghost?.remove();ghost=null;doc.removeEventListener('keydown',escape,true);};
  function escape(e) { if(e.key==='Escape'){e.preventDefault();e.stopPropagation();drag.cancel();} }
  const drag=createOrganizerPointerDrag(element,{
    keyAt(target) { return target.closest?.('input') ? null : target.closest?.('[data-collection-item]')?.dataset.collectionItem; },
    start(id) { current=id;ghost=doc.createElement('div');ghost.className='schedules-drag-ghost';ghost.textContent=element.querySelector(`[data-collection-item="${CSS.escape(id)}"] .toolset-item-name`)?.textContent || '';doc.body.appendChild(ghost);doc.addEventListener('keydown',escape,true); },
    move(e) { if(ghost)ghost.style.transform=`translate(${e.clientX+12}px,${e.clientY+12}px)`; },
    finish({clientX,clientY,cancelled}) { clear();if(cancelled)return;const set=doc.elementFromPoint(clientX,clientY)?.closest('[data-tool-set]')?.dataset.toolSet;if(set)move(current,set);else place(current,clientX,clientY); },
  });
  return ()=>{drag.destroy();clear();};
}
