// Lijniconen van de mobiele weergave, op naam.
const PADEN = {
  menu: () => <path d="M3 6h18M3 12h18M3 18h18" />,
  sluiten: () => <path d="M18 6L6 18M6 6l12 12" />,
  terug: () => <polyline points="15 18 9 12 15 6" />,
  verder: () => <polyline points="9 6 15 12 9 18" />,
  omhoog: () => <polyline points="6 15 12 9 18 15" />,
  omlaag: () => <polyline points="6 9 12 15 18 9" />,
  klaar: () => <polyline points="5 13 10 18 19 7" />,
  zoeken: () => <><circle cx="11" cy="11" r="7" /><path d="M16 16l5 5" /></>,
  bladwijzer: () => <path d="M6 3h12v18l-6-5-6 5z" />,
  bladwijzerVol: () => <path d="M6 3h12v18l-6-5-6 5z" fill="currentColor" />,
  open: () => <path d="M5 19a2 2 0 01-2-2V7a2 2 0 012-2h4l2 2h4a2 2 0 012 2v1M5 19h14a2 2 0 002-2v-5a2 2 0 00-2-2H9a2 2 0 00-2 2v5a2 2 0 01-2 2z" />,
  save: () => <><path d="M19 21H5a2 2 0 01-2-2V5a2 2 0 012-2h11l5 5v11a2 2 0 01-2 2z" /><polyline points="17 21 17 13 7 13 7 21" /><polyline points="7 3 7 8 15 8" /></>,
  print: () => <><polyline points="6 9 6 3 18 3 18 9" /><path d="M6 18H3V9h18v9h-3" /><rect x="6" y="14" width="12" height="7" /></>,
  document: () => <path d="M7 21h10a2 2 0 002-2V9.4a1 1 0 00-.3-.7l-5.4-5.4a1 1 0 00-.7-.3H7a2 2 0 00-2 2v14a2 2 0 002 2z" />,
  share: () => <><circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4" /></>,
  insertImage: () => <><rect x="3" y="3" width="18" height="18" /><circle cx="8.5" cy="8.5" r="1.5" /><polyline points="21 15 16 10 5 21" /></>,
  insertLink: () => <path d="M10 14a4.5 4.5 0 006.36 0l3-3a4.5 4.5 0 00-6.36-6.36l-1.5 1.5M14 10a4.5 4.5 0 00-6.36 0l-3 3a4.5 4.5 0 006.36 6.36l1.5-1.5" stroke-linecap="round" stroke-linejoin="round" />,
  takePhoto: () => <><path d="M23 19a2 2 0 01-2 2H3a2 2 0 01-2-2V8a2 2 0 012-2h4l2-3h6l2 3h4a2 2 0 012 2z" /><circle cx="12" cy="13" r="4" /></>,
  scanDocument: () => <><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" /><polyline points="14 2 14 8 20 8" /><path d="M2 14h20" /></>,
  copyMarkup: () => <><rect x="9" y="9" width="13" height="13" /><path d="M5 15H4a1 1 0 01-1-1V4a1 1 0 011-1h10a1 1 0 011 1v1" /></>,
  pasteMarkup: () => <><path d="M16 4h2a2 2 0 012 2v14a2 2 0 01-2 2H6a2 2 0 01-2-2V6a2 2 0 012-2h2" /><rect x="8" y="2" width="8" height="4" /></>,
  deleteMarkup: () => <><polyline points="3 6 5 6 21 6" /><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6" /><path d="M10 11v6M14 11v6M9 6V4h6v2" /></>,
  rotateLeft: () => <><polyline points="2 4 2 10 8 10" /><path d="M4.5 15a9 9 0 102.1-9.4L2 10" /></>,
  rotateRight: () => <><polyline points="22 4 22 10 16 10" /><path d="M19.5 15a9 9 0 11-2.1-9.4L22 10" /></>,
  pageOverview: () => <><rect x="3" y="3" width="7" height="8" /><rect x="14" y="3" width="7" height="8" /><rect x="3" y="14" width="7" height="7" /><rect x="14" y="14" width="7" height="7" /></>,
  outline: () => <path d="M4 5h16M8 10h12M8 15h12M4 20h16M4 10h.01M4 15h.01" />,
  doorlopend: () => <><path d="M5 2v7h14V2M5 22v-8h14v8" /></>,
  enkel: () => <rect x="5" y="3" width="14" height="18" />,
  fullscreen: () => <><polyline points="15 3 21 3 21 9" /><polyline points="9 21 3 21 3 15" /><path d="M21 3l-7 7M3 21l7-7" /></>,
  fullscreenUit: () => <><polyline points="4 14 10 14 10 20" /><polyline points="20 10 14 10 14 4" /><path d="M14 10l7-7M3 21l7-7" /></>,
  darkMode: () => <path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z" />,
  zoomOut: () => <><circle cx="11" cy="11" r="8" /><path d="M8 11h6" /></>,
  zoomIn: () => <><circle cx="11" cy="11" r="8" /><path d="M11 8v6M8 11h6" /></>,
  undo: () => <><polyline points="8 4 3 9 8 14" /><path d="M3 9h11a6 6 0 010 12h-3" /></>,
  redo: () => <><polyline points="16 4 21 9 16 14" /><path d="M21 9H10a6 6 0 000 12h3" /></>,
  preferences: () => <><circle cx="12" cy="12" r="3" /><path d="M12 2v4M12 18v4M2 12h4M18 12h4M5 5l2.8 2.8M16.2 16.2L19 19M19 5l-2.8 2.8M7.8 16.2L5 19" /></>,
  feedback: () => <path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z" />,
  about: () => <><circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" /></>,
  markup: () => <><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7" /><path d="M18.5 2.5a2.1 2.1 0 013 3L12 15l-4 1 1-4 9.5-9.5z" /></>,
  select: () => <path d="M4 3l7 17 2.5-7.5L21 10z" />,
  pen: () => <path d="M4 20l1-5L16 4l4 4L9 19z" />,
  marker: () => <><path d="M9 14l-3-3 9-8 5 5-8 9z" /><path d="M6 11l-2 6 3 0 2-3M3 21h18" /></>,
  highlight: () => <rect x="3" y="9" width="18" height="7" fill="currentColor" fill-opacity="0.35" />,
  cloud: () => <path d="M7 18a4 4 0 01-1-7.9A6 6 0 0117.6 9 4.5 4.5 0 0117 18z" />,
  textbox: () => <><rect x="3" y="4" width="18" height="16" /><path d="M8 9V8h8v1M12 8v8" /></>,
  text: () => <path d="M5 7V5h14v2M12 5v14M9 19h6" />,
  comment: () => <path d="M4 3h16v12l-6 6H4zM20 15h-6v6" />,
  signature: () => <path d="M3 17c3 0 5-12 8-12 3 0-3 12 0 12 2 0 2-5 4-5s0 5 2 5 2-2 4-2M3 21h18" />,
  eraser: () => <path d="M7 20l-5-5L13 4l7 7-9 9zM7 20h14M8 9l7 7" />,
};

export default function MobielIcoon(props) {
  const maat = () => props.maat || 22;
  return (
    <svg
      width={maat()} height={maat()} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"
    >
      {PADEN[props.naam]?.()}
    </svg>
  );
}
