// Serves the game and referees online matches. Keeps nothing on disk, so it can restart at any time.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { randomInt } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import { Bot, botName, fillWithBots, SKILLS, type Skill } from '../shared/bot.ts';
import { TICK, BUILD_EVERY, DEFAULT_BUILD, DEFAULT_LENGTH, MATCH_LENGTHS, validSizes } from '../shared/config.ts';
import { CHAR_IDS } from '../shared/characters.ts';
import { DEFAULT_LOADOUT, Match, NOBODY, validLoadout, type Seat } from '../shared/match.ts';
import { MAP_IDS } from '../shared/maps.ts';

const PORT = Number(process.env.PORT ?? 8080), MAX_ROOMS = Number(process.env.MAX_ROOMS ?? 20), GRACE = 30_000;
const MAX_SEATS = Number(process.env.MAX_SEATS ?? 24); // over all rooms. Ten players cost about as much as five duels

const page = readFileSync(fileURLToPath(new URL('./showdown.html', import.meta.url)), 'utf8').replace('<meta charset="utf-8">', '<meta charset="utf-8"><meta name="showdown-server" content="same">');
const zipped = gzipSync(page);
// Tab and home-screen icons, read once. Only these names are served.
const ICONS: Record<string, string> = { 'favicon.svg': 'image/svg+xml', 'favicon.ico': 'image/x-icon', 'apple-touch-icon.png': 'image/png', 'icon-192.png': 'image/png', 'icon-512.png': 'image/png', 'icon-maskable-512.png': 'image/png', 'site.webmanifest': 'application/manifest+json' };
const icons = new Map(Object.entries(ICONS).map(([n, type]) => [`/${n}`, { type, body: readFileSync(fileURLToPath(new URL(`./site/${n}`, import.meta.url))) }]));

interface Person { token: string; seat: Seat; ws: WebSocket | null; gone: number }
interface Room { code: string; match: Match; people: Person[]; duel: boolean; skill: Skill } // duel: one against one, where nobody is replaced by a bot
const rooms = new Map<string, Room>();
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => { let c: string; do c = Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join(''); while (rooms.has(c)); return c; };

// Pages from this server may connect, and so may any listed in ALLOWED_ORIGINS, such as https://name.github.io
const ALLOWED = (process.env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean);
const okOrigin = (o: string | undefined, host: string) => { if (!o) return false; if (ALLOWED.includes(o)) return true; try { return new URL(o).host === host; } catch { return false; } };

const http = createServer((q, a) => {
  const path = (q.url ?? '/').split('?')[0];
  if (path === '/health') { a.end('ok'); return; }
  const icon = icons.get(path);
  if (icon) { a.writeHead(200, { 'content-type': icon.type, 'cache-control': 'public, max-age=86400' }).end(icon.body); return; }
  if (path !== '/') { a.writeHead(404).end('Not found'); return; }
  const gz = /gzip/.test(String(q.headers['accept-encoding']));
  a.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache', ...(gz ? { 'content-encoding': 'gzip' } : {}) }).end(gz ? zipped : page);
});
const wss = new WebSocketServer({ server: http, path: '/ws', maxPayload: 16 * 1024,
  // Snapshots repeat themselves a lot, and free hosting counts every byte sent. Each connection remembers what it sent before
  perMessageDeflate: { threshold: 128, zlibDeflateOptions: { level: 3, memLevel: 7 }, serverMaxWindowBits: 13, clientNoContextTakeover: true, concurrencyLimit: 4 },
  verifyClient: ({ origin, req }: { origin: string; req: { headers: Record<string, unknown> } }) => okOrigin(origin, String(req.headers.host)) });

