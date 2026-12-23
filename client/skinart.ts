// The look of each skin, written as shader code. Each one paints colour, roughness, metal, relief and glow.
// Coordinates are gun units (about 1 cm): q.x runs along the barrel, q.y goes up and folds over the top, so a
// pattern continues across edges and is the same on both sides. #rrggbb inside the code is turned into a colour.
import type { SkinId } from '../shared/skins.ts';

export type Zone = 'main' | 'dark' | 'metal' | 'grip';
export type Finish = [color: number, rough: number, metal: number];
export interface Art { cover: Zone[]; trim: Record<Zone, Finish>; code: string; live?: boolean } // live: moves with time

export const COMMON = /* glsl */ `
struct Surf { vec3 c; float r; float m; vec3 e; float h; };
float px; // size of a screen pixel in pattern units, for smooth edges
float h1(vec2 p){ vec3 a = fract(vec3(p.xyx) * .1031); a += dot(a, a.yzx + 33.33); return fract((a.x + a.y) * a.z); }
vec2 h2(vec2 p){ vec3 a = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); a += dot(a, a.yzx + 33.33); return fract((a.xx + a.yz) * a.zy); }
float ns(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h1(i), h1(i + vec2(1, 0)), f.x), mix(h1(i + vec2(0, 1)), h1(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 4; i++) { s += a * ns(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3; a *= .5; } return s / .9375; }
float on(float d, float k){ return smoothstep(-px * k, px * k, d); } // 1 where d > 0; k: pattern scale
mat2 rot(float a){ float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
// Cells: x distance to the point, y distance to the border, zw cell id
vec4 cells(vec2 p, float j){ vec2 n = floor(p), f = fract(p), mg = vec2(0), mr = vec2(0); float md = 9.; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(x, y), r = g + .5 + (h2(n + g) - .5) * j - f; float d = dot(r, r); if (d < md) { md = d; mr = r; mg = g; } }
  float e = 9.; for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) { vec2 g = mg + vec2(x, y), r = g + .5 + (h2(n + g) - .5) * j - f; if (dot(mr - r, mr - r) > 1e-5) e = min(e, dot(.5 * (mr + r), normalize(r - mr))); } return vec4(sqrt(md), e, n + mg); }
// Overlapping scales: xy offset from the scale's centre, zw id
vec4 scales(vec2 u){ float r0 = floor((u.y - .5) * 4.) + 1.; for (int i = 0; i < 4; i++) { float r = r0 + float(i), o = mod(r, 2.) * .5, c = floor(u.x - o) + .5 + o; vec2 d = u - vec2(c, r * .25); if (dot(d, d) < .25) return vec4(d, c, r); } return vec4(0, 0, 0, 0); }
float seg(vec2 p, vec2 a, vec2 b){ vec2 q = p - a, d = b - a; return length(q - d * clamp(dot(q, d) / dot(d, d), 0., 1.)); }
`;

const S: Finish = [0x4b545b, 0.34, 0.75], D: Finish = [0x23272b, 0.55, 0.35], G: Finish = [0x2c2a29, 0.82, 0];
const trim = (t: Partial<Record<Zone, Finish>> = {}) => ({ main: S, dark: D, metal: S, grip: G, ...t });
const ALL: Zone[] = ['main', 'dark', 'metal', 'grip'], BODY: Zone[] = ['main', 'dark', 'metal'], TWO: Zone[] = ['main', 'metal'];

