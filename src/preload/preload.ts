import { contextBridge, ipcRenderer } from 'electron';
import type {
  ActionRequest,
  ActionResponse,
  ActivityEntry,
  AppInfo,
  AppSettings,
  ConsoleEvent,
  DeployKind,
  DeployOptions,
  DeployRequest,
  DeployResult,
  DeploySelection,
  DnsLookupResult,
  HttpCheckResult,
  InfraBridge,
  IntegrationPublic,
  OpenConsoleResult,
  OpenSshResult,
  PortCheckResult,
  ProxmoxSnapshot,
  SaveIntegrationInput,
  Snapshot,
  SshEvent,
  TestIntegrationInput,
  TestIntegrationResult,
} from '../shared/types';

interface Envelope<T> {
  ok: boolean;
  value?: T;
  error?: string;
}

async function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  const result = (await ipcRenderer.invoke(channel, ...args)) as Envelope<T> | undefined;
  if (!result || !result.ok) throw new Error(result?.error || 'Erreur inconnue.');
  return result.value as T;
}

const bridge: InfraBridge = {
  getAppInfo: () => invoke<AppInfo>('app:info'),
  listIntegrations: () => invoke<IntegrationPublic[]>('integrations:list'),
  saveIntegration: (input: SaveIntegrationInput) => invoke<IntegrationPublic>('integrations:save', input),
  removeIntegration: (id: string) => invoke<void>('integrations:remove', id),
  testIntegration: (input: TestIntegrationInput) => invoke<TestIntegrationResult>('integrations:test', input),
  overviewAll: () => invoke<Snapshot[]>('infra:overviewAll'),
  overview: (integrationId: string) => invoke<Snapshot>('infra:overview', integrationId),
  action: (request: ActionRequest) => invoke<ActionResponse>('infra:action', request),
  getActivity: () => invoke<ActivityEntry[]>('activity:list'),
  clearActivity: () => invoke<void>('activity:clear'),
  getSettings: () => invoke<AppSettings>('settings:get'),
  saveSettings: (settings: AppSettings) => invoke<AppSettings>('settings:save', settings),
  openExternal: (url: string) => invoke<void>('app:openExternal', url),
  openDataDir: () => invoke<void>('app:openDataDir'),
  copyText: (text: string) => invoke<void>('app:copyText', text),
  readClipboardText: () => invoke<string>('app:readClipboardText'),

  openServerConsole: (integrationId: string, serverId: string) => invoke<OpenConsoleResult>('console:open', integrationId, serverId),
  closeServerConsole: (integrationId: string, serverId: string) => invoke<void>('console:close', integrationId, serverId),
  sendServerCommand: (integrationId: string, serverId: string, command: string) =>
    invoke<ActionResponse>('console:command', integrationId, serverId, command),
  onConsoleEvent: (listener: (event: ConsoleEvent) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, payload: ConsoleEvent) => listener(payload);
    ipcRenderer.on('console:event', wrapped);
    return () => {
      ipcRenderer.removeListener('console:event', wrapped);
    };
  },

  openSshTerminal: (integrationId: string, cols: number, rows: number) => invoke<OpenSshResult>('ssh:open', integrationId, cols, rows),
  writeSshTerminal: (sessionId: string, data: string) => ipcRenderer.send('ssh:write', sessionId, data),
  resizeSshTerminal: (sessionId: string, cols: number, rows: number) => ipcRenderer.send('ssh:resize', sessionId, cols, rows),
  closeSshTerminal: (sessionId: string) => ipcRenderer.send('ssh:close', sessionId),
  onSshEvent: (listener: (event: SshEvent) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, payload: SshEvent) => listener(payload);
    ipcRenderer.on('ssh:event', wrapped);
    return () => {
      ipcRenderer.removeListener('ssh:event', wrapped);
    };
  },

  deployOptions: (integrationId: string, kind: DeployKind, selection?: DeploySelection) =>
    invoke<DeployOptions>('deploy:options', integrationId, kind, selection ?? {}),
  deployCreate: (request: DeployRequest) => invoke<DeployResult>('deploy:create', request),
  listSnapshots: (integrationId: string, node: string, type: 'qemu' | 'lxc', vmid: number) =>
    invoke<ProxmoxSnapshot[]>('snapshots:list', integrationId, node, type, vmid),
  createSnapshot: (integrationId: string, node: string, type: 'qemu' | 'lxc', vmid: number, name: string, description?: string) =>
    invoke<DeployResult>('snapshots:create', integrationId, node, type, vmid, name, description),
  deleteSnapshot: (integrationId: string, node: string, type: 'qemu' | 'lxc', vmid: number, name: string) =>
    invoke<DeployResult>('snapshots:delete', integrationId, node, type, vmid, name),
  rollbackSnapshot: (integrationId: string, node: string, type: 'qemu' | 'lxc', vmid: number, name: string) =>
    invoke<DeployResult>('snapshots:rollback', integrationId, node, type, vmid, name),
  networkDns: (host: string) => invoke<DnsLookupResult>('net:dns', host),
  networkPort: (host: string, port: number) => invoke<PortCheckResult>('net:port', host, port),
  networkHttp: (url: string) => invoke<HttpCheckResult>('net:http', url),
};

contextBridge.exposeInMainWorld('infra', bridge);
