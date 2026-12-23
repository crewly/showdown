// Builds one self-contained page (dist/showdown.html) and the server (dist/server.mjs).
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
mkdirSync('dist', { recursive: true });
// A fingerprint of the rules. The page and the server must carry the same one, or their simulations would disagree.
const rules = createHash('sha256'); for (const f of readdirSync('shared').sort()) rules.update(f).update(readFileSync(`shared/${f}`, 'utf8').replace(/\r/g, ''));
const define = { RULES_VERSION: JSON.stringify(rules.digest('hex').slice(0, 10)) };
const js = await build({ entryPoints: ['client/main.ts'], bundle: true, minify: true, format: 'iife', target: 'es2022', write: false, define, legalComments: 'none', loader: { '.mp3': 'base64', '.svg': 'text' } });
const code = js.outputFiles[0].text.replaceAll('</script', '<\\/script').replaceAll('<!--', '<\\!--');
const read = (f) => readFileSync(`client/${f}`, 'utf8');
// The fonts travel inside the page, so nothing is fetched from anywhere else
const css = ['style.css', 'locker.css', 'school.css'].map(read).join('').replace(/url\((fonts\/[\w.]+)\)/g, (_, f) => `url(data:font/woff2;base64,${readFileSync(`client/${f}`).toString('base64')})`);
const html = read('index.html').replace('<!--STYLE-->', () => `<style>${css}</style>`).replace('<!--LOGO-->', () => read('brand/logo-stacked.svg')).replace('<!--SCRIPT-->', () => `<script>${code}</script>`);
writeFileSync('dist/showdown.html', html);
// The same page for a static host such as GitHub Pages. Set SHOWDOWN_SERVER to the online server's address to switch online play on.
const server = process.env.SHOWDOWN_SERVER ?? '';
if (server && !/^https?:\/\/[\w.:-]+$/.test(server)) throw new Error('SHOWDOWN_SERVER must look like https://example.onrender.com');
mkdirSync('dist/site', { recursive: true });
cpSync('client/brand/site', 'dist/site', { recursive: true }); // tab and home-screen icons
writeFileSync('dist/site/index.html', server ? html.replace('<meta charset="utf-8">', `<meta charset="utf-8"><meta name="showdown-server" content="${server}">`) : html);
await build({ entryPoints: ['server/index.ts'], bundle: true, platform: 'node', format: 'esm', target: 'node20', outfile: 'dist/server.mjs', define, external: ['bufferutil', 'utf-8-validate'], banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" }, logLevel: 'warning' });
console.log(`page ${(html.length / 1024).toFixed(0)} KB`);
