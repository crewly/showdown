// Builds the comparison page: node tools/sounds/recorded/review/build.mjs <output folder> (after build.py has written <output folder>/real)
import { copyFileSync } from 'node:fs';
import { build } from 'esbuild';
const here = import.meta.dirname, out = process.argv[2];
await build({ entryPoints: [`${here}/review.ts`], bundle: true, minify: true, format: 'iife', target: 'es2022', loader: { '.mp3': 'base64' }, outfile: `${out}/review.js` });
copyFileSync(`${here}/index.html`, `${out}/index.html`);
