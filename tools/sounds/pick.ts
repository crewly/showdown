// Puts the chosen sounds into the game: npm run sounds. Change a pick here, run it, and commit client/sounds.
// Needs ffmpeg with MP3 support.
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { wav } from './dsp.ts';
import { GUNS, GUN_TAKES, type GunId, type Version } from './guns.ts';
import { gun, reward } from './make.ts';
import { type EventId, takes } from './sets.ts';

const GUNSHOTS: Version = 'arena';
const PICKS: Partial<Record<EventId, string>> = { head: 'helmet', hit: 'impact', headkill: 'crunch', kill: 'helmet', round: 'impact', match: 'pulse', reload: 'impact', place: 'impact' };

const out = 'client/sounds'; rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
const names: string[] = [];
const save = (name: string, data: Buffer) => { execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'wav', '-i', 'pipe:0', '-map_metadata', '-1', '-b:a', '224k', `${out}/${name}.mp3`], { input: data }); names.push(name); };
for (const id of Object.keys(GUNS) as GunId[]) for (let i = 0; i < GUN_TAKES; i++) save(`${id}${i + 1}`, wav(gun(GUNSHOTS, id, i)));
for (const [ev, set] of Object.entries(PICKS) as [EventId, string][]) for (let i = 0; i < takes(ev); i++) save(takes(ev) > 1 ? `${ev}${i + 1}` : ev, wav(reward(set, ev, i)));
writeFileSync(`${out}/index.ts`, `// Written by tools/sounds/pick.ts. The build turns each file into base64 text, so the game stays one page.\n${names.map((n) => `import ${n} from './${n}.mp3';`).join('\n')}\nexport const FILES: Record<string, string> = { ${names.join(', ')} };\n`);
console.log(`${names.length} sounds`);
