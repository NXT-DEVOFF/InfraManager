import type { IntegrationRecord, ProxmoxData, ProxmoxGuest, ProxmoxNode } from '../../shared/types';
import {
  asRecord,
  cfgBool,
  cfgStr,
  ensureOk,
  joinUrl,
  normalizeBaseUrl,
  parseJson,
  request,
  requireSecret,
  safeNumber,
  safeString,
  type HttpResponse,
} from '../http';
import type { Adapter, AdapterOverview, AdapterTest, AdapterAction } from './types';

interface TicketEntry {
  ticket: string;
  csrf: string;
  expiresAt: number;
}

const ticketCache = new Map<string, TicketEntry>();

export function invalidateProxmoxAuth(integrationId: string): void {
  ticketCache.delete(integrationId);
}

function baseUrl(integration: IntegrationRecord): string {
  return normalizeBaseUrl(cfgStr(integration, 'url'), 8006);
}

async function authHeaders(integration: IntegrationRecord): Promise<Record<string, string>> {
  const mode = cfgStr(integration, 'authMode', 'token');
  if (mode === 'password') {
    const cached = ticketCache.get(integration.id);
    if (cached && cached.expiresAt > Date.now() + 60_000) {
      return {
        Cookie: `PVEAuthCookie=${encodeURIComponent(cached.ticket)}`,
        CSRFPreventionToken: cached.csrf,
      };
    }
    const username = cfgStr(integration, 'username');
    if (!username) throw new Error('Le nom d’utilisateur Proxmox est manquant.');
    const password = requireSecret(integration, 'password', 'Le mot de passe Proxmox');
    const response = await request(joinUrl(baseUrl(integration), '/api2/json/access/ticket'), {
      method: 'POST',
      form: { username, password },
      ignoreTls: cfgBool(integration, 'ignoreTls'),
      headers: { Accept: 'application/json' },
    });
    ensureOk(response, 'Connexion à Proxmox');
    const payload = parseJson<{ data?: { ticket?: string; CSRFPreventionToken?: string } }>(response);
    const ticket = payload?.data?.ticket;
    const csrf = payload?.data?.CSRFPreventionToken;
    if (!ticket || !csrf) throw new Error('Proxmox n’a pas renvoyé de ticket d’authentification.');
    ticketCache.set(integration.id, { ticket, csrf, expiresAt: Date.now() + 90 * 60 * 1000 });
    return {
      Cookie: `PVEAuthCookie=${encodeURIComponent(ticket)}`,
      CSRFPreventionToken: csrf,
    };
  }

  const tokenId = cfgStr(integration, 'tokenId');
  if (!tokenId) throw new Error('L’identifiant du jeton API Proxmox est manquant.');
  const tokenSecret = requireSecret(integration, 'tokenSecret', 'Le secret du jeton API Proxmox');
  return { Authorization: `PVEAPIToken=${tokenId}=${tokenSecret}` };
}

export async function proxmoxRequest<T>(integration: IntegrationRecord, path: string, method = 'GET', retry = true): Promise<T> {
  const headers = { ...(await authHeaders(integration)), Accept: 'application/json' };
  const response: HttpResponse = await request(joinUrl(baseUrl(integration), `/api2/json${path}`), {
    method,
    headers,
    body: method === 'POST' ? '' : undefined,
    ignoreTls: cfgBool(integration, 'ignoreTls'),
  });
  if (response.status === 401 && retry && cfgStr(integration, 'authMode', 'token') === 'password') {
    ticketCache.delete(integration.id);
    return proxmoxRequest<T>(integration, path, method, false);
  }
  ensureOk(response, 'Requête Proxmox');
  const payload = parseJson<{ data?: T }>(response);
  return payload?.data as T;
}

