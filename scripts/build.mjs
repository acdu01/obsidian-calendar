import { build } from 'esbuild';
import { mkdir, copyFile, readFile } from 'node:fs/promises';
const manifest = JSON.parse(await readFile('manifest.json', 'utf8'));
const pkg = JSON.parse(await readFile('package.json', 'utf8'));
if (pkg.version !== manifest.version) throw Error('Version mismatch');
await build({
  entryPoints: ['src/main.ts'],
  outfile: 'main.js',
  bundle: true,
  platform: 'browser',
  format: 'cjs',
  target: 'es2021',
  external: ['obsidian'],
  legalComments: 'none',
});
const dir = 'dist/' + manifest.id;
await mkdir(dir, { recursive: true });
for (const file of ['main.js', 'manifest.json', 'styles.css']) await copyFile(file, dir + '/' + file);
