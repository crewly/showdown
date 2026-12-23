// How the game reaches the referee: inside this page for bot matches, or over a socket for online ones.
import { Bot, fillWithBots, SKILLS } from '../shared/bot.ts';
import { CHAR_IDS, type CharId } from '../shared/characters.ts';
import { applyMove } from '../shared/attachments.ts';
import { FEELS, type Feel, type Sizes } from '../shared/config.ts';
import { DEFAULT_LOADOUT, Match, NOBODY } from '../shared/match.ts';
import { VERSION } from '../shared/protocol.ts';
import type { ClientMsg, Loadout, ServerMsg } from '../shared/protocol.ts';

import { randomWorn } from '../shared/skins.ts';

export interface Link { local: boolean; onmsg: (m: ServerMsg) => void; onstate: (s: string) => void; send(m: ClientMsg): void; step?(): void; close(): void }

export class LocalLink implements Link {
  local = true; onmsg: (m: ServerMsg) => void = () => {}; onstate: (s: string) => void = () => {}; match: Match;
  constructor(o: { map: string; sizes?: Sizes; rounds: number; build: number; skill: number; name: string; char: CharId; load: Loadout; foe?: CharId; seed?: number; feel?: Feel }) {
    applyMove(FEELS[o.feel ?? 'grounded']);
    const m = (this.match = new Match({ map: o.map, sizes: o.sizes, rounds: o.rounds, build: o.build, tunable: true, seed: o.seed })), pool = CHAR_IDS.filter((c) => c !== o.char), foe = o.foe ?? pool[Math.floor(Math.random() * pool.length)], sk = SKILLS[o.skill] ?? SKILLS[1];
    // Copying the message keeps the page from ever sharing state with the referee
    const s = m.join(o.name, o.char, (msg) => this.onmsg(JSON.parse(JSON.stringify(msg))), null, o.load);
    if (o.sizes && o.sizes[0] + o.sizes[1] > 2) fillWithBots(m, sk); else m.join(`${sk.name} bot`, foe, NOBODY, new Bot(sk), { ...DEFAULT_LOADOUT, skins: randomWorn(Math.random) });
    queueMicrotask(() => { m.sendFull(s); m.begin(); });
  }
  send(m: ClientMsg) { this.match.message(this.match.seats[0], m); }
  step() { this.match.step(); }
  close() { this.onmsg = () => {}; }
}

export class SocketLink implements Link {
  local = false; onmsg: (m: ServerMsg) => void = () => {}; onstate: (s: string) => void = () => {}; private ws: WebSocket | null = null; private done = false; private tries = 0; private token = Math.random().toString(36).slice(2) + Date.now().toString(36);
  constructor(private server: string, private hello: { touch: boolean; code: string; map: string; sizes: Sizes; skill: number; rounds: number; build: number; name: string; char: CharId; load: Loadout }) { queueMicrotask(() => this.open()); }
  private open() {
    if (this.done) return; this.onstate(this.tries ? 'Waking the server. This can take a minute on a free host.' : 'Connecting');
    const ws = (this.ws = new WebSocket(`${this.server.replace(/^http/, 'ws').replace(/\/$/, '')}/ws`));
    ws.onopen = () => { this.tries = 0; ws.send(JSON.stringify({ t: 'hello', token: this.token, ...this.hello })); };
    ws.onmessage = (e) => { let m = JSON.parse(e.data) as ServerMsg; if (m.t === 'full' && m.v !== VERSION) { ws.close(); m = { t: 'err', why: `This page and the game server run different versions. Reload the page. If that doesn’t help, both of you can play at ${this.server}` }; } if (m.t === 'full') this.hello.code = m.code; if (m.t === 'err') this.done = true; this.onmsg(m); };
    ws.onclose = () => { if (this.done) return; if (++this.tries > 30) { this.done = true; this.onmsg({ t: 'err', why: 'The server did not answer. Try again in a moment.' }); return; } this.onstate(this.tries > 1 ? 'Waking the server. This can take a minute on a free host.' : 'Connection lost. Reconnecting'); setTimeout(() => this.open(), Math.min(4000, 700 * this.tries)); };
  }
  send(m: ClientMsg) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)); }
  close() { this.done = true; this.ws?.close(); }
}
