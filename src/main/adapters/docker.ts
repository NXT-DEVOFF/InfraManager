import type { DockerContainer, DockerData, IntegrationRecord, OverviewData } from '../../shared/types';
import {
  asRecord,
  cfgBool,
  cfgStr,
  ensureOk,
  joinUrl,
  normalizeBaseUrl,
  parseJson,
  request,
  safeNumber,
  safeString,
  type RequestOptions,
} from '../http';
import type { Adapter, AdapterAction, AdapterOverview, AdapterTest } from './types';

function dockerBase(integration: IntegrationRecord): string {
  const raw = cfgStr(integration, 'url');
  if (!raw) throw new Error('L’URL de l’API Docker est manquante.');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw.trim())) {
    throw new Error('L’URL Docker doit commencer par http:// ou https://.');
  }
  return normalizeBaseUrl(raw);
}

async function dockerRequest(integration: IntegrationRecord, path: string, options: RequestOptions = {}, label = 'API Docker') {
  const response = await request(joinUrl(dockerBase(integration), path), {
    ...options,
    ignoreTls: cfgBool(integration, 'ignoreTls'),
    headers: {
      Accept: 'application/json',
      ...(options.headers ?? {}),
    },
  });
  ensureOk(response, label);
  return response;
}

function formatPorts(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const ports: string[] = [];
  for (const entry of raw) {
    const port = asRecord(entry);
    const privatePort = safeNumber(port.PrivatePort);
    const publicPort = safeNumber(port.PublicPort);
    const type = safeString(port.Type) || 'tcp';
    const ip = safeString(port.IP);
    if (publicPort) {
      const host = ip && ip !== '0.0.0.0' && ip !== '::' ? `${ip}:` : '';
      ports.push(`${host}${publicPort}→${privatePort ?? '?'}/${type}`);
    } else if (privatePort) {
      ports.push(`${privatePort}/${type}`);
    }
    if (ports.length >= 6) break;
  }
  return ports;
}

function mapContainer(raw: unknown): DockerContainer | null {
  const container = asRecord(raw);
  const id = safeString(container.Id);
  if (!id) return null;
  const names = Array.isArray(container.Names) ? container.Names : [];
  const firstName = safeString(names[0]).replace(/^\//, '');
  const createdSeconds = safeNumber(container.Created);
  return {
    id,
    name: firstName || id.slice(0, 12),
    image: safeString(container.Image) || 'image inconnue',
    state: (safeString(container.State) || 'unknown').toLowerCase(),
    statusText: safeString(container.Status) || safeString(container.State) || 'État inconnu',
    ports: formatPorts(container.Ports),
    created: createdSeconds ? new Date(createdSeconds * 1000).toISOString() : '',
  };
}

async function test(integration: IntegrationRecord): Promise<AdapterTest> {
  const started = Date.now();
  const [versionRes, infoRes] = await Promise.all([
    dockerRequest(integration, '/version', { timeoutMs: 10000 }, 'Connexion Docker'),
    dockerRequest(integration, '/info', { timeoutMs: 10000 }, 'Connexion Docker').catch(() => undefined),
  ]);
  const version = parseJson<unknown>(versionRes);
  const info = infoRes ? parseJson<unknown>(infoRes) : {};
  const versionRecord = asRecord(version);
  const infoRecord = asRecord(info);
  const engineVersion = safeString(versionRecord.Version) || 'inconnue';
  const hostName = safeString(infoRecord.Name);
  const details = [
    `Moteur Docker ${engineVersion}`,
    safeString(versionRecord.ApiVersion) ? `API ${safeString(versionRecord.ApiVersion)}` : '',
    hostName ? `Hôte : ${hostName}` : '',
    safeNumber(infoRecord.ContainersRunning) !== undefined
      ? `${safeNumber(infoRecord.ContainersRunning)} conteneur(s) actif(s) sur ${safeNumber(infoRecord.Containers)}`
      : '',
  ].filter(Boolean);
  return {
    ok: true,
    message: `Connexion Docker réussie — moteur ${engineVersion}${hostName ? ` sur ${hostName}` : ''}.`,
    latencyMs: Date.now() - started,
    details,
  };
}

async function overview(integration: IntegrationRecord): Promise<AdapterOverview> {
  const [versionRes, infoRes, containersRes] = await Promise.all([
    dockerRequest(integration, '/version', { timeoutMs: 12000 }, 'Lecture de la version Docker'),
    dockerRequest(integration, '/info', { timeoutMs: 12000 }, 'Lecture des informations Docker'),
    dockerRequest(integration, '/containers/json?all=1', { timeoutMs: 15000 }, 'Lecture des conteneurs Docker'),
  ]);
  const version = asRecord(parseJson<unknown>(versionRes));
  const info = asRecord(parseJson<unknown>(infoRes));
  const rawContainers = parseJson<unknown>(containersRes);
  const containers = (Array.isArray(rawContainers) ? rawContainers : [])
    .map(mapContainer)
    .filter((container): container is DockerContainer => container !== null)
    .sort((a, b) => {
      const weight = (state: string) => (state === 'running' ? 0 : state === 'restarting' ? 1 : state === 'paused' ? 2 : 3);
      return weight(a.state) - weight(b.state) || a.name.localeCompare(b.name, 'fr');
    });

  const data: DockerData = {
    kind: 'docker',
    version: safeString(info.ServerVersion) || safeString(version.Version) || undefined,
    hostName: safeString(info.Name) || undefined,
    os: safeString(info.OperatingSystem) || safeString(version.Os) || undefined,
    architecture: safeString(info.Architecture) || safeString(version.Arch) || undefined,
    cpus: safeNumber(info.NCPU),
    memoryTotal: safeNumber(info.MemTotal),
    containers,
    images: safeNumber(info.Images),
  };
  return { data: data as OverviewData, status: 'online' };
}

function demuxDockerLogs(buffer: Buffer): string {
  const chunks: Buffer[] = [];
  let offset = 0;
  let frames = 0;
  while (offset + 8 <= buffer.length) {
    const streamType = buffer[offset];
    if (streamType > 2 || buffer[offset + 1] !== 0 || buffer[offset + 2] !== 0 || buffer[offset + 3] !== 0) break;
    const size = buffer.readUInt32BE(offset + 4);
    if (size > buffer.length - offset - 8) break;
    chunks.push(buffer.subarray(offset + 8, offset + 8 + size));
    offset += 8 + size;
    frames += 1;
  }
  if (frames === 0) return buffer.toString('utf8');
  if (offset < buffer.length) chunks.push(buffer.subarray(offset));
  return Buffer.concat(chunks).toString('utf8');
}

function cleanLogs(text: string): string {
  return text
    // Strip ANSI color/control sequences for readable plain-text logs.
    .replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\u0000/g, '')
    .replace(/\n+$/, '');
}