wss.on('connection', (ws) => {
  let room: Room | null = null, me: Person | null = null, count = 0, since = Date.now();
  const fail = (why: string) => { ws.send(JSON.stringify({ t: 'err', why })); ws.close(); };
  const timer = setTimeout(() => { if (!me) ws.close(); }, 8000);
  ws.on('message', (raw) => {
    if (Date.now() - since > 1000) { since = Date.now(); count = 0; }
    if (++count > 300) { ws.close(); return; } // far above what the game sends
    let m: any; try { m = JSON.parse(String(raw)); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (me && room) { try { if (m.t === 'start') start(room, me); else room.match.message(me.seat, m); } catch (e) { console.error('message', e); } return; }
    if (m.t !== 'hello' || typeof m.token !== 'string' || m.token.length > 64) return;
    clearTimeout(timer);
    const send = (p: { ws: WebSocket | null }) => (msg: unknown) => { const w = p.ws; if (w?.readyState === 1 && w.bufferedAmount < 512 * 1024) w.send(JSON.stringify(msg)); };
    const code = String(m.code ?? '').toUpperCase().slice(0, 5);
    if (code) {
      room = rooms.get(code) ?? null;
      const known = room?.people.find((p) => p.token === m.token);
      if (room && known) { known.ws?.close(); known.ws = ws; known.gone = 0; known.seat.online = true; me = known; room.match.sendFull(me.seat); room.match.seatsChanged(); return; }
      if (!room) return fail('No match has that code. It may have ended, or the server restarted.');
      if (!openSeat(room)) return fail('That match is full.');
    } else {
      if (rooms.size >= MAX_ROOMS) return fail('The server is full. Try again in a few minutes.');
      const rounds = MATCH_LENGTHS.includes(m.rounds) ? m.rounds : DEFAULT_LENGTH, build = BUILD_EVERY.includes(m.build) ? m.build : DEFAULT_BUILD, c = newCode(), sizes = validSizes(m.sizes), all = sizes[0] + sizes[1];
      room = { code: c, match: new Match({ map: MAP_IDS.includes(m.map) ? m.map : MAP_IDS[0], rounds, build, sizes, code: c, snapEvery: all > 4 ? 3 : 2 }), people: [], duel: all === 2, skill: SKILLS[m.skill] ?? SKILLS[1] };
      if ([...rooms.values()].reduce((n, r) => n + r.match.sizes[0] + r.match.sizes[1], all) > MAX_SEATS) { room = null; return fail('The server is full. Try again in a few minutes, or play a smaller match.'); }
      rooms.set(c, room);
    }
    const p: Person = { token: m.token, seat: null as unknown as Seat, ws, gone: 0 }, name = typeof m.name === 'string' ? m.name : 'Player', char = CHAR_IDS.includes(m.char) ? m.char : 'vex', load = validLoadout(m.load) ?? DEFAULT_LOADOUT, spare = openSeat(room);
    if (spare && spare !== true) { p.seat = spare; room.match.replace(spare, { name, char, load, brain: null, send: send(p) }); } // the match is running, so they take over from a bot
    else p.seat = room.match.join(name, char, send(p), null, load);
    p.seat.touch = m.touch === true; me = p; room.people.push(p);
    if (spare === true) for (const q of room.people) room.match.sendFull(q.seat); else { room.match.sendFull(p.seat); room.match.seatsChanged(); }
    if (room.match.phase === 'wait' && room.match.complete) room.match.begin();
  });
  ws.on('close', () => { clearTimeout(timer); if (me && me.ws === ws) { me.ws = null; me.gone = Date.now(); me.seat.online = false; room?.match.seatsChanged(); } });
  ws.on('error', () => ws.close());
});

/** Where a newcomer fits: true for an empty place before the start, a bot's seat after it, on the team with fewer people. */
function openSeat(r: Room): Seat | boolean {
  if (r.match.phase === 'wait') return !r.match.complete;
  const people = (t: number) => r.match.team(t).filter((s) => !s.brain).length;
  return r.match.seats.filter((s) => s.brain).sort((a, b) => people(a.team) - people(b.team))[0] ?? false;
}
/** The first person in the room starts the match early. Bots fill the empty places. */
function start(r: Room, by: Person) { if (r.duel || r.match.phase !== 'wait' || r.people[0] !== by) return; fillWithBots(r.match, r.skill); r.match.begin(); for (const p of r.people) r.match.sendFull(p.seat); }
/** Somebody did not come back. Before the start their place opens again, and in a team match a bot plays on for them. */
function leave(r: Room, p: Person) {
  if (r.duel && r.match.phase !== 'wait') { r.match.forfeit(p.seat); return; }
  r.people = r.people.filter((q) => q !== p);
  if (r.match.phase === 'wait') r.match.drop(p.seat);
  else { r.match.replace(p.seat, { name: botName(r.match, Math.random), brain: new Bot(r.skill), send: NOBODY }); r.match.seatsChanged(); }
}

// Fixed-rate loop that catches up after a late timer
let next = performance.now(), slow = 0;
function loop() {
  const now = performance.now(); if (now - next > 250) next = now;
  while (next <= now) {
    next += 1000 / TICK;
    for (const [code, r] of rooms) {
      try { if (r.match.phase !== 'wait' || ++slow % 8 === 0) r.match.step(); } catch (e) { console.error('match', code, e); for (const p of r.people) p.ws?.close(); rooms.delete(code); continue; }
      const t = Date.now(), away = r.people.filter((p) => !p.ws);
      if (away.length === r.people.length ? away.every((p) => t - p.gone > GRACE) : false) { rooms.delete(code); continue; }
      for (const p of away) if (t - p.gone > GRACE) leave(r, p);
    }
  }
  setTimeout(loop, Math.max(1, next - performance.now())); // woken once per tick, since every wake-up costs a small server
}
loop();
http.listen(PORT, () => console.log(`Showdown is on http://localhost:${PORT}`));
process.on('SIGTERM', () => process.exit(0));
