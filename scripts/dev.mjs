import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);

// Build the Electron entry points once before starting the dev session.
const buildScript = spawn(process.execPath, ['scripts/build-electron.mjs'], {
  stdio: 'inherit',
  cwd: root,
});
await new Promise((resolve, reject) => {
  buildScript.on('exit', (code) => (code === 0 ? resolve() : reject(new Error('build-electron a échoué'))));
});

const viteEntry = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');
const vite = spawn(process.execPath, [viteEntry, '--host', '127.0.0.1', '--port', '5173', '--strictPort'], {
  stdio: 'inherit',
  cwd: root,
});

const devUrl = 'http://127.0.0.1:5173';
let ready = false;
for (let i = 0; i < 80; i += 1) {
  try {
    const response = await fetch(devUrl);
    if (response.ok) {
      ready = true;
      break;
    }
  } catch {
    // Vite is still starting.
  }
  await new Promise((resolve) => setTimeout(resolve, 250));
}
if (!ready) {
  vite.kill();
  throw new Error('Le serveur de développement Vite ne répond pas.');
}

const electronPkg = await import('electron');
const electronBin = electronPkg.default;
const electron = spawn(electronBin, ['.'], {
  stdio: 'inherit',
  cwd: root,
  env: { ...process.env, VITE_DEV_SERVER_URL: devUrl },
});

const shutdown = (code = 0) => {
  if (!vite.killed) vite.kill();
  process.exit(code);
};
electron.on('exit', (code) => shutdown(typeof code === 'number' ? code : 0));
process.on('SIGINT', () => {
  electron.kill();
  shutdown(0);
});

if (!existsSync(electronBin)) {
  console.error('Binaire Electron introuvable.');
  shutdown(1);
}
