// De stijl van de leesweergave binnen het boek (in de iframe). Staat NA de
// stijl van het boek zelf, zodat tekstgrootte, regelbreedte en thema van de
// lezer winnen. Variabelen komen van het html-element: --schaal, --breedte.

export const THEMA_KLEUREN = {
  licht: { bg: '#ffffff', fg: '#1a1a1a', link: '#0b57d0', markering: '#fff3a3', actief: '#ffb74d' },
  sepia: { bg: '#f4ecd8', fg: '#433422', link: '#7a4a12', markering: '#f0d98a', actief: '#e8a33d' },
  donker: { bg: '#1e1e1e', fg: '#d4d4d4', link: '#7db4ff', markering: '#5c5420', actief: '#a8731a' },
};

const themaRegels = (naam, k, dwingen) => `
html[data-thema="${naam}"] { background: ${k.bg}; color: ${k.fg}; }
html[data-thema="${naam}"] body { background: ${k.bg} !important; color: ${k.fg} !important; }
html[data-thema="${naam}"] a { color: ${k.link}; }
html[data-thema="${naam}"] mark.epub-treffer { background: ${k.markering}; color: inherit; }
html[data-thema="${naam}"] mark.epub-treffer.epub-actief { background: ${k.actief}; }
${dwingen ? `html[data-thema="${naam}"] #epub-inhoud * { color: inherit !important; background-color: transparent !important; border-color: currentColor; }
html[data-thema="${naam}"] #epub-inhoud img, html[data-thema="${naam}"] #epub-inhoud svg { background-color: #ffffff !important; }` : ''}`;

export const LEZER_CSS = `
html { overflow-x: hidden; -webkit-text-size-adjust: 100%; }
body { margin: 0; padding: 28px 24px 72px; line-height: 1.6 !important; font-family: serif; font-size: 18px; box-sizing: border-box; }
#epub-inhoud { zoom: var(--schaal, 1); max-width: calc(var(--breedte, 680px) / var(--schaal, 1)); margin: 0 auto; overflow-wrap: anywhere; word-wrap: break-word; }
#epub-inhoud img, #epub-inhoud svg, #epub-inhoud video, #epub-inhoud canvas { max-width: 100% !important; height: auto; }
#epub-inhoud table { max-width: 100%; }
#epub-inhoud pre { white-space: pre-wrap; }
#epub-inhoud * { box-sizing: border-box; }
#epub-inhoud p, #epub-inhoud li { line-height: inherit; }
mark.epub-treffer { padding: 0; }
${themaRegels('licht', THEMA_KLEUREN.licht, false)}
${themaRegels('sepia', THEMA_KLEUREN.sepia, true)}
${themaRegels('donker', THEMA_KLEUREN.donker, true)}
`;
