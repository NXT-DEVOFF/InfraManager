import type { IntegrationRecord, OverviewData, PanelData, PanelNode, PanelServer, ServerState } from '../../shared/types';
import {
  asRecord,
  ensureOk,
  joinUrl,
  mapLimit,
  optionalSecret,
  parseJson,
  request,
  safeNumber,
  safeString,
} from '../http';
import type { Adapter, AdapterAction, AdapterOverview, AdapterTest } from './types';
import {
  dataArray,
  fetchPaged,
  isRecord,
  mbToBytes,
  normalizeServerState,
  paginationPages,
  paginationTotal,
  panelBaseUrl,
  panelTls,
} from './panelShared';

type PteroApi = 'client' | 'application';

function apiKey(integration: IntegrationRecord, api: PteroApi): string {
  return optionalSecret(integration, api === 'client' ? 'clientKey' : 'appKey');
}

export async function pterodactylRequest<T>(integration: IntegrationRecord, api: PteroApi, path: string, options: { method?: string; json?: unknown } = {}): Promise<T> {
  const key = apiKey(integration, api);
  if (!key) {
    throw new Error(api === 'client' ? 'La clé API client Pterodactyl est requise.' : 'La clé API application Pterodactyl est requise.');
  }
  const base = panelBaseUrl(integration);
  const response = await request(joinUrl(base, `/api/${api}${path}`), {
    method: options.method ?? 'GET',
    json: options.json,
    ignoreTls: panelTls(integration),
    headers: {
      Authorization: `Bearer ${key}`,
      Accept: 'application/json',
    },
  });
  ensureOk(response, api === 'client' ? 'API client Pterodactyl' : 'API application Pterodactyl');
  if (!response.text.trim()) return undefined as T;
  return parseJson<T>(response);
}

interface PteroListServer {
  id: string;
  uuid?: string;
  identifier: string;
  name: string;
  node?: string;
  state: ServerState;
  suspended: boolean;
  egg?: string;
  address?: string;
  cpuLimitPercent?: number;
  memoryLimitBytes?: number;
  diskLimitBytes?: number;
}

function extractAccount(payload: unknown): string | undefined {
  const root = isRecord(payload) ? asRecord(payload) : {};
  const data = isRecord(root.data) ? asRecord(root.data) : root;
  const attrs = isRecord(data.attributes) ? data.attributes : data;
  const email = safeString(attrs.email);
  const username = safeString(attrs.username);
  const name = safeString(attrs.name);
  return email || username || name || undefined;
}

async function fetchClientServers(integration: IntegrationRecord): Promise<PteroListServer[]> {
  const payloads = await fetchPaged(
    (page) => pterodactylRequest<unknown>(integration, 'client', `?per_page=100&page=${page}`),
    paginationPages,
  );
  const raw: Record<string, unknown>[] = [];
  for (const payload of payloads) raw.push(...dataArray(payload).map((entry) => asRecord(entry)));

  return raw.map((entry) => {
    const attributes = isRecord(entry.attributes) ? entry.attributes : entry;
    const limits = isRecord(attributes.limits) ? attributes.limits : {};
    const suspended = attributes.is_suspended === true || attributes.suspended === true;
    const identifier = safeString(attributes.identifier) || safeString(attributes.uuid) || String(attributes.id ?? '');
    const node = isRecord(attributes.node) ? safeString(attributes.node.name) || safeString(attributes.node.fqdn) : safeString(attributes.node);
    return {
      id: identifier,
      uuid: safeString(attributes.uuid) || undefined,
      identifier,
      name: safeString(attributes.name) || identifier,
      node: node || undefined,
      state: normalizeServerState(attributes.status, suspended),
      suspended,
      egg: undefined,
      address: undefined,
      cpuLimitPercent: safeNumber(limits.cpu),
      memoryLimitBytes: mbToBytes(safeNumber(limits.memory)),
      diskLimitBytes: mbToBytes(safeNumber(limits.disk)),
    };
  }).filter((server) => server.id);
}

async function fetchClientResources(integration: IntegrationRecord, servers: PteroListServer[]): Promise<{ liveCount: number; failures: number }> {
  const subset = servers.slice(0, 30);
  let liveCount = 0;
  let failures = 0;
  await mapLimit(subset, 4, async (server) => {
    try {
      const payload = await pterodactylRequest<unknown>(integration, 'client', `/servers/${encodeURIComponent(server.id)}/resources`);
      const root = isRecord(payload) ? asRecord(payload) : {};
      const data = isRecord(root.data) ? asRecord(root.data) : root;
      const attributes = isRecord(data.attributes) ? data.attributes : data;
      const resources = isRecord(attributes.resources) ? attributes.resources : {};
      const state = attributes.current_state ?? attributes.state ?? resources.state;
      if (state !== undefined && state !== null) server.state = normalizeServerState(state, server.suspended);
      const memory = safeNumber(resources.memory_bytes);
      const disk = safeNumber(resources.disk_bytes);
      const cpu = safeNumber(resources.cpu_absolute);
      if (memory !== undefined) (server as PanelServer).memoryBytes = memory;
      if (disk !== undefined) (server as PanelServer).diskBytes = disk;
      if (cpu !== undefined) (server as PanelServer).cpuPercent = cpu;
      liveCount += 1;
    } catch {
      failures += 1;
    }
  });
  return { liveCount, failures };
}

