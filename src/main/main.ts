import { app, BrowserWindow, dialog, Menu, session } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { closeAllSshConnections } from './adapters/ssh';
import { ConsoleManager } from './console';
import { registerIpc } from './ipc';
import { SshTerminalManager } from './sshTerminal';
import { JsonStore } from './store';
import { createAppCipher } from './vault';

const APP_NAME = 'InfraManager';
const APP_ID = 'com.inframanager.desktop';

function resolveDataDir(): string {
  const override = process.env.INFRAMANAGER_DATA_DIR?.trim();
  const dir = override || path.join(app.getPath('appData'), APP_NAME);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

let dataDir: string;
try {
  dataDir = resolveDataDir();
} catch (error) {
  const detail = error instanceof Error ? error.message : 'erreur inconnue';
  console.error('[InfraManager] Dossier de données inaccessible :', error);
  dialog.showErrorBox(
    'InfraManager — démarrage impossible',
    `Le dossier de données de l’application est inaccessible (${detail}). Vérifiez les droits d’accès au dossier puis relancez InfraManager.`,
  );
  process.exit(1);
}

const ERROR_LOG_MAX_BYTES = 256 * 1024;

/** Journalise une erreur du processus principal sans jamais interrompre l’application. */
function logMainError(label: string, error: unknown): void {
  const detail = error instanceof Error ? `${error.message}${error.stack ? `\n${error.stack}` : ''}` : String(error);
  console.error(`[InfraManager] ${label} :`, error);
  try {
    const file = path.join(dataDir, 'errors.log');
    if (fs.existsSync(file) && fs.statSync(file).size > ERROR_LOG_MAX_BYTES) {
      fs.rmSync(`${file}.old`, { force: true });
      fs.renameSync(file, `${file}.old`);
    }
    fs.appendFileSync(file, `[${new Date().toISOString()}] ${label} : ${detail}\n`, { encoding: 'utf8', mode: 0o600 });
  } catch {
    // Le journal d’erreurs est facultatif : il ne doit jamais aggraver une erreur.
  }
}

// Une erreur isolée est notée dans errors.log ; elle n’arrête pas la surveillance en cours.
process.on('uncaughtException', (error) => {
  logMainError('Exception non gérée', error);
});
process.on('unhandledRejection', (reason) => {
  logMainError('Promesse rejetée sans gestion', reason);
});

app.setPath('userData', dataDir);
app.setName(APP_NAME);
if (process.platform === 'win32') app.setAppUserModelId(APP_ID);

let mainWindow: BrowserWindow | null = null;
let store: JsonStore | null = null;
let consoleManager: ConsoleManager | null = null;
let sshManager: SshTerminalManager | null = null;

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });
}

function sendToRenderer(channel: string, payload: unknown): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const contents = mainWindow.webContents;
  if (contents.isDestroyed()) return;
  contents.send(channel, payload);
}

function resolveWindowIcon(): string | undefined {
  const candidates = app.isPackaged
    ? [path.join(process.resourcesPath, 'icon.png')]
    : [path.join(__dirname, '..', 'build', 'icon.png')];
  return candidates.find((candidate) => fs.existsSync(candidate));
}

