// Builds one self-contained page (dist/showdown.html) and the server (dist/server.mjs).
import { build } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
mkdirSync('dist', { recursive: true });
const js = await build({ entryPoints: ['client/main.ts'], bundle: true, minify: true, format: 'iife', target: 'es2022', write: false, legalComments: 'none' });
const code = js.outputFiles[0].text.replaceAll('</script', '<\\/script').replaceAll('<!--', '<\\!--');
const html = readFileSync('client/index.html', 'utf8').replace('<!--STYLE-->', () => `<style>${readFileSync('client/style.css', 'utf8')}</style>`).replace('<!--SCRIPT-->', () => `<script>${code}</script>`);
writeFileSync('dist/showdown.html', html);
await build({ entryPoints: ['server/index.ts'], bundle: true, platform: 'node', format: 'esm', target: 'node20', outfile: 'dist/server.mjs', external: ['bufferutil', 'utf-8-validate'], banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" }, logLevel: 'warning' });
console.log(`page ${(html.length / 1024).toFixed(0)} KB`);
