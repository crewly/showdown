// Flat, one-colour signs for the match display, drawn on a 24 by 24 grid in the logo's hard-edged shapes.
import type { AbilityId, CharId } from '../shared/characters.ts';
import type { GadgetId } from '../shared/gadgets.ts';

const BOLT = 'M14 1 4 14h6l-2 9 12-14h-7z';
export const ICONS: Record<GadgetId | AbilityId | `ult-${CharId}` | 'fire' | 'jump' | 'crouch' | 'alt' | 'reload' | 'swap' | 'leanL' | 'leanR' | 'menu', string> = {
  // Gadgets
  wall: 'M2 5h9v6H2zM13 5h9v6h-9zM2 13h5v6H2zM9 13h7v6H9zM18 13h4v6h-4z',
  smoke: 'M7 20a5 5 0 0 1-1-9.9A6 6 0 0 1 17.6 8 5.5 5.5 0 0 1 17 20z',
  breach: 'M5 9h14v12H5zM10 3h4v4h-4zM16 1l2 2 3-1-1 3 2 2h-4zM8 12v2h8v-2zM8 16v2h8v-2z',
  decoy: 'M8 2h5v5H8zM5 9h11v7h-2v6H7v-6H5zM18 4h2v4h-2zM18 10h3v7h-2v5h-3v-3h2z',
  sensor: 'M9.5 9.5h5v5h-5zM3 3h6v2.5H5.5V9H3zM15 3h6v6h-2.5V5.5H15zM3 15h2.5v3.5H9V21H3zM18.5 15H21v6h-6v-2.5h3.5z',
  beacon: 'M12 1l5 7h-3.5v6h-3V8H7zM3 13h3v5h12v-5h3v8H3z',
  gravity: 'M4 9l8-7 8 7v4l-8-7-8 7zM4 17l8-7 8 7v4l-8-7-8 7z',
  scanner: 'M12 12L21 5a11.5 11.5 0 1 1-4-3.5L15.5 4A8.5 8.5 0 1 0 19 7z',
  phase: 'M3 3h8v18H3zM13 3h2v3h-2zM13 8h2v3h-2zM13 13h2v3h-2zM13 18h2v3h-2zM17 5h2v3h-2zM17 11h2v3h-2zM17 16h2v3h-2zM20.5 8h1.5v3h-1.5zM20.5 14h1.5v3h-1.5z',
  pad: 'M12 2l7 8h-4v5H9v-5H5zM2 17h20v4H2z',
  // Abilities
  dash: 'M2 5h6l6 7-6 7H2l6-7zM12 5h5l6 7-6 7h-5l6-7z',
  fabricate: 'M3 3h18v18H3zM10.5 7v3.5H7v3h3.5V17h3v-3.5H17v-3h-3.5V7z',
  pulse: 'M1 11h5l3-8 5 14 2.5-6H23v3h-4.5L14 23 9 9l-1 5H1z',
  veil: 'M2 4h20v3H2zM5 9.5h17v3H5zM2 15h15v3H2zM8 20h14v2H8z',
  swap: 'M7 2v4h14v4H7v4L1 8zM17 10v4H3v4h14v4l6-6z',
  // Ultimates
  'ult-vex': BOLT,
  'ult-mason': 'M2 4h4v3h4V4h4v3h4V4h4v17h-7v-6H9v6H2z',
  'ult-iris': 'M12 5c5 0 9 3.5 11 7-2 3.5-6 7-11 7S3 15.5 1 12c2-3.5 6-7 11-7zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  'ult-haze': 'M14 2a10 10 0 1 0 8 14A9 9 0 0 1 14 2z',
  'ult-wisp': 'M9.5 2h5v5h-5zM7 9h10v7h-2v6H9v-6H7zM2 5h3v4H2zM1 11h4v9H2v-4H1zM19 5h3v4h-3zM19 11h4v5h-1v4h-3z',
  // Touch controls
  fire: 'M10.5 1h3v5h-3zM10.5 18h3v5h-3zM1 10.5h5v3H1zM18 10.5h5v3h-5zM10 10h4v4h-4z',
  jump: 'M12 3l9 9h-5.5v9h-7v-9H3z',
  crouch: 'M12 17L4 9h5V3h6v6h5zM3 19h18v3H3z',
  alt: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 3a7 7 0 1 1 0 14 7 7 0 0 1 0-14zM11 7h2v4h4v2h-4v4h-2v-4H7v-2h4z',
  reload: 'M12 3a9 9 0 1 0 9 9h-3.5A5.5 5.5 0 1 1 12 6.5V11l8-6-8-5z',
  leanL: 'M10 22h9v-6l-5-7a4 4 0 1 0-4 2zM6 3v3H1V3zM5 9v3H1V9z',
  leanR: 'M14 22H5v-6l5-7a4 4 0 1 1 4 2zM18 3v3h5V3zM19 9v3h4V9z',
  menu: 'M3 4h18v4H3zM3 10h18v4H3zM3 16h18v4H3z',
};
export type IconId = keyof typeof ICONS;
export function icon(id: IconId): SVGSVGElement {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS(s.namespaceURI, 'path') as SVGPathElement;
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.classList.add('ico'); p.setAttribute('d', ICONS[id]); p.setAttribute('fill-rule', 'evenodd'); p.setAttribute('fill', 'currentColor'); s.append(p); return s;
}
