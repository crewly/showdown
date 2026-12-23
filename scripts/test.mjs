import { build } from 'esbuild'; import { spawnSync } from 'node:child_process';
await build({ entryPoints: ['test/rules.ts'], bundle: true, platform: 'node', format: 'esm', outfile: 'dist/rules.mjs', logLevel: 'error' });
process.exit(spawnSync(process.execPath, ['dist/rules.mjs'], { stdio: 'inherit' }).status ?? 1);
