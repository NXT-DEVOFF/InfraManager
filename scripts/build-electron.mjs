import { build } from 'esbuild';
import { mkdirSync } from 'node:fs';

mkdirSync('dist-electron', { recursive: true });

const common = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  sourcemap: false,
  minify: true,
  charset: 'utf8',
  logLevel: 'info',
};

await build({
  ...common,
  entryPoints: ['src/main/main.ts'],
  outfile: 'dist-electron/main.cjs',
  external: ['electron', 'ssh2', 'ws'],
});

await build({
  ...common,
  entryPoints: ['src/preload/preload.ts'],
  outfile: 'dist-electron/preload.cjs',
  external: ['electron'],
});
