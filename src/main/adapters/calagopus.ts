import type { IntegrationRecord, OverviewData, PanelData, PanelServer } from '../../shared/types';
import {
  asRecord,
  ensureOk,
  joinUrl,
  mapLimit,
  parseJson,
  request,
  requireSecret,
  safeNumber,
  safeString,
  type HttpResponse,
} from '../http';
import type { Adapter, AdapterAction, AdapterOverview, AdapterTest } from './types';
import {
  fetchPaged,
  isRecord,
  mbToBytes,
  normalizeServerState,
  panelBaseUrl,
  panelTls,
} from './panelShared';

async function calagopusRaw(
  integration: IntegrationRecord,
  path: string,
  options: { method?: string; json?: unknown; accept?: string } = {},
): Promise<HttpResponse> {
  const apiKey = requireSecret(integration, 'apiKey', 'La clé API Calagopus');
  const response = await request(joinUrl(panelBaseUrl(integration), path), {
    method: options.method ?? 'GET',
    json: options.json,
    ignoreTls: panelTls(integration),
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: options.accept ?? 'application/json',
    },
  });
  ensureOk(response, 'API Calagopus');
  return response;
}

async function calagopusRequest<T = unknown>(
  integration: IntegrationRecord,
  path: string,
  options: { method?: string; json?: unknown } = {},
): Promise<T> {
  const response = await calagopusRaw(integration, path, options);
  if (!response.text.trim()) return undefined as T;
  return parseJson<T>(response);
}

interface CalagopusServer {
  id: string;
  uuid: string;
  identifier: string;
  name: string;
  node?: string;
  state: PanelServer['state'];
  suspended: boolean;
  cpuLimitPercent?: number;
  memoryLimitBytes?: number;
  diskLimitBytes?: number;
  cpuPercent?: number | null;
  memoryBytes?: number | null;
  diskBytes?: number | null;
  egg?: string;
  address?: string;
}

function mapServer(raw: unknown): CalagopusServer | null {
  const server = asRecord(raw);
  const uuid = safeString(server.uuid);
  if (!uuid) return null;
  const short = safeString(server.uuid_short) || safeString(server.uuidShort) || uuid;
  const limits = isRecord(server.limits) ? server.limits : {};
  const allocation = asRecord(server.allocation);
  const egg = isRecord(server.egg) ? server.egg : {};
  const allocationHost = safeString(allocation.ip_alias) || safeString(allocation.ip);
  const allocationPort = safeString(allocation.port);
  const nodeName = safeString(server.node_name) || (isRecord(server.node) ? safeString(server.node.name) : safeString(server.node));
  const suspended = server.is_suspended === true || server.suspended === true;
  return {
    id: uuid,
    uuid,
    identifier: short,
    name: safeString(server.name) || short,
    node: nodeName || undefined,
    state: normalizeServerState(server.status, suspended),
    suspended,
    cpuLimitPercent: safeNumber(limits.cpu),
    memoryLimitBytes: mbToBytes(safeNumber(limits.memory)),
    diskLimitBytes: mbToBytes(safeNumber(limits.disk)),
    cpuPercent: null,
    memoryBytes: null,
    diskBytes: null,
    egg: safeString(egg.name) || undefined,
    address: allocationHost && allocationPort ? `${allocationHost}:${allocationPort}` : undefined,
  };
}

function calagopusPageOf(payload: unknown): { list: unknown[]; total: number; perPage: number } {
  const record = asRecord(payload);
  const pagination = isRecord(record.servers) ? record.servers : record;
  const list = Array.isArray(pagination.data) ? pagination.data : Array.isArray(payload) ? payload : [];
  const total = safeNumber(pagination.total) ?? list.length;
  const perPage = safeNumber(pagination.per_page) ?? 100;
  return { list, total, perPage };
}

async function fetchServers(integration: IntegrationRecord): Promise<CalagopusServer[]> {
  const payloads = await fetchPaged(
    (page) => calagopusRequest<unknown>(integration, `/api/client/servers?page=${page}&per_page=100`),
    (first) => {
      const { total, perPage } = calagopusPageOf(first);
      return Math.ceil(total / Math.max(perPage, 1));
    },
  );
  const servers: CalagopusServer[] = [];
  for (const payload of payloads) {
    for (const raw of calagopusPageOf(payload).list) {
      const server = mapServer(raw);
      if (server) servers.push(server);
    }
  }
  return servers;
}

async function test(integration: IntegrationRecord): Promise<AdapterTest> {
  const started = Date.now();
  const payload = await calagopusRequest<unknown>(integration, '/api/client/servers?page=1&per_page=1');
  const record = asRecord(payload);
  const servers = isRecord(record.servers) ? record.servers : record;
  const total = safeNumber(servers.total) ?? (Array.isArray(servers.data) ? servers.data.length : 0);
  return {
    ok: true,
    message: `Connexion Calagopus réussie — ${total} serveur(s) accessible(s).`,
    latencyMs: Date.now() - started,
    details: [`${total} serveur(s) visibles avec cette clé API`],
  };
}