/** Envoie un formulaire POST/DELETE à l’API Proxmox et renvoie la propriété « data ». */
export async function proxmoxForm<T>(integration: IntegrationRecord, path: string, form: Record<string, string>, method = 'POST'): Promise<T> {
  const send = async () => {
    const headers = { ...(await authHeaders(integration)), Accept: 'application/json' };
    return request(joinUrl(baseUrl(integration), `/api2/json${path}`), {
      method,
      headers,
      form,
      ignoreTls: cfgBool(integration, 'ignoreTls'),
    });
  };
  let response = await send();
  if (response.status === 401 && cfgStr(integration, 'authMode', 'token') === 'password') {
    ticketCache.delete(integration.id);
    response = await send();
  }
  ensureOk(response, 'Requête Proxmox');
  const payload = parseJson<{ data?: T }>(response);
  return payload?.data as T;
}

function normalizeNode(raw: unknown): ProxmoxNode {
  const node = asRecord(raw);
  return {
    node: safeString(node.node),
    status: safeString(node.status) || 'unknown',
    cpuRatio: safeNumber(node.cpu) ?? 0,
    maxcpu: safeNumber(node.maxcpu) ?? 0,
    mem: safeNumber(node.mem) ?? 0,
    maxmem: safeNumber(node.maxmem) ?? 0,
    uptime: safeNumber(node.uptime) ?? 0,
    level: safeString(node.level) || undefined,
  };
}

function normalizeGuest(raw: unknown, forcedType?: 'qemu' | 'lxc', forcedNode?: string): ProxmoxGuest | null {
  const item = asRecord(raw);
  const rawType = forcedType ?? (safeString(item.type) === 'lxc' ? 'lxc' : safeString(item.type) === 'qemu' ? 'qemu' : undefined);
  const vmid = safeNumber(item.vmid);
  if (!rawType || !vmid) return null;
  const maxcpu = safeNumber(item.maxcpu);
  const rawCpu = safeNumber(item.cpu);
  const ratio = rawCpu === undefined ? undefined : maxcpu && maxcpu > 0 ? rawCpu / maxcpu : rawCpu;
  return {
    vmid,
    name: safeString(item.name) || `VM ${vmid}`,
    type: rawType,
    node: forcedNode || safeString(item.node),
    status: safeString(item.status) || 'unknown',
    cpuRatio: ratio,
    maxcpu,
    mem: safeNumber(item.mem),
    maxmem: safeNumber(item.maxmem),
    uptime: safeNumber(item.uptime),
    tags: safeString(item.tags) || undefined,
    template: item.template === true || item.template === 1,
  };
}

async function loadGuests(integration: IntegrationRecord, nodes: ProxmoxNode[]): Promise<ProxmoxGuest[]> {
  try {
    const resources = await proxmoxRequest<unknown[]>(integration, '/cluster/resources?type=vm');
    if (Array.isArray(resources)) {
      return resources
        .map((entry) => normalizeGuest(entry))
        .filter((entry): entry is ProxmoxGuest => entry !== null && !entry.template)
        .sort((a, b) => a.vmid - b.vmid);
    }
  } catch {
    // Fall back to per-node endpoints below (some tokens only have VM.Audit on specific nodes).
  }

  const guests: ProxmoxGuest[] = [];
  let lastError: unknown;
  let successCount = 0;
  for (const node of nodes) {
    if (node.status !== 'online') continue;
    const encodedNode = encodeURIComponent(node.node);
    for (const type of ['qemu', 'lxc'] as const) {
      try {
        const list = await proxmoxRequest<unknown[]>(integration, `/nodes/${encodedNode}/${type}`);
        successCount += 1;
        if (Array.isArray(list)) {
          for (const entry of list) {
            const guest = normalizeGuest(entry, type, node.node);
            if (guest && !guest.template) guests.push(guest);
          }
        }
      } catch (error) {
        lastError = error;
      }
    }
  }
  if (successCount === 0 && nodes.some((node) => node.status === 'online')) {
    throw lastError instanceof Error ? lastError : new Error('Impossible de lire les machines virtuelles de ce cluster.');
  }
  return guests.sort((a, b) => a.vmid - b.vmid);
}