async function createMainWindow(): Promise<void> {
  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  const icon = resolveWindowIcon();
  const win = new BrowserWindow({
    width: 1460,
    height: 920,
    minWidth: 1120,
    minHeight: 720,
    show: false,
    backgroundColor: '#09090B',
    title: APP_NAME,
    icon,
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#0A0A0C',
      symbolColor: '#D4D4D8',
      height: 44,
    },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
      devTools: !app.isPackaged || process.env.INFRAMANAGER_DEVTOOLS === '1',
    },
  });
  mainWindow = win;

  win.once('ready-to-show', () => {
    if (!win.isDestroyed()) win.show();
  });

  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
  });

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, url) => {
    const currentUrl = win.webContents.getURL();
    if (url !== currentUrl) event.preventDefault();
  });
  win.webContents.on('will-attach-webview', (event) => event.preventDefault());

  // Récupération automatique si le processus d’affichage plante ou si l’interface ne se charge pas.
  let rendererCrashTimes: number[] = [];
  let loadRetried = false;
  win.webContents.on('did-finish-load', () => {
    loadRetried = false;
  });
  win.webContents.on('did-fail-load', (_event, errorCode, errorDescription, _validatedUrl, isMainFrame) => {
    if (!isMainFrame || errorCode === -3 || win.isDestroyed()) return; // -3 : navigation interrompue volontairement.
    logMainError('Chargement de l’interface impossible', new Error(`${errorDescription} (code ${errorCode})`));
    if (loadRetried) return;
    loadRetried = true;
    setTimeout(() => {
      if (!win.isDestroyed()) win.webContents.reload();
    }, 600);
  });
  win.webContents.on('render-process-gone', (_event, details) => {
    if (win.isDestroyed()) return;
    logMainError('Processus d’affichage arrêté', new Error(`Raison : ${details.reason} (code ${details.exitCode})`));
    if (details.reason === 'clean-exit') return;
    const now = Date.now();
    rendererCrashTimes = rendererCrashTimes.filter((time) => now - time < 60_000);
    if (rendererCrashTimes.length >= 3) {
      dialog.showErrorBox(
        'InfraManager',
        'L’interface s’est arrêtée plusieurs fois de suite. L’application va se fermer. Redémarrez-la pour continuer.',
      );
      app.quit();
      return;
    }
    rendererCrashTimes.push(now);
    setTimeout(() => {
      if (!win.isDestroyed()) win.webContents.reload();
    }, 400);
  });
  win.on('unresponsive', () => {
    logMainError('Interface non réactive', new Error('Le processus d’affichage ne répond plus.'));
  });

  if (!app.isPackaged) {
    win.webContents.on('before-input-event', (event, input) => {
      if (input.type === 'keyDown' && input.key === 'F12') {
        win.webContents.toggleDevTools();
        event.preventDefault();
      }
    });
  }

  if (devServerUrl) {
    await win.loadURL(devServerUrl);
  } else {
    await win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

async function start(): Promise<void> {
  session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
  session.defaultSession.setPermissionCheckHandler(() => false);

  const cipher = createAppCipher(dataDir);
  store = new JsonStore(dataDir, cipher);
  const activeStore = store;
  consoleManager = new ConsoleManager((event) => sendToRenderer('console:event', event));
  sshManager = new SshTerminalManager((id) => activeStore.getIntegration(id), (event) => sendToRenderer('ssh:event', event));

  registerIpc({
    store,
    cipher,
    dataDir,
    consoleManager,
    sshManager,
  });

  Menu.setApplicationMenu(null);
  await createMainWindow();
}

if (gotSingleInstanceLock) {
  app.whenReady().then(start).catch((error: unknown) => {
    logMainError('Échec du démarrage', error);
    const detail = error instanceof Error ? error.message : String(error);
    dialog.showErrorBox('InfraManager — démarrage impossible', `L’application n’a pas pu démarrer : ${detail}`);
    app.quit();
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0 && store) {
      createMainWindow().catch((error: unknown) => logMainError('Création de la fenêtre impossible', error));
    }
  });

  app.on('window-all-closed', () => {
    app.quit();
  });

  app.on('before-quit', () => {
    // Chaque nettoyage est isolé : un incident ne doit pas empêcher les autres ni bloquer la fermeture.
    try {
      store?.flush();
    } catch (error) {
      logMainError('Écriture du journal à la fermeture', error);
    }
    try {
      consoleManager?.closeAll();
    } catch (error) {
      logMainError('Fermeture des consoles', error);
    }
    try {
      sshManager?.closeAll();
    } catch (error) {
      logMainError('Fermeture des terminaux SSH', error);
    }
    try {
      closeAllSshConnections();
    } catch (error) {
      logMainError('Fermeture des connexions SSH', error);
    }
  });
}
