// Plays team matches between bots and prints how they go. Not part of npm test. Arguments: matches, sizes such as 5v5, bot level, first seed
import { Bot, fillWithBots, SKILLS } from '../shared/bot.ts'; import { MAP_IDS } from '../shared/maps.ts'; import { Match } from '../shared/match.ts'; import { rng } from '../shared/math.ts';
void Bot; const N = +(process.argv[2] ?? 4), sizes = (process.argv[3] ?? '5v5').split('v').map(Number) as [number, number], sk = SKILLS[+(process.argv[4] ?? 2)], s0 = +(process.argv[5] ?? 1);
let ticks = 0, slow = 0, worst = 0, live = 0, stuck = 0, sealed = 0, pieces = 0, builds = 0, early = 0; const why: Record<string, number> = {}, wins = [0, 0], times: number[] = [], first: number[] = [], cost: number[] = [];
for (let g = 0; g < N; g++) {
  const m = new Match({ map: MAP_IDS[g % MAP_IDS.length], rounds: 9, seed: s0 + g, sizes }); fillWithBots(m, sk, rng(s0 * 77 + g)); m.begin(); let was = m.phase as string, down = 0;
  while (m.phase !== 'done') {
    const a = performance.now(); m.step(); const d = performance.now() - a; ticks++; worst = Math.max(worst, d); if (d > 8) slow++; if (m.phase === 'live') { cost.push(d); live++; }
    if (m.phase !== was) { if (was === 'build') { builds++; pieces += m.objects.size; } if (m.phase === 'over') { const h = m.history.at(-1)!; why[h.why] = (why[h.why] ?? 0) + 1; times.push(h.time); if (h.win >= 0) wins[h.win]++; } was = m.phase; down = 0; }
    if (m.phase === 'live') { const n = m.seats.filter((s) => !s.ps.alive).length; if (n && !down) { down = 1; first.push(100 - m.left); if (100 - m.left < 5) early++; } for (const s of m.seats) { const p = s.ps; if (p.alive && !m.world.free(p.x, p.y, p.z, 16, p.ducked ? 54 : 72)) stuck++; if (Math.abs(p.x) > m.map.hx || Math.abs(p.z) > m.map.hz || p.y < -1) throw new Error('escaped'); } if (m.tick % 128 === 0 && m.nav.audit([], m.seats.map((s) => s.ps))) sealed++; }
  }
}
times.sort((a, b) => a - b); cost.sort((a, b) => a - b); const q = (a: number[], k: number) => a[Math.floor(a.length * k)]?.toFixed(2), avg = (a: number[]) => (a.reduce((x, y) => x + y, 0) / a.length).toFixed(2);
console.log(sizes.join('v'), sk.name, { rounds: times.length, wins, roundTime: `${avg(times)} (${q(times, 0.1)} to ${q(times, 0.9)})`, firstDown: `${avg(first)} (earliest ${Math.min(...first).toFixed(1)}, under 5 s: ${early})`, why, piecesAtStart: (pieces / builds).toFixed(1), msPerTick: `${avg(cost)}, 99%: ${q(cost, 0.99)}, worst ${worst.toFixed(1)}, over 8 ms: ${slow} of ${ticks}`, stuck: `${stuck} of ${live}`, sealed });
