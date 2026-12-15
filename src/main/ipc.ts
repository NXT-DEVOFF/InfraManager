import { app, clipboard, ipcMain, shell } from 'electron';
import type {
  ActionResponse,
  ActivityLevel,
  AppInfo,
  AppSettings,
  IntegrationKind,
  IntegrationRecord,
  SaveIntegrationInput,
  Snapshot,
  TestIntegrationInput,
  TestIntegrationResult,
} from '../shared/types';
import { mapLimit } from './http';
import type { Cipher } from './store';
import { JsonStore } from './store';
import type { ConsoleManager } from './console';
import type { SshTerminalManager } from './sshTerminal';
import { ADAPTERS, getAdapter, invalidateIntegrationCache } from './adapters';
import { sshTargetLabel } from './adapters/ssh';

interface HandlerEnvelope<T> {
  ok: boolean;
  value?: T;
  error?: string;
}

type Handler = (...args: unknown[]) => unknown | Promise<unknown>;

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message || 'Erreur inconnue.';
  if (typeof error === 'string' && error.trim()) return error;
  return 'Erreur inconnue.';
}

function cleanError(error: unknown): string {
  const message = errorMessage(error);
  return message.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, '');
}

function register(channel: string, handler: Handler): void {
  ipcMain.handle(channel, async (_event, ...args: unknown[]): Promise<HandlerEnvelope<unknown>> => {
    try {
      const value = await handler(...args);
      return { ok: true, value };
    } catch (error) {
      return { ok: false, error: cleanError(error) };
    }
  });
}

function asObject(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label} invalide.`);
  return value as Record<string, unknown>;
}

function asString(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${label} invalide.`);
  return value;
}

async function buildSnapshot(store: JsonStore, publicEntry: { id: string; kind: IntegrationKind; name: string }): Promise<Snapshot> {
  const started = Date.now();
  const checkedAt = new Date().toISOString();
  try {
    const integration = store.getIntegration(publicEntry.id);
    if (!integration) {
      return { integrationId: publicEntry.id, ok: false, status: 'offline', checkedAt, latencyMs: 0, error: 'Intégration introuvable.' };
    }
    const adapter = getAdapter(integration.kind);
    const result = await adapter.overview(integration);
    return {
      integrationId: integration.id,
      ok: true,
      status: result.status ?? 'online',
      checkedAt,
      latencyMs: Date.now() - started,
      warning: result.warning,
      data: result.data,
    };
  } catch (error) {
    return {
      integrationId: publicEntry.id,
      ok: false,
      status: 'offline',
      checkedAt,
      latencyMs: Date.now() - started,
      error: cleanError(error),
    };
  }
}

export interface IpcDependencies {
  store: JsonStore;
  cipher: Cipher;
  dataDir: string;
  consoleManager: ConsoleManager;
  sshManager: SshTerminalManager;
}