// Inside: q pattern position, p and n gun-space position and normal, z zone (0 main, 1 dark, 2 metal, 3 grip),
// t seconds, nv how squarely the surface faces the eye, V direction to the eye, s the result.
export const ART: Record<SkinId, Art> = {
  verdigris: { cover: BODY, trim: trim({ grip: [0x3a241b, 0.7, 0] }), code: `
    float run = ns(vec2(q.x * 2.6, q.y * .35)), k = fbm(q * .75 + 3.) * .75 + run * .35 + (z == 1. ? .14 : 0.) - .05 * p.y, g = smoothstep(.52, .66, k), g2 = smoothstep(.6, .8, k + .12 * ns(q * 9.));
    vec3 cu = mix(#8a4526, #d98a5a, fbm(q * vec2(.4, 3.))); cu = mix(cu, #5a2a26, smoothstep(.42, .53, k) * .75);
    s.c = mix(cu, mix(#1f6f63, #6fb9a2, ns(q * 5.) * .6 + ns(q * 17.) * .4), g); s.c = mix(s.c, #c4e6d6, g2 * .22);
    s.m = 1. - g; s.r = mix(.26 + .12 * ns(q * 8.), .92, g); s.h = g * .05 + g * ns(q * 14.) * .035;` },

  nightcourt: { cover: BODY, trim: trim({ grip: [0x0e1430, 0.35, 0.1] }), code: `
    vec2 u = q / 2.5; vec4 f = scales(u); float a = atan(f.x, f.y), r = length(f.xy), k = .4;
    float ray = abs(fract(a * 3.5 / 3.14159 * 2. + .5) - .5) * r * .9, gold = 0.;
    gold = max(gold, on(.012 - ray, k) * on(r - .13, k) * on(.33 - r, k)); gold = max(gold, on(.017 - abs(r - .48), k)); gold = max(gold, on(.009 - abs(r - .42), k)); gold = max(gold, on(.009 - abs(r - .345), k)); gold = max(gold, on(.1 - r, k) * on(r - .06, k)); gold = max(gold, on(.03 - r, k));
    float bead = length(vec2((fract(a * 5.09) - .5) / 5.09 * r, r - .383)); gold = max(gold, on(.013 - bead, k));
    vec3 en = mix(#0a1033, #1b2f7a, pow(r * 2., 2.)) * (.8 + .5 * h1(f.zw)); s.c = mix(en, #f0bd57, gold); s.m = gold; s.r = mix(.12, .24, gold); s.h = gold * .045;` },

  kilnheart: { live: true, cover: BODY, trim: trim({ grip: [0x15110f, 0.6, 0.1] }), code: `
    vec2 w = q + vec2(ns(q * .9), ns(q * .9 + 8.)) * .9; vec4 a = cells(w * .62, .95), b = cells(w * 1.7 + 4., .9);
    float heat = .55 + .45 * sin(t * .7 + q.x * .35 + ns(q * .5 + t * .12) * 5.), flow = fbm(q * 1.4 - vec2(t * .28, t * .1));
    float c1 = a.y + (ns(q * 6.) - .5) * .05, wide = smoothstep(.095, .012, c1), glow = smoothstep(.42, 0., c1), c2 = smoothstep(.05, .0, b.y) * smoothstep(.45, .1, c1);
    vec3 lava = mix(#d4200a, #ffb02e, smoothstep(.3, .7, flow)); lava = mix(lava, #fff1c0, smoothstep(.62, .85, flow) * wide);
    s.c = mix(mix(#16110f, #2c211d, ns(q * 3.)), #3a0a04, max(wide, c2)); s.r = mix(.16 + .25 * ns(q * 5.), .8, wide); s.m = .1;
    s.e = lava * (wide * (1.1 + 1.6 * heat) + c2 * .5 * heat) + #ff3a0a * glow * glow * .16 * heat; s.h = (1. - wide) * .1 - c2 * .03 + .02 * ns(q * 9.);` },

  lobbyfloor: { cover: ['main', 'metal'], trim: trim({ dark: [0xb98c4c, 0.3, 0.8], grip: [0x2f4a47, 0.55, 0] }), code: `
    vec3 base = z == 1. ? #3c4446 : #ece4d6; s.c = base * (.94 + .1 * ns(q * 12.)); s.r = .16; s.m = 0.;
    for (int i = 0; i < 3; i++) { float k = i == 0 ? 1.5 : i == 1 ? 2.7 : 5.; vec4 c = cells(q * k + float(i) * 13.7, .85); float id = h1(c.zw + float(i) * 9.), sh = on(c.y - .07 - .12 * h1(c.zw + 3.), k) * step(.3, id);
      vec3 col = id < .45 ? #c9563c : id < .6 ? #2f6f6a : id < .74 ? #e0a84a : id < .88 ? #6d7478 : #fbf7ee; s.c = mix(s.c, col * (.88 + .24 * h1(c.zw + 5.)), sh); }
    float br = abs(fract(q.x / 5.2 + .3) - .5) * 5.2, st = on(.07 - br, 1.); s.c = mix(s.c, #d3a65a, st); s.m = st; s.r = mix(s.r, .25, st); s.h = st * .02;` },

  siteplan: { cover: ['main', 'metal'], trim: trim({ dark: [0x20407e, 0.5, 0.1], grip: [0x20407e, 0.75, 0] }), code: `
    vec2 u = q / 1.7, i = floor(u), f = fract(u); float k = .6, w = 0., thin = 0.; vec3 pap = mix(#f2ecdc, #e6dcc2, fbm(q * .6)); pap *= .97 + .05 * ns(q * 22.);
    float L = step(.42, h1(i)), B = step(.42, h1(i + 57.)), R = step(.42, h1(i + vec2(1, 0))), Tp = step(.42, h1(i + vec2(0, 1) + 57.));
    float dl = f.x, db = f.y, dr = 1. - f.x, dt2 = 1. - f.y; w = max(max(L * on(.05 - dl, k), B * on(.05 - db, k)), max(R * on(.05 - dr, k), Tp * on(.05 - dt2, k)));
    float hat = h1(i + 21.); if (hat > .72) thin = max(thin, on(.02 - abs(fract((f.x + f.y) * 4.) - .5) / 4., k) * .55); if (hat < .22) { float a = length(f - .06); thin = max(thin, on(.012 - abs(a - .5), k)); thin = max(thin, on(.012 - abs(f.x - .06), k) * step(f.y, .56)); }
    float room = h1(i + 88.); vec3 c = mix(pap, room > .8 ? #a8cbe0 : room > .68 ? #f0c9b4 : pap, .8); c = mix(c, #2c56a4, thin); float dim = on(.018 - abs(fract(q.y / 3.4 + .22) - .5) * 2., k) + on(.014 - abs(fract(q.x / 5.1) - .5) * 3., k); c = mix(c, #d5432f, clamp(dim, 0., 1.) * .8); s.c = mix(c, #1c2b55, w); s.r = .72; s.m = 0.; s.h = w * .012;` },

  herringrun: { cover: ALL, trim: trim(), code: `
    vec4 f = scales((q.yx * vec2(1., .62) + .1) / .8); float r = length(f.xy), id = h1(f.zw), k = 1.3, film = nv * 1.6 + id * .35 + r * .7 + q.x * .03;
    vec3 ir = .5 + .5 * cos(6.283 * (film + vec3(.02, .22, .42))); ir = mix(vec3(dot(ir, vec3(.33))), ir, .62); s.c = mix(#8fa6b4, ir, .68) * (.55 + .75 * smoothstep(.5, .12, r)); float back = smoothstep(1.2, 3.6, p.y + abs(p.x) * .3); s.c = mix(s.c, #17405a, back * .72);
    float rim = on(.05 - (.5 - r), k); s.c = mix(s.c, #1a2c38, rim * .8); s.m = .88; s.r = .2 + .14 * id; s.h = -r * .11;` },

  papernest: { cover: ['main', 'dark'], trim: trim({ metal: [0x2e2620, 0.5, 0.4], grip: [0x4a3826, 0.9, 0] }), code: `
    float w = fbm(q * vec2(.45, .7)) * 3.2 + sin(q.x * 1.1) * .22 + q.y * .62 + q.x * .12, b = w * 2.4, i = floor(b), f = fract(b) , c = h1(vec2(i, 3.)), c2 = h1(vec2(i, 9.));
    vec3 a = c < .3 ? #d9cdb6 : c < .55 ? #a58c6c : c < .8 ? #8a8378 : #6b523a; a = mix(a, #efe6d2, c2 * .25); float fib = ns(vec2(w * 30., q.x * 1.5 + q.y)); s.c = a * a * (.95 + .35 * fib) * mix(.35, 1.06, smoothstep(0., .4, f)); s.c *= .92 + .16 * ns(q * 12.); s.r = .93; s.m = 0.; s.h = f * .06 + fib * .012;` },

  dartfrog: { cover: BODY, trim: trim({ grip: [0x101318, 0.4, 0] }), code: `
    vec2 w = q * .8 + vec2(ns(q * .9), ns(q * .9 + 5.)) * .8; vec4 a = cells(w, .8); float k = .8, blob = a.y - .12 - .12 * h1(a.zw) + .05 * sin(q.x * 3. + a.z), hole = a.x - .11 - .1 * h1(a.zw + 4.);
    float ink = on(blob, k); vec3 y = mix(#ffcf1f, #ff9a12, smoothstep(1.4, -2.6, p.y)); s.c = mix(y, #0b1020, ink); float ring = on(.035 - abs(blob - .06), k); s.c = mix(s.c, #1fa6e8, ring); s.c = mix(s.c, #ffcf1f, ink * on(-hole, k) * step(.45, h1(a.zw + 2.)));
    s.r = .2 + .12 * ns(q * 7.); s.m = 0.; s.h = ink * .02 + .016 * ns(q * 10.);` },

  ambercomb: { cover: BODY, trim: trim({ grip: [0x2a1608, 0.6, 0] }), code: `
    vec2 u = q / .72, g = vec2(1., 1.7320508), a = mod(u, g) - g * .5, b = mod(u - g * .5, g) - g * .5, h = dot(a, a) < dot(b, b) ? a : b, id = u - h; vec2 ab = abs(h); float e = .5 - max(dot(ab, normalize(g)), ab.x), k = 1.4;
    float lv = h1(floor(id * 10. + .5)), wall = on(.075 - e, k), dep = smoothstep(0., .3, e), men = ns(id * .7); lv = mix(lv, men, .45);
    vec3 honey = mix(#3a1002, #f7a51c, smoothstep(.15, .85, lv)); honey = mix(honey, #ffd76a, smoothstep(.12, .0, length(h - vec2(-.13, .16))) * .8); vec3 cap = mix(#e2bd7a, #f3dcab, ns(q * 9.)); float capd = step(.86, h1(floor(id * 10. + .5) + 31.));
    s.c = mix(mix(honey * (.6 + .55 * dep), cap, capd), #b06a14, wall); s.r = mix(mix(.07, .7, capd), .42, wall); s.m = 0.; s.e = honey * (1. - wall) * (1. - capd) * .16 * lv; s.h = wall * .075 + capd * .055 + lv * .02;` },

  wetpaint: { cover: ['main', 'metal'], trim: trim({ dark: [0x2a2320, 0.6, 0.3], grip: [0x2a2320, 0.8, 0] }), code: `
    float lo = -.15 + .3 * ns(vec2(q.x * .5, 2.)), k = 1.; for (int i = 0; i < 2; i++) { float c = q.x * (i == 0 ? 1.15 : 2.1) + float(i) * 7.3, id = floor(c), r = h1(vec2(id, 5. + float(i))), x = (fract(c) - .5) / (i == 0 ? 1.15 : 2.1); float len = r * r * 2.8, wd = .09 + .07 * h1(vec2(id, 1.)); float base = .55 - len; lo = min(lo, max(base + max(abs(x) - wd, 0.) * 16. - (abs(x) < wd ? sqrt(max(wd * wd - x * x, 0.)) : 0.), -9.)); }
    float d = p.y + abs(p.x) * .2 - lo, wet = on(d, k); float str = ns(vec2(q.x * .55, q.y * 13.)) * .6 + ns(vec2(q.x * 1.3, q.y * 31.)) * .4; vec3 gr = mix(#0c5a41, #1c8a63, str); vec3 old = mix(#d9cba8, #b89f72, fbm(q * 1.3)); old = mix(old, #8a4b32, smoothstep(.6, .68, fbm(q * 2.3 + 9.)));
    s.c = mix(old * (.9 + .15 * ns(q * vec2(2., 20.))), gr, wet); s.r = mix(.85, .13 + .16 * str, wet); s.m = 0.; s.h = wet * (.05 + .03 * smoothstep(.3, 0., d)) + str * .018;` },

  welcomemat: { cover: ['main', 'grip', 'metal'], trim: trim({ dark: [0x1f1c1a, 0.85, 0] }), code: `
    vec2 u = q * vec2(3.6, 3.6), i = floor(u), f = fract(u) - .5; float o = mod(i.x + i.y, 2.); vec2 a = o < .5 ? f : f.yx; float bump = (1. - 4. * a.y * a.y) * (.6 + .4 * cos(a.x * 3.14159)); float fib = ns(vec2(a.y * 14., a.x * 2.) + i * 3.7);
    float b = abs(fract(q.y / 3.6 + .18) - .5) * 3.6; vec3 c = mix(#a87b45, #cfa468, h1(i)); c = mix(c, #1f1a18, step(b, .42)); c = mix(c, #b8321f, step(.62, b) * step(b, .86)); float zg = abs(fract(floor(q.x * 3.6) / 8.) * 2. - 1.) * 1.1; if (b > 1.05) c = mix(c, #1f1a18, step(abs(b - 1.15 - zg * .5), .16));
    s.c = c * (.45 + .55 * bump) * (.75 + .45 * fib); s.r = .97; s.m = 0.; s.h = bump * .085 + fib * .03;` },

  chapeldoor: { cover: ['main', 'metal'], trim: trim({ dark: [0x2d3034, 0.45, 0.7], grip: [0x33221a, 0.55, 0] }), code: `
    vec2 w = vec2(q.x, q.y * 1.15); vec4 a = cells(w * .82 + 2., .82); float id = h1(a.zw), k = .82; vec2 c0 = vec2(mod(q.x + 2.6, 6.) - 3., q.y - .7); float ros = length(c0), ang = atan(c0.y, c0.x), sec = floor(ang / .7854), e = a.y;
    if (ros < 1.35) { float sa = abs(fract(ang / .7854) - .5); e = min((.5 - sa) * .7854 * ros, min(1.35 - ros, abs(ros - .5))); id = fract(h1(vec2(sec, 4.)) * .5 + (ros < .5 ? .62 : 0.)); } else e = min(e, (ros - 1.35) * .82);
    vec3 g = id < .2 ? #b5121f : id < .4 ? #0f4fb8 : id < .56 ? #f2a913 : id < .74 ? #0f8a52 : id < .87 ? #7a1fa0 : #e9f0dc; float wv = ns(q * vec2(2., 5.) + id * 40.), lead = on(.055 - e, k);
    g *= .6 + .75 * wv * smoothstep(0., .3, e) + .25; s.c = mix(g, #4a4d50, lead); s.r = mix(.05 + .1 * wv, .5, lead); s.m = lead * .8; s.e = g * (1. - lead) * .2; s.h = lead * .07 + wv * .02;` },

  tapedup: { cover: ['main', 'metal', 'dark'], trim: trim({ grip: [0x2b2a28, 0.95, 0] }), code: `
    s.c = mix(#30363a, #434b50, ns(q * 2.)); s.r = .5; s.m = .4;
    for (int i = 0; i < 6; i++) { float fi = float(i), an = (h1(vec2(fi, 2.)) - .5) * 1.5 + (i % 2 == 0 ? 1.57 : .25); vec2 u = rot(an) * (q + fi * 3.1); float per = 2.7 + fi * .35, wd = .5 + .22 * h1(vec2(fi, 7.)), row = floor(u.y / per), y = (fract(u.y / per) - .5) * per, tear = ns(vec2(y * 9., row + fi)) * .28; float ln = 5. + 4. * h1(vec2(row, fi)), x = mod(u.x + row * 2.3, ln + 1.6) - tear;
      float d = min(wd - abs(y), min(x, ln - x)), m = on(d, 1.), pk = h1(vec2(row, fi + 11.)); vec3 c = pk < .34 ? #e3cf9c : pk < .56 ? #2f78c4 : pk < .78 ? #a9b0b3 : #d8452e; float cr = ns(vec2(u.x * 7., u.y * 1.5 + fi)); c *= .86 + .2 * cr; s.c *= 1. - .4 * smoothstep(-.14, 0., d) * (1. - m); s.c = mix(s.c, c, m); s.r = mix(s.r, pk > .56 && pk < .78 ? .3 : .72, m); s.m = mix(s.m, pk > .56 && pk < .78 ? .35 : 0., m); s.h += m * (.03 + cr * .015); }` },

  geartrain: { cover: ['main', 'dark', 'metal'], trim: trim({ grip: [0x4a2d1c, 0.6, 0] }), code: `
    vec2 u = q / 2.05 + vec2(0., .12), i = floor(u), f = fract(u) - .5; float dir = mod(i.x + i.y, 2.) * 2. - 1., a = atan(f.y, f.x) * dir + (dir > 0. ? .131 : 0.), r = length(f), k = .5, N = 12.; float tooth = smoothstep(-.35, .35, cos(a * N)), edge = .435 + .062 * tooth;
    float body = on(edge - r, k); float sp = abs(fract(a / 6.2832 * 5.) - .5) / 5. * 6.2832 * r, win = on(r - .15, k) * on(.33 - r, k) * on(sp - .045, k); float hub = on(.03 - abs(r - .1), k), bore = on(.045 - r, k); float g = body * (1. - win) * (1. - bore);
    vec3 st = mix(#23282d, #394047, ns(vec2(q.x * .7, q.y * 24.))); vec3 br = mix(#a8752c, #e6b765, .5 + .5 * sin(r * 130.) * .4 + .2 * ns(q * 5.)); s.c = mix(st, br, g); s.c = mix(s.c, #6d4514, hub * .6 * g); s.c *= 1. - .5 * (1. - g) * smoothstep(.06, 0., abs(edge - r)); s.m = .95; s.r = mix(.42, .24, g); s.h = g * .1 + hub * .03;` },

  circuitgarden: { live: true, cover: BODY, trim: trim({ grip: [0x0d2a1e, 0.7, 0] }), code: `
    vec2 u = q / .95, i = floor(u), f = fract(u); float o = step(.5, h1(i)); if (o > .5) f.x = 1. - f.x; float d1 = abs(length(f) - .5), d2 = abs(length(f - 1.) - .5), d = min(d1, d2), k = 1.05, L = length(f) < length(f - 1.) ? 0. : 1.; vec2 c = L < .5 ? f : 1. - f; float an = atan(c.y, c.x);
    float tr = on(.055 - d, k), tr2 = on(.018 - abs(d - .13), k) * .7; vec2 lp = rot(-.785) * (c - vec2(.354)) ; lp.x -= .17 ; float hl = h1(i + L * 17.), leaf = step(.45, hl) * on(.15 - abs(lp.x) - lp.y * lp.y * 14. * .5, k), vein = on(.012 - abs(lp.y), k) * leaf; float pad = length(vec2(f.x - .5, f.y)); pad = min(pad, length(vec2(f.x - .5, f.y - 1.))); pad = min(pad, length(vec2(f.x, f.y - .5))); pad = min(pad, length(vec2(f.x - 1., f.y - .5))); float jn = step(.6, h1(floor(u * 2. + .5) + 3.)) * on(.1 - pad, k), ho = on(.045 - pad, k) * jn;
    float cu = max(max(tr, leaf), max(tr2, jn)); vec3 mk = mix(#06331f, #0c5233, ns(q * 1.1)); s.c = mix(mk, mix(#c06a34, #f2ab6e, ns(q * 3.)), cu); s.c = mix(s.c, #0a1a12, max(ho, vein)); s.m = cu * .95; s.r = mix(.22, .27, cu); s.h = cu * .035;
    float ph = fract(q.x * .085 + ns(q * .35) * .55 + t * .22), pu = smoothstep(.72, .97, ph) * smoothstep(1., .97, ph); s.e = (#6bffb0 * max(tr, jn) * 1.7 + #ffd27a * leaf * .55) * pu;` },

  fieldstitch: { cover: ALL, trim: trim(), code: `
    float row = floor(q.y / 1.75 + .25), off = h1(vec2(row, 1.)) * 3., wx = 2.6 + 1.6 * h1(vec2(row, 2.)); vec2 c = vec2((q.x + off) / wx, q.y / 1.75 + .25), i = vec2(floor(c.x), row), f = fract(c); vec2 e = min(f, 1. - f) * vec2(wx, 1.75); float ed = min(e.x, e.y), id = h1(i + 4.);
    vec3 a = id < .3 ? #7d7a4c : id < .52 ? #b59a68 : id < .7 ? #556b63 : id < .86 ? #a4553a : #d6c8a4; vec2 w = q * 9. ; float wv = .5 + .5 * sin(w.x * 3.14159) * sin(w.y * 3.14159); a *= .8 + .3 * wv * ns(q * 4.) + .1; a *= .85 + .3 * fbm(q * 1.2 + id * 9.);
    float al = e.x < e.y ? q.y : q.x, st = on(.035 - abs(ed - .2), 1.) * on(.32 - abs(fract(al * 2.6) - .5), 2.6); s.c = a * mix(.45, 1., smoothstep(0., .09, ed)); s.c = mix(s.c, #f1e6c8, st); s.r = .95; s.m = 0.; s.h = smoothstep(0., .14, ed) * .06 + wv * .012 + st * .03 - .03 * smoothstep(.09, 0., abs(ed - .2));` },

  tiltyard: { cover: BODY, trim: trim({ grip: [0x4b1013, 0.7, 0] }), code: `
    vec2 u = vec2(q.x / 1.5, q.y / 2.3 + .15), a = vec2(u.x + u.y, u.x - u.y), i = floor(a), f = fract(a); vec2 e = min(f, 1. - f); float d = min(e.x, e.y), ch = mod(i.x + i.y, 2.), k = .62; vec2 n0 = min(f, 1. - f); float v = length(n0), gold = max(on(.035 - d, k), on(.12 - v, k)); vec2 c = f - .5; c = vec2(c.x + c.y, c.x - c.y); float fl = min(length(c * vec2(1., 1.) ) - .07, min(length(vec2(abs(c.x) - .16, c.y)) - .07, length(vec2(c.x, abs(c.y) - .16)) - .07)); float em = on(-fl, k * 1.4);
    vec3 red = mix(#8f0f16, #c4202a, fbm(q * 1.4)), iv = mix(#efe3c4, #fbf4e0, fbm(q * 1.4 + 4.)); s.c = ch < .5 ? red : iv; s.c = mix(s.c, ch < .5 ? #e9bd62 : #14315f, em); s.c *= .95 + .08 * ns(q * vec2(20., 3.)); s.c = mix(s.c, #e2b254, gold); s.m = max(gold, ch < .5 ? em : 0.); s.r = mix(.42, .25, s.m); s.h = gold * .04 + em * .015;` },

  highground: { cover: ['main', 'dark', 'metal'], trim: trim({ grip: [0x33463e, 0.8, 0] }), code: `
    vec2 u = q * .3 + 2.; float e = ns(u) * .62 + ns(u * 2.1 + 5.) * .28 + ns(u * 4.3) * .1, L = e * 22., fw = fwidth(L) + 1e-4, near2 = min(fract(L), 1. - fract(L)), idx = step(abs(mod(floor(L + .5), 5.)), .5), ln = 1. - smoothstep(idx * .08 + .06, idx * .08 + .06 + fw * 1.4, near2);
    vec3 c = e < .33 ? mix(#1f5f86, #7fbcd0, smoothstep(.15, .33, e)) : e < .45 ? mix(#6f9a5c, #b9c47a, smoothstep(.33, .45, e)) : e < .6 ? mix(#d8c884, #c98f56, smoothstep(.45, .6, e)) : mix(#a8613f, #f6efe6, smoothstep(.6, .78, e)); float step5 = floor(L) / 22.; c *= .9 + .25 * (e - step5) * 22. * .5; vec3 ink = e < .33 ? #d7ecf2 : #4b2c1c; s.c = mix(c, ink, ln * (.55 + .4 * idx));
    vec2 g = fract(q / 4.1 + .2) - .5; float gr = on(.012 - min(abs(g.x), abs(g.y)), .25); s.c = mix(s.c, #1b2b30, gr * .5); s.r = .55; s.m = 0.; s.h = floor(L) * .035;` },

  thunderhead: { live: true, cover: BODY, trim: trim({ grip: [0x12161f, 0.7, 0.1] }), code: `
    vec2 u = q * vec2(.3, .5) + vec2(t * .035, 0.); float a = fbm(u + 3.), b = fbm(u * 2. + a * 2.4 - vec2(t * .05, 0.)), lit = fbm(u * 2. + a * 2.4 + vec2(-.08, -.16)), sh = clamp(.5 + (b - lit) * 3.4, 0., 1.);
    vec3 c = mix(#0a0f1c, #44566e, smoothstep(.25, .8, b)); c = mix(c, #a9bccb, sh * smoothstep(.45, .85, b)); s.c = c; s.r = .36; s.m = .15; float beat = floor(t * .8), tk = fract(t * .8), hit = h1(vec2(beat, 1.)), fl = (step(.25, hit) * exp(-tk * 7.) + step(.55, hit) * exp(-abs(tk - .22) * 26.) * .8), cx = mix(-16., 2., h1(vec2(beat, 5.)));
    float near3 = exp(-pow((q.x - cx) / 4.2, 2.)); s.e = #5f8dff * fl * near3 * smoothstep(.3, .75, b) * 1.1; float w = abs(q.y - (ns(vec2(q.x * 1.1, beat * 3.)) - .5) * 3.4 - (ns(vec2(q.x * 4.3, beat)) - .5) * .9), w2 = abs(q.x - cx - (ns(vec2(q.y * 2.2, beat + 7.)) - .5) * 2.4 - (ns(vec2(q.y * 7., beat)) - .5) * .4);
    s.e += #dfe9ff * fl * 3.2 * (smoothstep(.055 + px, .0, w) * smoothstep(5., 1., abs(q.x - cx)) + smoothstep(.06 + px, .0, w2)); s.e += #243a78 * .1 * smoothstep(.55, .8, b) * (.6 + .4 * sin(t * .9 + q.x)); s.h = b * .09;` },

  birch: { cover: ['main'], trim: trim({ dark: [0x2a2a28, 0.6, 0.3], metal: [0x474c4d, 0.36, 0.8], grip: [0x4c3524, 0.7, 0] }), code: `
    float gr = ns(vec2(q.x * 7., q.y * .7)) * .5 + ns(vec2(q.x * 17., q.y * 1.4)) * .5; vec3 c = mix(#e4ded2, #fbf8f0, gr); float pe = fbm(vec2(q.x * .8, q.y * .5) + 4.); c = mix(c, #d9a778, smoothstep(.62, .66, pe) * .75); float dk = smoothstep(.02, 0., abs(pe - .625)); float ink = 0.;
    for (int i = 0; i < 2; i++) { float s1 = i == 0 ? 1.5 : 3.1; vec2 u = vec2(q.x * s1, q.y * (i == 0 ? .8 : 1.5)) + float(i) * 5.; vec2 id = floor(u), f = fract(u) - .5; float r = h1(id + 2.); vec2 o = (h2(id) - .5) * .4; float ln = .12 + .32 * h1(id + 8.), d = length(vec2((f.x - o.x) * (i == 0 ? 6. : 8.), max(abs(f.y - o.y) - ln, 0.) * 3.)); ink = max(ink, step(.42, r) * smoothstep(.34 + px * 4., .2, d + (gr - .5) * .25)); }
    vec2 kn = vec2(mod(q.x + 1.5, 7.5) - 3.75, (q.y + .5) * .62); float kr = length(kn) + (ns(q * 3.) - .5) * .12; ink = max(ink, smoothstep(.36, .28, kr)); ink = max(ink, smoothstep(.05, .02, abs(kr - .52)) * .8 * step(0., kn.x + .2)); s.c = mix(c, #26211e, ink); s.c = mix(s.c, #8d5f3d, dk * .6); s.r = mix(.62, .92, ink); s.m = 0.; s.h = -ink * .06 + gr * .014 + smoothstep(.62, .66, pe) * -.03;` },

  mended: { cover: ['main', 'metal'], trim: trim({ dark: [0x14285c, 0.25, 0.1], grip: [0x14285c, 0.4, 0.05] }), code: `
    vec2 w = q + (vec2(ns(q * 1.1), ns(q * 1.1 + 9.)) - .5) * .7; vec4 a = cells(w * .34 + vec2(1.3, .4), 1.), b = cells(w * .8 + 6., 1.); float k = .5, wd = .032 + .025 * ns(q * 2.), sub = step(.55, h1(a.zw + 2.)); float gold = max(on(wd - a.y, .34), sub * on(wd * 1.1 - b.y, .8)); float sh = (h1(a.zw) - .5);
    vec3 po = mix(#f5f3ee, #e3e9ee, fbm(q * .8)); vec2 m = q + sh * 1.2; float bl = 0.; vec2 g = vec2(m.x / 2.9, m.y / 2.9), gi = floor(g), gf = (fract(g) - .5) * 2.9; float r = length(gf), an = atan(gf.y, gf.x), pet = .52 + .2 * cos(an * 6.); bl = max(bl, on(.05 - abs(r - pet), 1.)); bl = max(bl, on(.16 - r, 1.)); bl = max(bl, on(pet - .12 - r, 1.) * on(r - .24, 1.) * .45); bl = max(bl, on(.035 - abs(r - 1.02), 1.)); vec2 cr = (fract(g + .5) - .5) * 2.9; bl = max(bl, on(.03 - abs(abs(cr.x) + abs(cr.y) - .36), 1.)); bl = max(bl, on(.1 - length(cr), 1.));
    vec3 co = mix(#1a3fa0, #3f6fd0, ns(q * 4.)); s.c = mix(po, co, bl * .92); s.c = mix(s.c, #f3bf55, gold); s.m = gold; s.r = mix(.1, .22 + .1 * ns(q * 9.), gold); s.h = gold * .06 + sh * .03;` },

  astronomer: { live: true, cover: ALL, trim: trim(), code: `
    vec2 e = V.xy * vec2(1., -1.); vec3 sky = mix(#050a1c, #0d2140, fbm(q * .3 + e * .4)); float nb = fbm(q * .42 + e * .9 + 3.), n2 = fbm(q * .9 + e * 1.1 + 11.); sky += #0f8a8f * pow(smoothstep(.42, .85, nb), 2.) * .55 + #e0567a * pow(smoothstep(.5, .9, n2), 2.) * .5; vec3 st = vec3(0);
    for (int i = 0; i < 3; i++) { float fi = float(i), sc = 2.2 + fi * 1.9; vec2 u = (q + e * (.5 + fi * .85)) * sc + fi * 17., id = floor(u); vec2 o = h2(id + fi * 3.); float br = h1(id + 6.); br = step(.8, br) * (br - .72) * 3.6 * min(1., .05 / px); float d = length(fract(u) - .2 - o * .6) / sc; st += mix(#ffd9a8, #bcd8ff, h1(id + 1.)) * br * (smoothstep(.055 + px, 0., d) * 2.4 + .006 / (d + .02) * smoothstep(.2, .02, d)) * (.72 + .28 * sin(t * (1. + 2. * o.x) + o.y * 40.)); }
    vec2 u = q / 2.1, id = floor(u), f = fract(u); float gold = 0., dots = 0.; vec2 P[9]; int c = 0; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(x, y); P[c] = g + .2 + .6 * h2(id + g + 40.); dots = max(dots, max(on(.045 - length(f - P[c]), .47), on(.012 - abs(length(f - P[c]) - .085), .47))); c++; }
    for (int j = 0; j < 9; j++) if (j != 4) { vec2 g = vec2(float(j % 3) - 1., float(j / 3) - 1.); vec2 k2 = id * 2. + g; if (h1(k2 + 71.) > .56) gold = max(gold, on(.009 - seg(f, P[4], P[j]), .47)); }
    float ring = length(vec2(mod(q.x + 4., 11.) - 5.5, q.y - .5)), an = atan(q.y - .5, mod(q.x + 4., 11.) - 5.5); float orb = max(on(.02 - abs(ring - 2.), 1.), on(.014 - abs(ring - 2.28), 1.)); orb = max(orb, on(.1 - abs(ring - 2.14), 1.) * on(.06 - abs(fract(an * 5.73) - .5), 5.73 / 2.1)); gold = max(max(gold * on(ring - 1.98, 1.) , dots), orb);
    s.c = mix(sky * .6, #f5c562, gold); s.m = gold; s.r = mix(.07, .22, gold); s.e = (sky * .55 + st) * (1. - gold) + #ffbf52 * gold * .1; float sweep = smoothstep(.93, 1., sin(q.x * .28 - t * .9)); s.e += #ffd98a * gold * sweep * 1.3; s.h = gold * .035;` },

  chalktalk: { cover: ['main', 'dark'], trim: trim({ metal: [0x8a6a42, 0.6, 0], grip: [0x6d4c2e, 0.7, 0] }), code: `
    q.y -= z == 1. ? 1.2 : 2.;
    float dust = fbm(q * vec2(.5, 1.1) + 2.), gr = ns(q * 26.) * .6 + ns(q * 47.) * .4; vec3 sl = mix(#1c3a33, #2c5449, dust); sl = mix(sl, #7f9a90, smoothstep(.55, .95, ns(vec2(q.x * .35 + q.y * .3, q.y * 1.6))) * .28); float w = 0., y = 0.;
    float x1 = q.x / 3.3, tr1 = abs(fract(x1) * 2. - 1.) * 3. - 1.7, d1 = abs(q.y - tr1) * .48; w = max(w, on(.045 - d1, 1.)); float x2 = q.x / 5.1 + .3, tr2 = abs(fract(x2) * 2. - 1.) * 3.4 - 1.5, d2 = abs(q.y - tr2) * .6; y = max(y, on(.04 - d2, 1.) * step(.4, fract(q.x * 1.3))); vec2 b = vec2((fract(x1 + .5) - .5) * 3.3, q.y - 1.3); w = max(w, on(.03 - abs(length(b) - .28), 1.)); vec2 c = vec2(mod(q.x + 2., 6.6) - 3.3, q.y + 1.25); y = max(y, on(.04 - abs(abs(c.x) - abs(c.y)) * .7, 1.) * step(max(abs(c.x), abs(c.y)), .26)); vec2 a = vec2(mod(q.x, 6.6) - 3.3, q.y - .1); w = max(w, on(.025 - abs(length(a) - .8), 1.) * step(0., a.y) * step(.3, fract(atan(a.y, a.x) * 3.)));
    float ch = smoothstep(.2, .62, gr + .12); s.c = mix(sl, #f3f1e6, w * ch); s.c = mix(s.c, #ffc94f, y * ch * (1. - w)); s.r = .93; s.m = 0.; s.h = ch * max(w, y) * .012 + gr * .006;` },

  breakshot: { cover: ['main', 'dark', 'metal'], trim: trim({ grip: [0x4a1a16, 0.3, 0] }), code: `
    if (z == 0. && q.x < 3.) { float fz = ns(q * 34.) * .5 + ns(q * 70.) * .5, nap = ns(vec2(q.x * .5, q.y * 2.)); s.c = mix(#0b6b45, #14905f, nap * .5 + fz * .5); s.r = 1.; s.m = 0.; s.h = fz * .012; vec2 b = vec2(mod(q.x + 1., 3.) - 1.5, (fract((q.y - .85) / 3.) - .5) * 3.); float r = length(b), id = floor((q.x + 1.) / 3.), ball = on(.68 - r, 1.), h0 = h1(vec2(id, 8. + floor((q.y - .85) / 3.))); vec3 bc = h0 < .25 ? #e8b41c : h0 < .5 ? #1d3f9e : h0 < .75 ? #b8201f : #15161a; float stripe = step(.5, h1(vec2(id, 3.))) * on(abs(b.y) - .36, 1.); bc = mix(bc, #f7f1df, stripe); bc = mix(bc, #f7f1df, on(.27 - r, 1.)); bc = mix(bc, #15161a, on(.035 - abs(r - .13), 1.)); s.c *= 1. - .45 * smoothstep(.95, .68, length(b - vec2(.1, -.12))) * (1. - ball); s.c = mix(s.c, bc, ball); s.r = mix(s.r, .06, ball); s.h += ball * (sqrt(max(0., .47 - r * r)) * .4); }
    else { float u = q.x / 1.3, y = (fract(p.y / 2.2 + .3) - .5) * 2.2; vec3 iv = mix(#f1e4c3, #fbf3dc, fbm(q * vec2(.6, 6.))), rw = mix(#4a130f, #8a2f20, ns(vec2(q.x * .8, q.y * 13.)) * .7 + .3 * ns(q * 3.)); float pt = abs(fract(u) - .5) * 2., sp = on(pt * 1.5 - .75 - (z == 1. ? y : -y) , .8), li = on(.05 - abs(pt * 1.5 - .75 - (z == 1. ? y : -y)) * .55, 1.); s.c = mix(iv, rw, sp); s.c = mix(s.c, #1b1712, li); float dm = abs((fract(u) - .5) * 1.3) * 1.6 + abs(y); s.c = mix(s.c, #dfeee8, on(.16 - dm, 1.)); s.r = .14; s.m = 0.; }` },

  lastball: { live: true, cover: BODY, trim: trim({ grip: [0x1a1030, 0.4, 0.1] }), code: `
    vec2 g = vec2(q.x / 3., q.y / 2.7 + .1); float row = floor(g.y); g.x += mod(row, 2.) * .5; vec2 id = vec2(floor(g.x), row), f = (fract(g) - .5) * vec2(3., 2.7); float r = length(f), an = atan(f.y, f.x), k = 1.; float bx = mod(t * 7.5, 46.); bx = bx < 23. ? bx : 46. - bx; vec2 ball = vec2(bx * 1.45 - 28., abs(fract(t * 1.27) * 2. - 1.) * 4.2 - 1.9);
    vec2 bc = vec2((id.x + .5 - mod(row, 2.) * .5) * 3., (row + .4) * 2.7); float hot = smoothstep(3.4, .4, length(bc - ball)), idle = .3 + .3 * sin(t * 2.4 + id.x * 1.9 + row * 2.6); float lit = max(hot, idle * .55); vec3 pc = h1(id) < .34 ? #ff2e63 : h1(id) < .67 ? #19d3e6 : #ffc21a;
    vec3 bg = mix(#141a5e, #3a1470, smoothstep(-2., 3., q.y + sin(q.x * .5))); float ry = step(.5, fract(an / 6.2832 * 14.)); bg = mix(bg, bg * 1.9, ry * smoothstep(1.7, .7, r)); s.c = bg; s.r = .08; s.m = 0.;
    float cap = on(.62 - r, k), ring = on(.07 - abs(r - .72), k), star = on(.34 + .15 * cos(an * 5.) - r, k); s.c = mix(s.c, #f6f0e2, cap); s.c = mix(s.c, pc, star); s.c = mix(s.c, #dfe5ea, ring); s.m = ring; s.e = pc * (star * 1.5 + cap * (1. - star) * .35 + ring * .3 + .4 * smoothstep(1.5, .72, r) * (1. - cap)) * lit;
    vec2 c = vec2(fract(q.x / 1.1) - .5, (fract(q.y / 2.7 + .55) - .5) * 2.45); float ar = on(.14 - abs(c.x + abs(c.y) * 1.3 - .06) , 1.) * step(abs(c.y), .19) * on(r - 1.02, 1.); float chs = smoothstep(.6, 1., sin(q.x * 1.6 - t * 6.)); s.c = mix(s.c, #ff8a1f, ar); s.e += #ff8a1f * ar * (.12 + 1.4 * chs);
    vec2 b = q - ball; float bd = length(b), bm = on(.36 - bd, k); vec3 bn = vec3(b / .36, sqrt(max(0., 1. - bd * bd / .13))); s.c = mix(s.c * (1. - .5 * smoothstep(.6, .34, bd) * (1. - bm)), mix(#59636e, #ffffff, smoothstep(-.4, .9, bn.y + bn.x * .3)), bm); s.m = mix(s.m, 1., bm); s.r = mix(s.r, .1, bm); s.e = mix(s.e, vec3(smoothstep(.12, .0, length(bn.xy - vec2(-.35, .4)))), bm); s.h = (cap + ring) * .06;` },

  hammerforged: { cover: ['metal', 'main'], trim: trim({ dark: [0x26282a, 0.5, 0.7], grip: [0x5a2f1c, 0.75, 0] }), code: `
    vec4 a = cells(q * 1.35, .9), b = cells(q * 2.6 + 7., .9); float d = smoothstep(.0, .5, a.y), d2 = smoothstep(0., .4, b.y); float sc = fbm(q * 1.1 + 5.); vec3 st = mix(#5d666d, #aeb8be, .35 + .4 * d); float ht = smoothstep(-1., -9., q.x + sc * 2.5); st = mix(st, z == 2. ? mix(#8a6a3c, #3d4f7c, smoothstep(.3, .75, sc + ht * .3)) : st, .34 * ht); st = mix(st, #2b2523, smoothstep(.6, .72, sc) * .7);
    s.c = st; s.m = 1. - .5 * smoothstep(.6, .72, sc); s.r = .28 + .16 * h1(a.zw) + .3 * smoothstep(.6, .72, sc); s.h = -d * .035 - d2 * .01;` },

  thousandfolds: { cover: ['metal', 'main'], trim: trim({ dark: [0x1d1e20, 0.5, 0.6], grip: [0x1e2a33, 0.7, 0] }), code: `
    vec2 u = q * vec2(.42, 1.1); vec2 w = u + 1.5 * vec2(fbm(u * 1.1), fbm(u * 1.1 + 7.)); float e = fbm(w * .9) * 6. + q.y * .7 + sin(q.x * 1.25) * .5, b = abs(fract(e) - .5) * 2., fine = abs(fract(e * 3.) - .5) * 2.; float fw = fwidth(e) * 2.; b = smoothstep(.38 - fw, .62 + fw, b); fine = mix(fine, .5, clamp(fw * 2.5, 0., 1.)); vec3 c = mix(#23292e, #cfd8dc, b * .84 + fine * .16); s.c = c; s.m = 1.; s.r = mix(.5, .26, b);` },

  tidewater: { live: true, cover: BODY, trim: trim({ grip: [0x0b3a4a, 0.5, 0.1] }), code: `
    vec2 u = q * .62 + V.xy * .4 + .22 * vec2(ns(q * 1.3 + t * .25), ns(q * 1.3 + 9. - t * .2)); vec4 v1 = cells(u + .35 * vec2(sin(t * .6 + u.y * 2.), cos(t * .5 + u.x * 2.)), .85), v2 = cells(u * 1.45 + 5. - .3 * vec2(sin(t * .5 + u.y * 2.3), cos(t * .7 + u.x * 1.7)), .85); float ca = pow(smoothstep(.22, 0., v1.y), 2.) + .6 * pow(smoothstep(.2, 0., v2.y), 2.); ca *= .55 + .6 * ns(q * .8 + t * .2);
    float dp = smoothstep(-9., 1., q.x + ns(q * .5) * 3.); vec3 w = mix(#58d6c6, #0a6a92, dp); s.c = mix(w * w * .8, #d8fff4, clamp(ca, 0., 1.) * .55); s.r = .3; s.m = 0.; s.e = mix(#1fb8b0, #0b4f86, dp) * .1 + #a8ffe8 * ca * .3; float fo = q.x + 8.2 - .5 * sin(q.y * 3. + t * .8) - .4 * ns(vec2(q.y * 5., t * .5)); float foam = smoothstep(.25, 0., abs(fo)) * smoothstep(.25, .6, ns(q * 9. + t * .3)); s.c = mix(s.c, vec3(1), foam); s.e += foam * .2; ` },
};
