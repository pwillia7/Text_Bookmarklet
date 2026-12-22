// Typefaces for the appearance settings. All are bundled (no font CDN), so
// they work offline once loaded; the browser only downloads the files of the
// face in use. Each material has a face that suits it; "Match material"
// follows the material, and Classic keeps the system fonts.

import '@fontsource-variable/literata/opsz.css';
import '@fontsource-variable/literata/opsz-italic.css';
import '@fontsource-variable/inter/opsz.css';
import '@fontsource-variable/inter/opsz-italic.css';
import '@fontsource-variable/ibm-plex-sans/wght.css';
import '@fontsource-variable/ibm-plex-sans/wght-italic.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/400-italic.css';
import '@fontsource/ibm-plex-mono/500.css';
import '@fontsource/ibm-plex-mono/600.css';
import '@fontsource-variable/rubik/wght.css';
import '@fontsource-variable/rubik/wght-italic.css';

// `sample` is the CSS font-family used to draw the option's own name.
export const FONTS = [
    { id: 'auto', name: 'Match material' },
    { id: 'system', name: 'System', sample: 'ui-sans-serif, system-ui, sans-serif' },
    { id: 'literata', name: 'Literata', sample: '"Literata Variable", Georgia, serif' },
    { id: 'inter', name: 'Inter', sample: '"Inter Variable", system-ui, sans-serif' },
    { id: 'plex', name: 'IBM Plex', sample: '"IBM Plex Sans Variable", system-ui, sans-serif' },
    { id: 'plex-mono', name: 'Plex Mono', sample: '"IBM Plex Mono", ui-monospace, monospace' },
    { id: 'rubik', name: 'Rubik', sample: '"Rubik Variable", system-ui, sans-serif' }
];

// Paper: a book face made for long reading on screens. Glass: a clean,
// precise sans. Metal: an engineering sans with monospaced titles, like
// labels on an instrument. Plastic: a grotesque with softly rounded corners,
// as if moulded.
export const MATERIAL_FONTS = { off: 'system', paper: 'literata', glass: 'inter', metal: 'plex', plastic: 'rubik' };

export function fontById(id) {
    return FONTS.find((f) => f.id === id) || null;
}

// The face actually in use for a font setting and material.
export function effectiveFont(fontId, materialId) {
    if (fontId && fontId !== 'auto' && fontById(fontId)) return fontId;
    return MATERIAL_FONTS[materialId] || 'system';
}
