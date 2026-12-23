// Serves the game and referees online matches. Keeps nothing on disk, so it can restart at any time.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { randomInt } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import { TICK, BUILD_EVERY, DEFAULT_BUILD, DEFAULT_LENGTH, MATCH_LENGTHS } from '../shared/config.ts';
import { CHAR_IDS } from '../shared/characters.ts';
import { DEFAULT_LOADOUT, Match, validLoadout, type Seat } from '../shared/match.ts';
import { MAP_IDS } from '../shared/maps.ts';

const PORT = Number(process.env.PORT ?? 8080), MAX_ROOMS = Number(process.env.MAX_ROOMS ?? 20), GRACE = 30_000;
const page = readFileSync(fileURLToPath(new URL('./showdown.html', import.meta.url)), 'utf8').replace('<meta charset="utf-8">', '<meta charset="utf-8"><meta name="showdown-server" content="same">');
const zipped = gzipSync(page);
// Tab and home-screen icons, read once. Only these names are served.
const ICONS: Record<string, string> = { 'favicon.svg': 'image/svg+xml', 'favicon.ico': 'image/x-icon', 'apple-touch-icon.png': 'image/png', 'icon-192.png': 'image/png', 'icon-512.png': 'image/png', 'icon-maskable-512.png': 'image/png', 'site.webmanifest': 'application/manifest+json' };
const icons = new Map(Object.entries(ICONS).map(([n, type]) => [`/${n}`, { type, body: readFileSync(fileURLToPath(new URL(`./site/${n}`, import.meta.url))) }]));

interface Room { code: string; match: Match; people: { token: string; seat: Seat; ws: WebSocket | null; gone: number }[]; idle: number }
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
const wss = new WebSocketServer({ server: http, path: '/ws', maxPayload: 16 * 1024, verifyClient: ({ origin, req }: { origin: string; req: { headers: Record<string, unknown> } }) => okOrigin(origin, String(req.headers.host)) });

wss.on('connection', (ws) => {
  let room: Room | null = null, me: Room['people'][number] | null = null, count = 0, since = Date.now();
  const fail = (why: string) => { ws.send(JSON.stringify({ t: 'err', why })); ws.close(); };
  const timer = setTimeout(() => { if (!me) ws.close(); }, 8000);
  ws.on('message', (raw) => {
    if (Date.now() - since > 1000) { since = Date.now(); count = 0; }
    if (++count > 300) { ws.close(); return; } // far above what the game sends
    let m: any; try { m = JSON.parse(String(raw)); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (me && room) { try { room.match.message(me.seat, m); } catch (e) { console.error('message', e); } return; }
    if (m.t !== 'hello' || typeof m.token !== 'string' || m.token.length > 64) return;
    clearTimeout(timer);
    const send = (p: { ws: WebSocket | null }) => (msg: unknown) => { const w = p.ws; if (w?.readyState === 1 && w.bufferedAmount < 512 * 1024) w.send(JSON.stringify(msg)); };
    const code = String(m.code ?? '').toUpperCase().slice(0, 5);
    if (code) {
      room = rooms.get(code) ?? null;
      const known = room?.people.find((p) => p.token === m.token);
      if (room && known) { known.ws?.close(); known.ws = ws; known.gone = 0; known.seat.online = true; me = known; room.match.sendFull(me.seat); room.match.seatsChanged(); return; }
      if (!room) return fail('No match has that code. It may have ended, or the server restarted.');
      if (room.people.length >= 2) return fail('That match is full.');
    } else {
      if (rooms.size >= MAX_ROOMS) return fail('The server is full. Try again in a few minutes.');
      const rounds = MATCH_LENGTHS.includes(m.rounds) ? m.rounds : DEFAULT_LENGTH, build = BUILD_EVERY.includes(m.build) ? m.build : DEFAULT_BUILD, c = newCode();
      room = { code: c, match: new Match({ map: MAP_IDS.includes(m.map) ? m.map : MAP_IDS[0], rounds, build, code: c, snapEvery: 2 }), people: [], idle: 0 };
      rooms.set(c, room);
    }
    const p = { token: m.token, seat: null as unknown as Seat, ws, gone: 0 };
    p.seat = room.match.join(typeof m.name === 'string' ? m.name : 'Player', CHAR_IDS.includes(m.char) ? m.char : 'vex', send(p), null, validLoadout(m.load) ?? DEFAULT_LOADOUT);
    p.seat.touch = m.touch === true; me = p; room.people.push(p);
    for (const q of room.people) room.match.sendFull(q.seat);
    if (room.people.length === 2) room.match.begin();
  });
  ws.on('close', () => { clearTimeout(timer); if (me && me.ws === ws) { me.ws = null; me.gone = Date.now(); me.seat.online = false; room?.match.seatsChanged(); } });
  ws.on('error', () => ws.close());
});

// Fixed-rate loop that catches up after a late timer
let next = performance.now(), slow = 0;
setInterval(() => {
  const now = performance.now(); if (now - next > 250) next = now;
  while (next <= now) {
    next += 1000 / TICK;
    for (const [code, r] of rooms) {
      try { if (r.people.length === 2 || ++slow % 8 === 0) r.match.step(); } catch (e) { console.error('match', code, e); for (const p of r.people) p.ws?.close(); rooms.delete(code); continue; }
      const t = Date.now(), away = r.people.filter((p) => !p.ws);
      if (away.length === r.people.length ? away.every((p) => t - p.gone > GRACE) : false) { rooms.delete(code); continue; }
      if (r.people.length === 2 && away.length === 1 && t - away[0].gone > GRACE) r.match.forfeit(away[0].seat);
    }
  }
}, 4);
http.listen(PORT, () => console.log(`Showdown is on http://localhost:${PORT}`));
process.on('SIGTERM', () => process.exit(0));