const CONTAINER_ACTIONS: Record<string, { verb: string; label: string; done: string }> = {
  'container.start': { verb: 'start', label: 'Démarrage du conteneur', done: 'Conteneur démarré' },
  'container.stop': { verb: 'stop', label: 'Arrêt du conteneur', done: 'Conteneur arrêté' },
  'container.restart': { verb: 'restart', label: 'Redémarrage du conteneur', done: 'Conteneur redémarré' },
};

async function action(integration: IntegrationRecord, actionName: string, params: Record<string, unknown>): Promise<AdapterAction> {
  const containerId = safeString(params.containerId);
  if (!containerId || !/^[A-Za-z0-9][A-Za-z0-9_.-]{5,127}$/.test(containerId)) {
    throw new Error('Identifiant de conteneur invalide.');
  }
  const containerName = safeString(params.containerName).slice(0, 80) || containerId.slice(0, 12);

  if (actionName === 'container.logs') {
    const response = await request(joinUrl(dockerBase(integration), `/containers/${encodeURIComponent(containerId)}/logs?stdout=1&stderr=1&tail=300&timestamps=0`), {
      ignoreTls: cfgBool(integration, 'ignoreTls'),
      timeoutMs: 15000,
      maxBytes: 3 * 1024 * 1024,
      headers: { Accept: 'application/vnd.docker.raw-stream' },
    });
    ensureOk(response, 'Lecture des journaux Docker');
    const logs = cleanLogs(demuxDockerLogs(response.buffer));
    return { message: `Journaux de « ${containerName} » récupérés.`, data: { logs }, log: false };
  }

  const definition = CONTAINER_ACTIONS[actionName];
  if (!definition) throw new Error('Action Docker inconnue.');
  const response = await request(joinUrl(dockerBase(integration), `/containers/${encodeURIComponent(containerId)}/${definition.verb}`), {
    method: 'POST',
    body: '',
    ignoreTls: cfgBool(integration, 'ignoreTls'),
    timeoutMs: 30000,
  });
  // Docker returns 304 when the container is already in the requested state.
  if (response.status === 304) {
    return { message: `« ${containerName} » est déjà dans l’état demandé.` };
  }
  ensureOk(response, definition.label);
  return { message: `${definition.done} : « ${containerName} ».` };
}

export const dockerAdapter: Adapter = {
  kind: 'docker',
  test,
  overview,
  action,
};
