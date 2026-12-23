// Turns keyboard, mouse or touch into the same button bits and view angles.
import { B } from '../shared/player.ts';
import { clamp, wrap } from '../shared/math.ts';
import type { Settings, Action } from './settings.ts';

const BITS: Partial<Record<Action, number>> = { fwd: B.FWD, back: B.BACK, left: B.LEFT, right: B.RIGHT, jump: B.JUMP, crouch: B.CROUCH, sprint: B.SPRINT, reload: B.RELOAD, ability: B.ABILITY, ult: B.ULT, walk: B.WALK, leanL: B.LEANL, leanR: B.LEANR, g1: B.G1, g2: B.G2 };
export class Input {
  /** While set, the pointer moves over a board seen from above instead of turning the view. */
  board: { tap(x: number, y: number): void; drag(dx: number, dy: number): void; pinch(k: number, dx: number, dy: number): void } | null = null; cx = 0; cy = 0; private fingers = new Map<number, { x: number; y: number }>(); private moved = false;
  yaw = 0; pitch = 0; dx = 0; dy = 0; slot = -1; active = false; scale = 1; friction = 1; onAction: (a: Action | 'place' | 'remove' | `item${number}` | 'wheel+' | 'wheel-') => boolean = () => false; onLockLost = () => {}; locked = false; touch: boolean;
  private keys = new Set<Action>(); private mouse = 0; private tap = 0; private stick = { id: -1, x: 0, y: 0, dx: 0, dy: 0 }; private looks = new Map<number, { x: number; y: number }>(); private tbits = 0; private crouchOn = false; private held = 0; private noLock = false; private off: (() => void)[] = [];
  constructor(private el: HTMLElement, private s: Settings, touch: boolean) {
    this.touch = touch; const on = <K extends keyof WindowEventMap>(t: EventTarget, k: K | string, f: (e: any) => void, o?: AddEventListenerOptions) => { t.addEventListener(k, f, o); this.off.push(() => t.removeEventListener(k, f, o)); };
    on(window, 'keydown', (e: KeyboardEvent) => { if (!this.active || (e.target as HTMLElement).tagName === 'INPUT') return; if (['Tab', 'Space', 'AltLeft', 'Slash', 'Quote'].includes(e.code) || (e.ctrlKey && e.code !== 'KeyC')) e.preventDefault(); if (e.repeat) return; if (/^Digit\d$/.test(e.code) && this.onAction(`item${+e.code[5]}`)) return; for (const a in this.s.binds) if (this.s.binds[a as Action] === e.code) this.press(a as Action); });
    on(window, 'keyup', (e: KeyboardEvent) => { for (const a in this.s.binds) if (this.s.binds[a as Action] === e.code) this.keys.delete(a as Action); });
    on(window, 'blur', () => { this.release(); });
    on(document, 'pointerlockchange', () => { const l = document.pointerLockElement === el; if (this.locked && !l) { this.locked = false; this.release(); this.onLockLost(); } this.locked = l; });
    on(document, 'mousemove', (e: MouseEvent) => { if (this.touch) return; if (this.locked) { this.cx = clamp(this.cx + e.movementX, 0, innerWidth - 1); this.cy = clamp(this.cy + e.movementY, 0, innerHeight - 1); } else { this.cx = e.clientX; this.cy = e.clientY; } if (this.board) return; if (this.active && (this.locked || this.noLock) && !this.touch) this.turn(e.movementX, e.movementY, 0.00115 * this.s.sens); });
    on(el, 'mousedown', (e: MouseEvent) => { if (!this.active || this.touch) return; if (!this.locked && !this.noLock) { this.lock(); if (!this.board) return; } if (this.board && this.locked) { const b = document.elementsFromPoint(this.cx, this.cy).find((q) => q.closest('button'))?.closest('button'); if (b) { if (e.button === 0) b.click(); return; } } if (e.button === 0) { if (!this.onAction('place')) { this.mouse |= B.FIRE; this.tap |= B.FIRE; } } if (e.button === 2) { if (this.onAction('remove')) return; if (this.s.aimToggle) this.flip(B.ALT); else this.mouse |= B.ALT; } });
    on(window, 'mouseup', (e: MouseEvent) => { if (e.button === 0) this.mouse &= ~B.FIRE; if (e.button === 2) this.mouse &= ~B.ALT; }); on(el, 'contextmenu', (e: Event) => e.preventDefault());
    on(el, 'wheel', (e: WheelEvent) => { if (this.active) { e.preventDefault(); this.onAction(e.deltaY > 0 ? 'wheel+' : 'wheel-'); } }, { passive: false });
    // Touch: left third is the stick, the rest turns the view. Buttons are separate elements.
    on(el, 'touchstart', (e: TouchEvent) => { if (!this.active) return; e.preventDefault(); this.touch = true; if (this.board) { if (!this.fingers.size) this.moved = false; for (const t of e.changedTouches) this.fingers.set(t.identifier, { x: t.clientX, y: t.clientY }); if (this.fingers.size > 1) this.moved = true; return; } for (const t of e.changedTouches) if (t.clientX < innerWidth * 0.38 && this.stick.id < 0) this.stick = { id: t.identifier, x: t.clientX, y: t.clientY, dx: 0, dy: 0 }; else this.looks.set(t.identifier, { x: t.clientX, y: t.clientY }); }, { passive: false });
    on(window, 'touchmove', (e: TouchEvent) => { if (!this.active) return; if (this.board) { this.boardMove(e); return; } for (const t of e.changedTouches) { if (t.identifier === this.stick.id) { let dx = t.clientX - this.stick.x, dy = t.clientY - this.stick.y; const l = Math.hypot(dx, dy), m = 62; if (l > m) { this.stick.x += (dx * (l - m)) / l; this.stick.y += (dy * (l - m)) / l; dx *= m / l; dy *= m / l; } this.stick.dx = dx / m; this.stick.dy = dy / m; } const q = this.looks.get(t.identifier); if (q) { this.turn(t.clientX - q.x, t.clientY - q.y, 0.0052 * this.s.touchSens * this.friction); q.x = t.clientX; q.y = t.clientY; } } }, { passive: false });
    const end = (e: TouchEvent) => { for (const t of e.changedTouches) if (this.fingers.delete(t.identifier) && !this.moved && this.board && e.type === 'touchend') this.board.tap(t.clientX, t.clientY); for (const t of e.changedTouches) { if (t.identifier === this.stick.id) this.stick = { id: -1, x: 0, y: 0, dx: 0, dy: 0 }; this.looks.delete(t.identifier); } }; on(window, 'touchend', end); on(window, 'touchcancel', end);
  }
  /** One finger drags, two fingers zoom and move the view. */
  private boardMove(e: TouchEvent) {
    const f = this.fingers, sum = () => { const p = [...f.values()].slice(0, 2); return { x: (p[0].x + (p[1] ?? p[0]).x) / 2, y: (p[0].y + (p[1] ?? p[0]).y) / 2, d: p[1] ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 0 }; };
    if (!f.size) return; const a = sum(); let any = false;
    for (const t of e.changedTouches) { const q = f.get(t.identifier); if (!q) continue; if (!this.moved && Math.hypot(t.clientX - q.x, t.clientY - q.y) < 7) continue; this.moved = any = true; q.x = t.clientX; q.y = t.clientY; }
    if (!any) return; const b = sum(); if (f.size > 1) this.board!.pinch(a.d > 20 ? b.d / a.d : 1, b.x - a.x, b.y - a.y); else this.board!.drag(b.x - a.x, b.y - a.y);
  }
  get stickView() { return this.stick; }
  /** Connects an on-screen button. Dragging from it also turns the view, so the thumb never has to lift. */
  button(el: HTMLElement, a: Action | 'fire' | 'alt' | 'place' | 'remove', mode: 'hold' | 'tap' | 'toggle' = 'hold') {
    const bit = a === 'fire' ? B.FIRE : a === 'alt' ? B.ALT : (BITS[a as Action] ?? 0);
    el.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); const t = e.changedTouches[0]; if (mode === 'hold') this.looks.set(t.identifier, { x: t.clientX, y: t.clientY }); if (mode === 'toggle') { if (bit & (B.LEANL | B.LEANR)) { const was = this.tbits & bit; this.tbits &= ~(B.LEANL | B.LEANR); this.tbits |= was; document.querySelectorAll('.tb.leanL.on,.tb.leanR.on').forEach((q) => { if (q !== el) q.classList.remove('on'); }); } this.tbits ^= bit; el.classList.toggle('on', !!(this.tbits & bit)); return; } el.classList.add('on'); if (bit) { this.tbits |= bit; this.tap |= bit; } else this.press(a as Action); }, { passive: false });
    const up = (e: TouchEvent) => { e.preventDefault(); if (mode === 'toggle') return; el.classList.remove('on'); this.tbits &= ~bit; }; el.addEventListener('touchend', up); el.addEventListener('touchcancel', up);
  }
  /** Lean and aim can stay on until pressed again. Leaning one way ends leaning the other way. */
  private flip(bit: number) { const on = !(this.held & bit); if (bit !== B.ALT) this.held &= ~(B.LEANL | B.LEANR); this.held = on ? this.held | bit : this.held & ~bit; }
  private press(a: Action) { if (this.onAction(a)) return; if ((a === 'leanL' || a === 'leanR') && this.s.leanToggle) { this.flip(BITS[a]!); return; } this.keys.add(a); if (BITS[a]) this.tap |= BITS[a]!; if (a === 'w1') this.slot = 0; if (a === 'w2') this.slot = 1; if (a === 'w3') this.slot = 2; }
  turn(mx: number, my: number, k: number) { if (Math.abs(mx) > 900 || Math.abs(my) > 900) return; const x = mx * k * this.scale, y = my * k * this.scale; this.yaw = wrap(this.yaw - x); this.pitch = clamp(this.pitch - y, -1.54, 1.54); this.dx += x; this.dy += y; }
  lock() { if (this.touch) return; try { const p = this.el.requestPointerLock({ unadjustedMovement: true } as any) as unknown as Promise<void> | undefined; p?.catch?.(() => { try { const q = this.el.requestPointerLock() as unknown as Promise<void> | undefined; q?.catch?.(() => { this.noLock = true; }); } catch { this.noLock = true; } }); } catch { this.noLock = true; } }
  unlock() { this.locked = false; if (document.pointerLockElement) document.exitPointerLock(); this.release(); }
  release() { this.keys.clear(); this.mouse = this.tap = this.tbits = this.held = 0; this.stick = { id: -1, x: 0, y: 0, dx: 0, dy: 0 }; this.looks.clear(); this.fingers.clear(); document.querySelectorAll('.tb.on').forEach((e) => e.classList.remove('on')); }
  /** Buttons for this tick. A quick tap between two ticks still counts for one. */
  bits(): number { let b = this.mouse | this.tbits | this.tap | this.held; this.tap = 0; for (const a of this.keys) b |= BITS[a] ?? 0; const s = this.stick; if (s.id >= 0) { const l = Math.hypot(s.dx, s.dy); if (l > 0.22) { const a = Math.round(Math.atan2(s.dx, -s.dy) / (Math.PI / 4)); b |= [B.FWD, B.FWD | B.RIGHT, B.RIGHT, B.BACK | B.RIGHT, B.BACK][Math.abs(a)] ?? 0; if (a < 0 && Math.abs(a) < 4) b = (b & ~B.RIGHT) | B.LEFT; if (l > 0.92 && Math.abs(a) <= 1) b |= B.SPRINT; else if (l < 0.6) b |= B.WALK; } } if (!this.active) return 0; if ((b & (B.JUMP | B.SPRINT)) && !this.touch) this.held = 0; return b; }
  destroy() { for (const f of this.off) f(); this.unlock(); }
}
