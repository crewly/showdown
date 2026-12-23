import { build } from 'esbuild'; import { spawnSync } from 'node:child_process';
for (const name of ['rules', 'skins']) {
  await build({ entryPoints: [`test/${name}.ts`], bundle: true, platform: 'node', format: 'esm', outfile: `dist/${name}.mjs`, logLevel: 'error' });
  const code = spawnSync(process.execPath, [`dist/${name}.mjs`], { stdio: 'inherit' }).status ?? 1; if (code) process.exit(code);
}