export function registerIpc(deps: IpcDependencies): void {
  const { store, cipher, dataDir, consoleManager, sshManager } = deps;

  const log = (level: ActivityLevel, message: string, integration?: { id: string; name: string; kind: IntegrationKind }, detail?: string) => {
    store.addActivity({
      level,
      message,
      detail,
      integrationId: integration?.id,
      integrationName: integration?.name,
      kind: integration?.kind,
    });
  };

  register('app:info', (): AppInfo => ({
    version: app.getVersion(),
    dataDir,
    cipherLabel: cipher.label,
    cipherSecure: cipher.secure,
    platform: process.platform,
  }));

  register('integrations:list', () => store.listIntegrations());

  register('integrations:save', (rawInput: unknown) => {
    const input = asObject(rawInput, 'Intégration') as unknown as SaveIntegrationInput;
    const wasEdit = Boolean(input.id);
    const saved = store.saveIntegration(input);
    invalidateIntegrationCache(saved.id);
    consoleManager.closeIntegration(saved.id);
    sshManager.closeForIntegration(saved.id);
    const ref = { id: saved.id, name: saved.name, kind: saved.kind };
    log('info', wasEdit ? `Intégration modifiée : ${saved.name}` : `Intégration ajoutée : ${saved.name}`, ref);
    return saved;
  });

  register('integrations:remove', (rawId: unknown) => {
    const id = asString(rawId, 'Identifiant');
    const existing = store.listIntegrations().find((entry) => entry.id === id);
    consoleManager.closeIntegration(id);
    sshManager.closeForIntegration(id);
    store.removeIntegration(id);
    invalidateIntegrationCache(id);
    if (existing) {
      log('warning', `Intégration supprimée : ${existing.name}`, { id: existing.id, name: existing.name, kind: existing.kind });
    }
    return null;
  });

  register('integrations:test', async (rawInput: unknown): Promise<TestIntegrationResult> => {
    const started = Date.now();
    try {
      const input = asObject(rawInput, 'Demande de test') as unknown as TestIntegrationInput;
      const record: IntegrationRecord = store.buildTestRecord(input);
      const adapter = getAdapter(record.kind);
      const result = await adapter.test(record);
      return {
        ok: result.ok,
        message: result.message,
        latencyMs: result.latencyMs ?? Date.now() - started,
        details: result.details,
      };
    } catch (error) {
      return {
        ok: false,
        message: cleanError(error),
        latencyMs: Date.now() - started,
      };
    }
  });

  register('infra:overviewAll', async (): Promise<Snapshot[]> => {
    const integrations = store.listIntegrations();
    return mapLimit(integrations, 4, (entry) => buildSnapshot(store, entry));
  });

  register('infra:overview', async (rawId: unknown): Promise<Snapshot> => {
    const id = asString(rawId, 'Identifiant');
    const entry = store.listIntegrations().find((item) => item.id === id);
    if (!entry) throw new Error('Intégration introuvable.');
    return buildSnapshot(store, entry);
  });

  register('infra:action', async (rawRequest: unknown): Promise<ActionResponse> => {
    const request = asObject(rawRequest, 'Demande d’action');
    const integrationId = asString(request.integrationId, 'Identifiant d’intégration');
    const action = asString(request.action, 'Action');
    const params = request.params === undefined ? {} : asObject(request.params, 'Paramètres');
    if (params === null) throw new Error('Paramètres invalides.');
    const integration = store.getIntegration(integrationId);
    if (!integration) throw new Error('Intégration introuvable.');
    const adapter = ADAPTERS[integration.kind];
    if (!adapter.action) throw new Error('Cette intégration ne prend pas en charge cette action.');
    const ref = { id: integration.id, name: integration.name, kind: integration.kind };
    const silent = action === 'container.logs';
    try {
      const result = await adapter.action(integration, action, params);
      if (result.log !== false) log('success', result.message, ref);
      return { ok: true, message: result.message, data: result.data };
    } catch (error) {
      const message = cleanError(error);
      if (!silent) log('error', `Échec de l’action sur ${integration.name}`, ref, message);
      throw new Error(message);
    }
  });

  register('activity:list', () => store.listActivity());

  register('activity:clear', () => {
    store.clearActivity();
    return null;
  });

  register('settings:get', (): AppSettings => store.getSettings());

  register('settings:save', (rawSettings: unknown): AppSettings => {
    const settings = asObject(rawSettings, 'Paramètres');
    return store.saveSettings({ autoRefreshSeconds: Number(settings.autoRefreshSeconds) });
  });

  register('app:openExternal', async (rawUrl: unknown) => {
    const url = asString(rawUrl, 'Adresse');
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new Error('Adresse invalide.');
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error('Seules les adresses http:// et https:// peuvent être ouvertes.');
    }
    await shell.openExternal(parsed.toString());
    return null;
  });

  register('app:openDataDir', async () => {
    const error = await shell.openPath(dataDir);
    if (error) throw new Error(`Impossible d’ouvrir le dossier de données : ${error}`);
    return null;
  });

  register('app:copyText', (rawText: unknown) => {
    if (typeof rawText !== 'string') throw new Error('Texte à copier invalide.');
    if (rawText.length > 2_000_000) throw new Error('Le texte est trop volumineux pour être copié (2 Mo maximum).');
    clipboard.writeText(rawText);
    return null;
  });

  register('console:open', async (rawIntegrationId: unknown, rawServerId: unknown) => {
    const integrationId = asString(rawIntegrationId, 'Identifiant d’intégration');
    const serverId = asString(rawServerId, 'Identifiant de serveur');
    const integration = store.getIntegration(integrationId);
    if (!integration) throw new Error('Intégration introuvable.');
    const result = await consoleManager.open(integration, serverId);
    log('info', `Console ouverte : ${integration.name}`, { id: integration.id, name: integration.name, kind: integration.kind });
    return result;
  });

  register('console:close', (rawIntegrationId: unknown, rawServerId: unknown) => {
    if (typeof rawIntegrationId === 'string' && typeof rawServerId === 'string') {
      consoleManager.close(rawIntegrationId, rawServerId);
    }
    return null;
  });

  register('console:command', async (rawIntegrationId: unknown, rawServerId: unknown, rawCommand: unknown) => {
    const integrationId = asString(rawIntegrationId, 'Identifiant d’intégration');
    const serverId = asString(rawServerId, 'Identifiant de serveur');
    const command = asString(rawCommand, 'Commande');
    const integration = store.getIntegration(integrationId);
    if (!integration) throw new Error('Intégration introuvable.');
    await consoleManager.sendCommand(integration, serverId, command);
    log('info', `Commande console envoyée : ${integration.name}`, { id: integration.id, name: integration.name, kind: integration.kind });
    return { ok: true, message: 'Commande envoyée.' };
  });

  register('ssh:open', async (rawIntegrationId: unknown, rawCols: unknown, rawRows: unknown) => {
    const integrationId = asString(rawIntegrationId, 'Identifiant d’intégration');
    const integration = store.getIntegration(integrationId);
    if (!integration) throw new Error('Intégration introuvable.');
    if (integration.kind !== 'ssh') throw new Error('Cette intégration n’est pas un accès SSH.');
    const ref = { id: integration.id, name: integration.name, kind: integration.kind };
    try {
      const result = await sshManager.open(integrationId, Number(rawCols), Number(rawRows));
      log('success', `Session SSH ouverte : ${integration.name}`, ref, sshTargetLabel(integration));
      return result;
    } catch (error) {
      log('warning', `Connexion SSH impossible : ${integration.name}`, ref, cleanError(error));
      throw error;
    }
  });

  ipcMain.on('ssh:write', (_event, rawSessionId: unknown, rawData: unknown) => {
    if (typeof rawSessionId === 'string' && typeof rawData === 'string') sshManager.write(rawSessionId, rawData);
  });
  ipcMain.on('ssh:resize', (_event, rawSessionId: unknown, rawCols: unknown, rawRows: unknown) => {
    if (typeof rawSessionId === 'string') sshManager.resize(rawSessionId, Number(rawCols), Number(rawRows));
  });
  ipcMain.on('ssh:close', (_event, rawSessionId: unknown) => {
    if (typeof rawSessionId === 'string') sshManager.close(rawSessionId);
  });
}
