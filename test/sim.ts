import { Match } from '../shared/match.ts'; import { Bot, SKILLS } from '../shared/bot.ts'; import { CHAR_IDS } from '../shared/characters.ts'; import { MAP_IDS } from '../shared/maps.ts';
const FIX = (process.argv[4] ?? '').split(',') as any[]; const N = +(process.argv[2] ?? 6), sk = (process.argv[3] ?? '2,2').split(',').map(Number);
const t0 = performance.now(); let ticks = 0, stuckT = 0, liveT = 0, unvalid = 0;
const why: Record<string, number> = {}, wins = [0, 0], kills: Record<string, number> = {}, use: Record<string, [number, number]> = {}, ch: Record<string, [number, number]> = {}, deny: Record<string, number> = {}, fx: Record<string, number> = {}; const hist = new Array(10).fill(0); let time = 0, rounds = 0, placed = 0, slow = 0, seen = 0;
for (let g = 0; g < N; g++) {
  const m = new Match({ map: MAP_IDS[g % MAP_IDS.length], rounds: 7, seed: g + 1 });
  const cs = [CHAR_IDS[g % 5], CHAR_IDS[(g * 3 + 1 + Math.floor(g / 5)) % 5]];
  const mk = (i: number) => m.join('b' + i, cs[i], (msg) => { if (msg.t === 's' ) for (const e of msg.ev) {
    if (e.k === 'deny') deny[e.why] = (deny[e.why] ?? 0) + 1;
    if (i === 0) { if (e.k === 'die') kills[e.w + (e.head ? '+head' : '')] = (kills[e.w + (e.head ? '+head' : '')] ?? 0) + 1; if (e.k === 'fx') fx[e.n] = (fx[e.n] ?? 0) + 1; if (e.k === 'obj') placed++;
      if (e.k === 'round') { const t = m.history[m.history.length - 1]?.time ?? 0; hist[Math.min(9, Math.floor(t / 10))]++; why[e.why] = (why[e.why] ?? 0) + 1; rounds++; m.seats.forEach((s, j) => { (use[s.load.primary] ??= [0, 0])[1]++; (ch[s.char] ??= [0, 0])[1]++; if (e.win === j) { use[s.load.primary][0]++; ch[s.char][0]++; } }); } } } }, new Bot(SKILLS[sk[i]], g * 2 + i + 10));
  mk(0); mk(1); if (FIX[0]) m.seats.forEach((s, i) => { const o = m.message.bind(m); if (!(m as any).fx) { (m as any).fx = 1; m.message = (q: any, x: any) => { if (x.t === 'load') x.l.primary = FIX[(q.id + g) % 2]; o(q, x); }; } void s; void i; }); m.begin(); const last = [[0, 0, 0], [0, 0, 0]];
  while (m.phase !== 'done' && ticks < 64 * 60 * 900) { const a = performance.now(); m.step(); const d = performance.now() - a; if (d > 8) slow++; ticks++;
    if (m.phase === 'live') { liveT++; m.seats.forEach((s, i) => { const p = s.ps; if (!Number.isFinite(p.x + p.y + p.z)) throw new Error('nan'); if (Math.abs(p.x) > m.map.hx || Math.abs(p.z) > m.map.hz || p.y < -1) throw new Error('escaped ' + p.x + ' ' + p.y + ' ' + p.z); if (!m.world.free(p.x, p.y, p.z, 16, p.ducked ? 54 : 72)) stuckT++; }); if (m.tick % 64 === 0) { const why = m.nav.audit([], m.seats.map((s) => s.ps)); if (why) unvalid++; } } }
  wins[m.seats[0].score > m.seats[1].score ? 0 : 1]++; time += m.history.reduce((a, h) => a + h.time, 0);
  void last; void seen;
}
const ms = performance.now() - t0;
console.log({ hist: hist.join(' '), wins, rounds, avgRound: (time / rounds).toFixed(1), placedPerRound: (placed / rounds).toFixed(1), usPerTick: ((ms * 1000) / ticks).toFixed(0), slowTicks: slow, stuckTicks: stuckT, liveTicks: liveT, unfairAudits: unvalid });
console.log(why, kills, deny, fx); const pc = (o: Record<string, [number, number]>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, `${v[0]}/${v[1]} ${Math.round((100 * v[0]) / v[1])}%`])); console.log(pc(use), pc(ch));
