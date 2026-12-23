// Builds the review page: node tools/sounds/review/build.mjs <output folder>
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { transformSync } from 'esbuild';
const out = process.argv[2] ?? 'dist/sound-review'; mkdirSync(out, { recursive: true });
execFileSync('node', ['--no-warnings', 'tools/sounds/render.ts', `${out}/sounds`], { stdio: 'inherit' });
for (const f of ['audio', 'reward-player', 'gun-player', 'rewards']) writeFileSync(`${out}/${f}.js`, transformSync(readFileSync(`client/${f}.ts`, 'utf8'), { loader: 'ts', target: 'es2022' }).code.replaceAll(".ts';", ".js';").replaceAll('.ts";', '.js";'));
for (const f of ['index.html', 'review.js']) copyFileSync(`tools/sounds/review/${f}`, `${out}/${f}`);
