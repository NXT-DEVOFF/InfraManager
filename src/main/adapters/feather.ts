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

export async function featherRequest<T = unknown>(
  integration: IntegrationRecord,
  path: string,
  options: { method?: string; json?: unknown } = {},
): Promise<T> {
  const apiKey = requireSecret(integration, 'apiKey', 'La clé API FeatherPanel');
  const response = await request(joinUrl(panelBaseUrl(integration), path), {
    method: options.method ?? 'GET',
    json: options.json,
    ignoreTls: panelTls(integration),
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: 'application/json',
    },
  });
  ensureOk(response, 'API FeatherPanel');
  if (!response.text.trim()) return undefined as T;
  const payload = parseJson<unknown>(response);
  if (isRecord(payload)) {
    if (payload.success === false) {
      const message = safeString(payload.error_message) || safeString(payload.message) || 'Requête refusée par FeatherPanel.';
      throw new Error(`API FeatherPanel : ${message}.`);
    }
    if ('data' in payload) return payload.data as T;
  }
  return payload as T;
}

interface FeatherServer {
  id: string;
  uuid?: string;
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

function mapServer(raw: unknown): FeatherServer | null {
  const server = asRecord(raw);
  const shortId = safeString(server.uuidShort) || safeString(server.uuid_short) || safeString(server.identifier) || safeString(server.uuid);
  if (!shortId) return null;
  const node = isRecord(server.node) ? safeString(server.node.name) || safeString(server.node.fqdn) : safeString(server.node);
  const spell = isRecord(server.spell) ? server.spell : isRecord(server.egg) ? server.egg : {};
  const allocation = isRecord(server.allocation) ? server.allocation : {};
  const allocationHost = safeString(allocation.ip_alias) || safeString(allocation.ip);
  const allocationPort = safeString(allocation.port);
  const limits = isRecord(server.limits) ? server.limits : {};
  const suspended = server.suspended === true || server.is_suspended === true || safeString(server.status).toLowerCase() === 'suspended';
  const memoryMb = safeNumber(server.memory) ?? safeNumber(limits.memory);
  const diskMb = safeNumber(server.disk) ?? safeNumber(limits.disk);
  const cpu = safeNumber(server.cpu) ?? safeNumber(limits.cpu);
  return {
    id: shortId,
    uuid: safeString(server.uuid) || undefined,
    identifier: shortId,
    name: safeString(server.name) || shortId,
    node: node || undefined,
    state: normalizeServerState(server.status, suspended),
    suspended,
    cpuLimitPercent: cpu,
    memoryLimitBytes: mbToBytes(memoryMb),
    diskLimitBytes: mbToBytes(diskMb),
    cpuPercent: null,
    memoryBytes: null,
    diskBytes: null,
    egg: safeString(spell.name) || undefined,
    address: allocationHost && allocationPort ? `${allocationHost}:${allocationPort}` : undefined,
  };
}

function featherPageOf(data: unknown): { list: unknown[]; pages: number } {
  const payload = isRecord(data) ? data : {};
  const list = Array.isArray(payload.servers) ? payload.servers : Array.isArray(data) ? data : [];
  const pagination = isRecord(payload.pagination) ? payload.pagination : {};
  const pages = safeNumber(pagination.total_pages) ?? safeNumber(pagination.last_page) ?? 1;
  return { list, pages };
}

async function fetchServers(integration: IntegrationRecord): Promise<FeatherServer[]> {
  const payloads = await fetchPaged(
    (page) => featherRequest<unknown>(integration, `/api/user/servers?page=${page}&limit=100&view_all=false`),
    (first) => featherPageOf(first).pages,
  );
  const servers: FeatherServer[] = [];
  for (const data of payloads) {
    for (const raw of featherPageOf(data).list) {
      const server = mapServer(raw);
      if (server) servers.push(server);
    }
  }
  return servers;
}

async function test(integration: IntegrationRecord): Promise<AdapterTest> {
  const started = Date.now();
  const data = await featherRequest<unknown>(integration, '/api/user/session');
  const record = asRecord(data);
  const user = asRecord(record.user_info ?? record.user);
  const username = safeString(user.username) || safeString(user.email);
  const details = [
    username ? `Compte : ${username}` : 'Session authentifiée',
    user.email ? `E-mail : ${safeString(user.email)}` : '',
  ].filter(Boolean);
  return {
    ok: true,
    message: username ? `Connexion FeatherPanel réussie en tant que ${username}.` : 'Connexion FeatherPanel réussie.',
    latencyMs: Date.now() - started,
    details,
  };
}

async function overview(integration: IntegrationRecord): Promise<AdapterOverview> {
  const servers = await fetchServers(integration);
  const subset = servers.slice(0, 30);
  let liveCount = 0;
  let failures = 0;

  await mapLimit(subset, 4, async (server) => {
    try {
      const data = await featherRequest<unknown>(integration, `/api/user/servers/${encodeURIComponent(server.id)}/resources`);
      const resources = asRecord(data);
      const state = resources.state;
      if (state !== undefined && state !== null) server.state = normalizeServerState(state, server.suspended);
      const memory = safeNumber(resources.memory_bytes);
      const disk = safeNumber(resources.disk_bytes);
      const cpu = safeNumber(resources.cpu_absolute);
      if (memory !== undefined) server.memoryBytes = memory;
      if (disk !== undefined) server.diskBytes = disk;
      if (cpu !== undefined) server.cpuPercent = cpu;
      const limits = asRecord(resources.limits);
      const memoryMb = safeNumber(limits.memory_mb);
      const diskMb = safeNumber(limits.disk_mb);
      const cpuLimit = safeNumber(limits.cpu);
      if (memoryMb !== undefined) server.memoryLimitBytes = mbToBytes(memoryMb);
      if (diskMb !== undefined) server.diskLimitBytes = mbToBytes(diskMb);
      if (cpuLimit !== undefined) server.cpuLimitPercent = cpuLimit;
      liveCount += 1;
    } catch {
      failures += 1;
    }
  });

  const warnings: string[] = [];
  if (failures > 0) warnings.push(`Ressources en direct indisponibles pour ${failures} serveur(s).`);
  const data: PanelData = {
    kind: 'panel',
    provider: 'feather',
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
  if (actionName !== 'server.power') throw new Error('Action FeatherPanel inconnue.');
  const serverId = safeString(params.serverId);
  const signal = safeString(params.signal);
  if (!serverId) throw new Error('Serveur invalide.');
  if (!['start', 'stop', 'restart', 'kill'].includes(signal)) throw new Error('Action d’alimentation non autorisée.');
  await featherRequest(integration, `/api/user/servers/${encodeURIComponent(serverId)}/power/${signal}`, { method: 'POST' });
  const serverName = safeString(params.serverName).slice(0, 80) || serverId;
  return { message: `${SIGNAL_LABELS[signal]} pour « ${serverName} ».` };
}

export async function featherServerLogs(integration: IntegrationRecord, serverId: string): Promise<string[]> {
  const data = await featherRequest<unknown>(integration, `/api/user/servers/${encodeURIComponent(serverId)}/logs`);
  if (Array.isArray(data)) return data.map((line) => String(line));
  if (typeof data === 'string') return data.split(/\r?\n/);
  const record = asRecord(data);
  const response = record.response ?? record.logs ?? record.lines;
  if (Array.isArray(response)) return response.map((line) => String(line));
  if (typeof response === 'string') return response.split(/\r?\n/);
  return [];
}

export async function featherSendCommand(integration: IntegrationRecord, serverId: string, command: string): Promise<AdapterAction> {
  const serverName = serverId;
  await featherRequest(integration, `/api/user/servers/${encodeURIComponent(serverId)}/command`, { method: 'POST', json: { command } });
  return { message: `Commande envoyée à « ${serverName} ».` };
}

export const featherAdapter: Adapter = {
  kind: 'feather',
  test,
  overview,
  action,
};