function normalizeResourceState(value: unknown): PanelServer['state'] | undefined {
  if (value === undefined || value === null) return undefined;
  const state = normalizeServerState(value);
  return state === 'unknown' ? undefined : state;
}

async function overview(integration: IntegrationRecord): Promise<AdapterOverview> {
  const servers = await fetchServers(integration);
  const subset = servers.slice(0, 30);
  let liveCount = 0;
  let failures = 0;

  await mapLimit(subset, 4, async (server) => {
    try {
      const payload = await calagopusRequest<unknown>(integration, `/api/client/servers/${encodeURIComponent(server.id)}/resources`);
      const outer = asRecord(payload);
      const resources = asRecord(outer.resources ?? outer.data ?? payload);
      const utilization = asRecord(resources.utilization);
      const state = normalizeResourceState(resources.state ?? resources.status ?? utilization.state);
      if (state) server.state = state;
      const memory = safeNumber(resources.memory_bytes ?? resources.memory ?? utilization.memory_bytes);
      const disk = safeNumber(resources.disk_bytes ?? resources.disk ?? utilization.disk_bytes);
      const cpu = safeNumber(resources.cpu_absolute ?? resources.cpu_percent ?? resources.cpu ?? utilization.cpu_absolute);
      if (memory !== undefined) server.memoryBytes = memory;
      if (disk !== undefined) server.diskBytes = disk;
      if (cpu !== undefined) server.cpuPercent = cpu;
      liveCount += 1;
    } catch {
      failures += 1;
    }
  });

  const warnings: string[] = [];
  if (failures > 0) warnings.push(`Ressources en direct indisponibles pour ${failures} serveur(s).`);
  const data: PanelData = {
    kind: 'panel',
    provider: 'calagopus',
    servers: servers as PanelServer[],
    nodes: [],
    capabilities: {
      power: true,
      console: true,
      admin: false,
      resources: liveCount > 0 || servers.length === 0,
    },
  };
  return {
    data: data as OverviewData,
    warning: warnings.length ? warnings.join(' ') : undefined,
    status: failures > 0 && liveCount === 0 && servers.length > 0 ? 'degraded' : 'online',
  };
}

const SIGNAL_LABELS: Record<string, string> = {
  start: 'Démarrage demandé',
  stop: 'Arrêt demandé',
  restart: 'Redémarrage demandé',
  kill: 'Arrêt forcé demandé',
};

async function action(integration: IntegrationRecord, actionName: string, params: Record<string, unknown>): Promise<AdapterAction> {
  if (actionName !== 'server.power') throw new Error('Action Calagopus inconnue.');
  const serverId = safeString(params.serverId);
  const signal = safeString(params.signal);
  if (!serverId) throw new Error('Serveur invalide.');
  if (!['start', 'stop', 'restart', 'kill'].includes(signal)) throw new Error('Action d’alimentation non autorisée.');
  await calagopusRequest(integration, `/api/client/servers/${encodeURIComponent(serverId)}/power`, { method: 'POST', json: { action: signal } });
  const serverName = safeString(params.serverName).slice(0, 80) || serverId;
  return { message: `${SIGNAL_LABELS[signal]} pour « ${serverName} ».` };
}

export async function calagopusServerLogs(integration: IntegrationRecord, serverId: string): Promise<string[]> {
  const response = await calagopusRaw(integration, `/api/client/servers/${encodeURIComponent(serverId)}/logs?lines=200`, { accept: 'text/plain, application/json' });
  const contentType = safeString(response.headers['content-type']).toLowerCase();
  if (contentType.includes('json')) {
    try {
      const payload = JSON.parse(response.text) as unknown;
      const record = asRecord(payload);
      const logs = record.logs ?? asRecord(record.data).logs ?? record.data;
      if (Array.isArray(logs)) return logs.map((line) => String(line));
      if (typeof logs === 'string') return logs.split(/\r?\n/);
    } catch {
      // Fall through to plain text parsing.
    }
  }
  return response.text.replace(/\r\n/g, '\n').replace(/\n+$/, '').split('\n');
}

export async function calagopusSendCommand(integration: IntegrationRecord, serverId: string, command: string): Promise<void> {
  await calagopusRequest(integration, `/api/client/servers/${encodeURIComponent(serverId)}/command`, { method: 'POST', json: { command } });
}

export const calagopusAdapter: Adapter = {
  kind: 'calagopus',
  test,
  overview,
  action,
};
