import { app, BrowserWindow, Menu, session } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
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

const dataDir = resolveDataDir();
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
    console.error('[InfraManager] Échec du démarrage :', error);
    app.quit();
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0 && store) {
      void createMainWindow();
    }
  });

  app.on('window-all-closed', () => {
    app.quit();
  });

  app.on('before-quit', () => {
    consoleManager?.closeAll();
    sshManager?.closeAll();
  });
}
