// Interface sounds for every control on the page, wired once here so that new screens get them for free.
// Mouse: a tick on the way in, a press on the way down. Keyboard: a tick on focus, a press on activation.
// Touch has no hover, so the finger landing ticks and the finished tap presses.
import type { Sound } from './audio.ts';

const CONTROL = 'button,summary,select,input,.setgrid label';
const find = (t: EventTarget | null): HTMLElement | null => { const e = t instanceof Element ? t.closest<HTMLElement>(CONTROL) : null; return e && !(e as HTMLButtonElement).disabled ? e : null; };
const heavy = (e: Element) => e.matches('.go:not(.alt)');

let hushed = false;
/** Moves focus without a sound, for screens that redraw themselves. */
export function refocus(e?: HTMLElement) { hushed = true; e?.focus({ preventScroll: true }); hushed = false; }

export function wireUiSounds(snd: Sound) {
  let over: HTMLElement | null = null, x = -1, y = -1, pressed = -1e9;
  const tick = (e: Element) => snd.uiTick(e.matches('.on,[aria-pressed=true]')), press = (e: Element) => { pressed = performance.now(); snd.uiPress(heavy(e)); };
  // Browsers only allow audio after a click, a tap or a key
  for (const k of ['pointerdown', 'touchend', 'keydown'] as const) addEventListener(k, () => snd.start(), { capture: true, passive: true });
  addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse') return; const c = find(e.target), still = e.clientX === x && e.clientY === y; x = e.clientX; y = e.clientY;
    // A screen that redraws under a resting pointer is not a new hover
    if (c && c !== over && !still) tick(c); over = c;
  }, true);
  addEventListener('pointermove', (e) => { x = e.clientX; y = e.clientY; }, { capture: true, passive: true });
  addEventListener('pointerdown', (e) => { x = e.clientX; y = e.clientY; const c = find(e.target); if (!c) return; if (e.pointerType === 'mouse') { if (e.button === 0) press(c); } else tick(c); }, true);
  addEventListener('click', (e) => { const c = find(e.target); if (c && performance.now() - pressed > 350) press(c); }, true);
  addEventListener('focusin', (e) => { const c = find(e.target); if (!hushed && c?.matches(':focus-visible') && !c.matches('input:not([type=range]):not([type=checkbox])') && performance.now() - pressed > 120) tick(c); });
  // The build screen draws its own cursor while the mouse is locked, so it reports what it points at
  addEventListener('ui-aim', (e) => { const c = find(e.target); if (c) tick(c); });
}
