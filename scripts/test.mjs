import { build } from 'esbuild'; import { spawnSync } from 'node:child_process';
let bad = 0;
for (const t of ['rules', 'feel', 'attachments', 'pose', 'motions', 'skins', 'lessons', 'teams']) {
  await build({ entryPoints: [`test/${t}.ts`], bundle: true, platform: 'node', format: 'esm', outfile: `dist/${t}.mjs`, logLevel: 'error' });
  bad ||= spawnSync(process.execPath, [`dist/${t}.mjs`], { stdio: 'inherit' }).status ?? 1;
}
process.exit(bad);