async function test(integration: IntegrationRecord): Promise<AdapterTest> {
  const started = Date.now();
  const version = await proxmoxRequest<{ version?: string; release?: string }>(integration, '/version');
  const nodes = await proxmoxRequest<unknown[]>(integration, '/nodes');
  const nodeList = Array.isArray(nodes) ? nodes.map(normalizeNode) : [];
  const online = nodeList.filter((node) => node.status === 'online').length;
  const versionLabel = [version?.version, version?.release ? `(${version.release})` : ''].filter(Boolean).join(' ');
  const details = [
    versionLabel ? `Version : ${versionLabel}` : '',
    `${nodeList.length} nœud(s), ${online} en ligne`,
    ...nodeList.slice(0, 6).map((node) => `${node.node} — ${node.status === 'online' ? 'en ligne' : node.status}`),
  ].filter(Boolean);
  return {
    ok: true,
    message: `Connexion Proxmox réussie${nodeList.length ? ` — ${nodeList.length} nœud(s) détecté(s)` : ''}.`,
    latencyMs: Date.now() - started,
    details,
  };
}

async function overview(integration: IntegrationRecord): Promise<AdapterOverview> {
  const [nodesRaw, versionResult] = await Promise.all([
    proxmoxRequest<unknown[]>(integration, '/nodes'),
    proxmoxRequest<{ version?: string; release?: string }>(integration, '/version').catch(() => undefined),
  ]);
  const nodes = (Array.isArray(nodesRaw) ? nodesRaw : []).map(normalizeNode).filter((node) => node.node);
  if (nodes.length === 0) throw new Error('Aucun nœud Proxmox retourné. Vérifiez les permissions du jeton.');
  const guests = await loadGuests(integration, nodes);
  const version = versionResult?.version ? [versionResult.version, versionResult.release].filter(Boolean).join(' ') : undefined;
  const data: ProxmoxData = { kind: 'proxmox', version, nodes, guests };
  const offlineNodes = nodes.filter((node) => node.status !== 'online');
  const warning = offlineNodes.length > 0 ? `${offlineNodes.length} nœud(s) hors ligne : ${offlineNodes.map((node) => node.node).join(', ')}.` : undefined;
  return {
    data,
    warning,
    status: offlineNodes.length === nodes.length ? 'degraded' : 'online',
  };
}

const POWER_LABELS: Record<string, string> = {
  start: 'Démarrage demandé',
  shutdown: 'Arrêt propre demandé',
  stop: 'Arrêt forcé demandé',
  reboot: 'Redémarrage demandé',
};

async function action(integration: IntegrationRecord, actionName: string, params: Record<string, unknown>): Promise<AdapterAction> {
  if (actionName !== 'guest.power') throw new Error('Action Proxmox inconnue.');
  const node = safeString(params.node);
  const vmid = safeNumber(params.vmid);
  const type = safeString(params.type);
  const operation = safeString(params.operation);
  if (!node || !/^[A-Za-z0-9._-]+$/.test(node)) throw new Error('Nœud Proxmox invalide.');
  if (!vmid || !Number.isInteger(vmid) || vmid <= 0) throw new Error('Identifiant de machine invalide (VMID).');
  if (type !== 'qemu' && type !== 'lxc') throw new Error('Type de ressource Proxmox invalide.');
  if (!['start', 'shutdown', 'stop', 'reboot'].includes(operation)) throw new Error('Opération d’alimentation non autorisée.');
  const encodedNode = encodeURIComponent(node);
  await proxmoxRequest(integration, `/nodes/${encodedNode}/${type}/${vmid}/status/${operation}`, 'POST');
  const guestName = safeString(params.guestName).slice(0, 80) || `${type === 'qemu' ? 'VM' : 'conteneur'} ${vmid}`;
  return {
    message: `${POWER_LABELS[operation]} pour « ${guestName} » (${node}).`,
    data: undefined,
  };
}

export const proxmoxAdapter: Adapter = {
  kind: 'proxmox',
  test,
  overview,
  action,
};