async function fetchApplicationServers(integration: IntegrationRecord): Promise<{ servers: PteroListServer[]; total: number }> {
  const payloads = await fetchPaged(
    (page) => pterodactylRequest<unknown>(integration, 'application', `/servers?per_page=100&page=${page}&include=node,allocations`),
    paginationPages,
  );
  const raw: Record<string, unknown>[] = [];
  for (const payload of payloads) raw.push(...dataArray(payload).map((entry) => asRecord(entry)));
  const total = paginationTotal(payloads[0]) ?? raw.length;

  const servers = raw.map((entry) => {
    const attributes = isRecord(entry.attributes) ? entry.attributes : entry;
    const limits = isRecord(attributes.limits) ? attributes.limits : {};
    const relationships = isRecord(attributes.relationships) ? attributes.relationships : {};
    const nodeRelation = isRecord(relationships.node) ? asRecord(relationships.node.attributes) : {};
    const allocationsRelation = isRecord(relationships.allocations) ? relationships.allocations : {};
    const allocations = Array.isArray(allocationsRelation.data) ? allocationsRelation.data.map((item) => asRecord(asRecord(item).attributes)) : [];
    const primaryAllocation = allocations.find((allocation) => allocation.id === attributes.allocation) ?? allocations[0];
    const address = primaryAllocation
      ? `${safeString(primaryAllocation.ip_alias) || safeString(primaryAllocation.ip)}:${safeString(primaryAllocation.port)}`
      : undefined;
    const identifier = safeString(attributes.identifier) || safeString(attributes.uuid) || String(attributes.id ?? '');
    const suspended = attributes.suspended === true;
    return {
      id: identifier,
      uuid: safeString(attributes.uuid) || undefined,
      identifier,
      name: safeString(attributes.name) || identifier,
      node: safeString(nodeRelation.name) || undefined,
      state: normalizeServerState(attributes.status, suspended),
      suspended,
      egg: undefined,
      address,
      cpuLimitPercent: safeNumber(limits.cpu),
      memoryLimitBytes: mbToBytes(safeNumber(limits.memory)),
      diskLimitBytes: mbToBytes(safeNumber(limits.disk)),
    };
  }).filter((server) => server.id);

  return { servers, total };
}

async function fetchNodes(integration: IntegrationRecord): Promise<PanelNode[]> {
  const payloads = await fetchPaged(
    (page) => pterodactylRequest<unknown>(integration, 'application', `/nodes?per_page=100&page=${page}`),
    paginationPages,
  );
  const raw: Record<string, unknown>[] = [];
  for (const payload of payloads) raw.push(...dataArray(payload).map((entry) => asRecord(entry)));

  return raw.map((entry) => {
    const attributes = isRecord(entry.attributes) ? entry.attributes : entry;
    return {
      id: String(attributes.id ?? ''),
      name: safeString(attributes.name) || `Nœud ${safeString(attributes.id)}`,
      fqdn: safeString(attributes.fqdn) || undefined,
      maintenance: attributes.maintenance_mode === true,
      online: null,
    };
  }).filter((node) => node.id);
}

async function test(integration: IntegrationRecord): Promise<AdapterTest> {
  const started = Date.now();
  const hasClient = Boolean(apiKey(integration, 'client'));
  const hasApp = Boolean(apiKey(integration, 'application'));
  if (!hasClient && !hasApp) {
    throw new Error('Renseignez au moins la clé API client ou la clé API application Pterodactyl.');
  }
  const details: string[] = [];
  let account: string | undefined;
  let appTotal: number | undefined;

  if (hasClient) {
    const accountPayload = await pterodactylRequest<unknown>(integration, 'client', '/account');
    account = extractAccount(accountPayload);
    details.push(account ? `Compte client : ${account}` : 'Clé API client valide');
  }
  if (hasApp) {
    const serversPayload = await pterodactylRequest<unknown>(integration, 'application', '/servers?per_page=1');
    appTotal = paginationTotal(serversPayload) ?? 0;
    details.push(`Clé application valide : ${appTotal} serveur(s) au total`);
  }

  let message = 'Connexion Pterodactyl réussie';
  if (hasClient && account) message += ` en tant que ${account}`;
  if (hasApp && appTotal !== undefined) message += ` — ${appTotal} serveur(s) au total`;
  return { ok: true, message: `${message}.`, latencyMs: Date.now() - started, details };
}

async function overview(integration: IntegrationRecord): Promise<AdapterOverview> {
  const hasClient = Boolean(apiKey(integration, 'client'));
  const hasApp = Boolean(apiKey(integration, 'application'));
  if (!hasClient && !hasApp) {
    throw new Error('Renseignez au moins la clé API client ou la clé API application Pterodactyl.');
  }

  // Les volets client et application sont indépendants : chargement en parallèle.
  const [clientResult, appResult] = await Promise.all([
    hasClient
      ? (async () => {
          const clientServers = await fetchClientServers(integration);
          const [resourceResult, accountName] = await Promise.all([
            fetchClientResources(integration, clientServers),
            pterodactylRequest<unknown>(integration, 'client', '/account').then(extractAccount).catch(() => undefined),
          ]);
          return { clientServers, liveCount: resourceResult.liveCount, failures: resourceResult.failures, account: accountName };
        })()
      : Promise.resolve(undefined),
    hasApp
      ? Promise.all([fetchApplicationServers(integration), fetchNodes(integration)]).then(([app, fetchedNodes]) => ({ app, nodes: fetchedNodes }))
      : Promise.resolve(undefined),
  ]);

  let servers: PanelServer[] = [];
  let nodes: PanelNode[] = [];
  let account: string | undefined;
  let clientLiveCount = 0;
  let clientFailures = 0;
  const warnings: string[] = [];

  if (clientResult) {
    clientLiveCount = clientResult.liveCount;
    clientFailures = clientResult.failures;
    account = clientResult.account;
    servers = clientResult.clientServers as PanelServer[];
    if (clientFailures > 0) {
      warnings.push(`Ressources en direct indisponibles pour ${clientFailures} serveur(s).`);
    }
  }

  if (appResult) {
    const app = appResult.app;
    nodes = appResult.nodes;
    if (clientResult) {
      const liveById = new Map(clientResult.clientServers.map((server) => [server.id, server as PanelServer]));
      const merged: PanelServer[] = app.servers.map((appServer) => {
        const live = liveById.get(appServer.id);
        if (!live) return appServer as PanelServer;
        liveById.delete(appServer.id);
        return {
          ...appServer,
          state: live.state !== 'unknown' ? live.state : appServer.state,
          cpuPercent: live.cpuPercent,
          memoryBytes: live.memoryBytes,
          diskBytes: live.diskBytes,
          cpuLimitPercent: appServer.cpuLimitPercent ?? live.cpuLimitPercent,
          memoryLimitBytes: appServer.memoryLimitBytes ?? live.memoryLimitBytes,
          diskLimitBytes: appServer.diskLimitBytes ?? live.diskLimitBytes,
        };
      });
      for (const extra of liveById.values()) merged.push(extra);
      servers = merged;
    } else {
      servers = app.servers as PanelServer[];
      warnings.push('Ajoutez une clé API client pour l’état en direct, la console et les actions d’alimentation.');
    }
  }

  const data: PanelData = {
    kind: 'panel',
    provider: 'pterodactyl',
    servers,
    nodes,
    account,
    capabilities: {
      power: hasClient,
      console: hasClient,
      admin: hasApp,
      resources: hasClient && (clientLiveCount > 0 || servers.length === 0),
    },
  };
  return {
    data: data as OverviewData,
    warning: warnings.length ? warnings.join(' ') : undefined,
    status: hasClient && clientFailures > 0 && clientLiveCount === 0 ? 'degraded' : 'online',
  };
}

const SIGNAL_LABELS: Record<string, string> = {
  start: 'Démarrage demandé',
  stop: 'Arrêt demandé',
  restart: 'Redémarrage demandé',
  kill: 'Arrêt forcé demandé',
};

async function action(integration: IntegrationRecord, actionName: string, params: Record<string, unknown>): Promise<AdapterAction> {
  if (actionName !== 'server.power') throw new Error('Action Pterodactyl inconnue.');
  if (!apiKey(integration, 'client')) {
    throw new Error('La clé API client est requise pour piloter les serveurs.');
  }
  const serverId = safeString(params.serverId);
  const signal = safeString(params.signal);
  if (!serverId) throw new Error('Serveur invalide.');
  if (!['start', 'stop', 'restart', 'kill'].includes(signal)) throw new Error('Action d’alimentation non autorisée.');
  await pterodactylRequest(integration, 'client', `/servers/${encodeURIComponent(serverId)}/power`, { method: 'POST', json: { signal } });
  const serverName = safeString(params.serverName).slice(0, 80) || serverId;
  return { message: `${SIGNAL_LABELS[signal]} pour « ${serverName} ».` };
}

export interface PterodactylConsoleCredentials {
  token: string;
  socketUrl: string;
  origin: string;
}

export async function pterodactylConsoleCredentials(integration: IntegrationRecord, serverId: string): Promise<PterodactylConsoleCredentials> {
  const payload = await pterodactylRequest<unknown>(integration, 'client', `/servers/${encodeURIComponent(serverId)}/websocket`);
  const data = isRecord(payload) ? asRecord(payload.data) : {};
  const token = safeString(data.token);
  const socketUrl = safeString(data.socket);
  if (!token || !socketUrl) throw new Error('Pterodactyl n’a pas fourni d’identifiants de console.');
  return { token, socketUrl, origin: new URL(panelBaseUrl(integration)).origin };
}

export const pterodactylAdapter: Adapter = {
  kind: 'pterodactyl',
  test,
  overview,
  action,
};
