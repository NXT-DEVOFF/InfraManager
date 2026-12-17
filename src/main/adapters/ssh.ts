import { Client, type ConnectConfig } from 'ssh2';
import type { IntegrationRecord, OverviewData, SshData, SshDisk } from '../../shared/types';
import { cfgNumber, cfgStr, requireSecret, safeNumber } from '../http';
import type { Adapter, AdapterOverview, AdapterTest } from './types';

const INFO_COMMAND = [
  "export LC_ALL=C",
  "echo '###HOST###'; hostname 2>/dev/null || uname -n 2>/dev/null || true",
  "echo '###OS###'; if [ -r /etc/os-release ]; then . /etc/os-release 2>/dev/null; printf '%s' \"${PRETTY_NAME:-$NAME}\"; else uname -s; fi; echo",
  "echo '###KERNEL###'; uname -r 2>/dev/null || true",
  "echo '###UPTIME###'; awk '{print int($1)}' /proc/uptime 2>/dev/null || true",
  "echo '###LOAD###'; awk '{print $1\" \"$2\" \"$3}' /proc/loadavg 2>/dev/null || true",
  "echo '###CPU###'; (nproc 2>/dev/null || getconf _NPROCESSORS_ONLN 2>/dev/null || grep -c '^processor' /proc/cpuinfo 2>/dev/null) || true",
  "echo '###MEM###'; awk '/^MemTotal:/{t=$2} /^MemAvailable:/{a=$2} /^MemFree:/{f=$2} END{if (t>0) {if (a==\"\") a=f; print t*1024, (t-(a+0))*1024, (a+0)*1024}}' /proc/meminfo 2>/dev/null || true",
  "echo '###DISKS###'; df -Pk 2>/dev/null | awk 'NR>1 && $2>0 && $1 !~ /^(tmpfs|devtmpfs|udev|overlay|shm|none|efivarfs|devpts|mqueue)$/ && $6 !~ /^(\\/run|\\/dev|\\/sys|\\/proc)/ {print $1\"|\"$6\"|\"$2\"|\"$3\"|\"$4\"|\"$5}' || true",
  "echo '###IPS###'; (hostname -I 2>/dev/null || true)",
  "echo '###END###'",
].join('\n');

export function sshHost(integration: IntegrationRecord): string {
  return cfgStr(integration, 'host');
}

export function sshPort(integration: IntegrationRecord): number {
  const port = cfgNumber(integration, 'port') ?? 22;
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Le port SSH est invalide (1 à 65535).');
  return port;
}

export function sshTargetLabel(integration: IntegrationRecord): string {
  const user = cfgStr(integration, 'username') || 'utilisateur';
  const host = sshHost(integration) || 'hôte';
  return `${user}@${host}:${sshPort(integration)}`;
}

export function resolveSshConfig(integration: IntegrationRecord): ConnectConfig {
  const host = sshHost(integration);
  const username = cfgStr(integration, 'username');
  if (!host) throw new Error('L’hôte SSH est manquant.');
  if (/\s/.test(host)) throw new Error('L’hôte SSH ne doit pas contenir d’espace.');
  if (!username) throw new Error('Le nom d’utilisateur SSH est manquant.');
  const mode = cfgStr(integration, 'authMode', 'key');
  const config: ConnectConfig = {
    host,
    port: sshPort(integration),
    username,
    readyTimeout: 15000,
    keepaliveInterval: 10000,
    keepaliveCountMax: 3,
    tryKeyboard: true,
  };
  if (mode === 'password') {
    config.password = requireSecret(integration, 'password', 'Le mot de passe SSH');
  } else {
    let privateKey = requireSecret(integration, 'privateKey', 'La clé privée SSH');
    privateKey = privateKey.replace(/\r\n/g, '\n');
    if (!privateKey.includes('\n') && privateKey.includes('\\n')) privateKey = privateKey.replace(/\\n/g, '\n');
    config.privateKey = privateKey;
    const passphrase = integration.secrets.passphrase ?? '';
    if (passphrase) config.passphrase = passphrase;
  }
  return config;
}

export function describeSshError(error: unknown, target: string): string {
  const raw = error instanceof Error ? error.message : String(error);
  const message = raw.toLowerCase();
  if (message.includes('all configured authentication methods failed')) {
    return `Authentification SSH refusée pour ${target}. Vérifiez l’utilisateur, le mot de passe ou la clé privée.`;
  }
  if (message.includes('cannot parse privatekey') || message.includes('unsupported key format')) {
    return 'Clé privée SSH illisible. Collez la clé complète, y compris les lignes BEGIN et END.';
  }
  if (message.includes('encrypted private key') || message.includes('bad passphrase') || message.includes('passphrase')) {
    return 'La phrase secrète de la clé SSH est manquante ou incorrecte.';
  }
  if (message.includes('timed out') || message.includes('timedout') || raw === 'Timed out while waiting for handshake') {
    return `Délai d’attente dépassé en se connectant à ${target}. Vérifiez le réseau, le port et le pare-feu.`;
  }
  if (message.includes('econnrefused')) return `Connexion refusée par ${target}. Vérifiez le port SSH et le service sshd.`;
  if (message.includes('enotfound') || message.includes('getaddrinfo')) return `Hôte introuvable : ${target.split('@').pop()?.split(':')[0] ?? target}. Vérifiez le nom de domaine ou l’adresse IP.`;
  if (message.includes('ehostunreach') || message.includes('enetunreach')) return `Hôte inaccessible : ${target}. Vérifiez le réseau ou le VPN.`;
  if (message.includes('econnreset')) return `Connexion interrompue par ${target}.`;
  return `Erreur SSH (${target}) : ${raw}`;
}

export function connectSsh(integration: IntegrationRecord): Promise<Client> {
  let config: ConnectConfig;
  try {
    config = resolveSshConfig(integration);
  } catch (error) {
    return Promise.reject(error);
  }
  const target = sshTargetLabel(integration);
  return new Promise<Client>((resolve, reject) => {
    const client = new Client();
    let ready = false;
    const onReady = () => {
      ready = true;
      cleanup();
      resolve(client);
    };
    const onError = (error: Error) => {
      if (ready) return;
      cleanup();
      client.end();
      reject(new Error(describeSshError(error, target)));
    };
    const cleanup = () => {
      client.removeListener('ready', onReady);
      client.removeListener('error', onError);
    };
    client.once('ready', onReady);
    client.once('error', onError);
    client.on('keyboard-interactive', (_name, _instructions, _lang, prompts, finish) => {
      const secret = typeof config.password === 'string' ? config.password : '';
      finish(prompts.map(() => secret));
    });
    try {
      client.connect(config);
    } catch (error) {
      cleanup();
      reject(new Error(describeSshError(error, target)));
    }
  });
}

interface ExecResult {
  stdout: string;
  stderr: string;
  code: number;
}

class SshExecFailure extends Error {
  readonly retryable: boolean;

  constructor(message: string, retryable: boolean) {
    super(message);
    this.name = 'SshExecFailure';
    this.retryable = retryable;
  }
}

interface PooledSshConnection {
  integrationId: string;
  client: Client;
  idleTimer?: NodeJS.Timeout;
}

interface PendingConnection {
  token: object;
  promise: Promise<PooledSshConnection>;
}

const SSH_IDLE_TIMEOUT_MS = 5 * 60 * 1000;
const sshPool = new Map<string, PooledSshConnection>();
const sshPending = new Map<string, PendingConnection>();

function disposeEntry(entry: PooledSshConnection): void {
  if (entry.idleTimer) {
    clearTimeout(entry.idleTimer);
    entry.idleTimer = undefined;
  }
  if (sshPool.get(entry.integrationId) === entry) sshPool.delete(entry.integrationId);
  try {
    entry.client.end();
  } catch {
    // Fermeture de connexion : les erreurs sont ignorées.
  }
}

function armIdleTimer(entry: PooledSshConnection): void {
  if (entry.idleTimer) clearTimeout(entry.idleTimer);
  entry.idleTimer = setTimeout(() => disposeEntry(entry), SSH_IDLE_TIMEOUT_MS);
  entry.idleTimer.unref();
}

/** Ferme la connexion SSH en cache d’une intégration (modification ou suppression). */
export function closeSshConnection(integrationId: string): void {
  const pending = sshPending.get(integrationId);
  if (pending) {
    // Connexion en cours d’établissement : elle est abandonnée dès qu’elle aboutit.
    sshPending.delete(integrationId);
    void pending.promise.catch(() => undefined);
  }
  const entry = sshPool.get(integrationId);
  if (entry) disposeEntry(entry);
}

/** Ferme toutes les connexions SSH en cache (fermeture de l’application). */
export function closeAllSshConnections(): void {
  for (const integrationId of new Set([...sshPool.keys(), ...sshPending.keys()])) closeSshConnection(integrationId);
}

function startConnection(integration: IntegrationRecord): Promise<PooledSshConnection> {
  const id = integration.id;
  const token = {};
  const promise = (async (): Promise<PooledSshConnection> => {
    const client = await connectSsh(integration);
    if (sshPending.get(id)?.token !== token) {
      // Intégration modifiée ou supprimée pendant la connexion : cette connexion est abandonnée.
      try {
        client.end();
      } catch {
        // Fermeture de connexion : les erreurs sont ignorées.
      }
      throw new Error('Connexion SSH annulée : l’intégration a été modifiée ou supprimée.');
    }
    const entry: PooledSshConnection = { integrationId: id, client };
    sshPool.set(id, entry);
    armIdleTimer(entry);
    const drop = () => {
      if (entry.idleTimer) {
        clearTimeout(entry.idleTimer);
        entry.idleTimer = undefined;
      }
      if (sshPool.get(id) === entry) sshPool.delete(id);
    };
    client.on('close', drop);
    client.on('end', drop);
    client.on('error', drop);
    return entry;
  })();
  const pending: PendingConnection = { token, promise };
  sshPending.set(id, pending);
  const clearPending = () => {
    if (sshPending.get(id) === pending) sshPending.delete(id);
  };
  promise.then(clearPending, clearPending);
  return promise;
}

/**
 * Réutilise la connexion SSH d’une intégration : les actualisations successives
 * évitent une nouvelle poignée de main SSH complète. Un seul établissement est
 * en cours à la fois par intégration.
 */
async function getPooledSshClient(integration: IntegrationRecord): Promise<Client> {
  const id = integration.id;
  const existing = sshPool.get(id);
  if (existing) {
    armIdleTimer(existing);
    return existing.client;
  }
  const existingPending = sshPending.get(id);
  const promise = existingPending ? existingPending.promise : startConnection(integration);
  const entry = await promise;
  armIdleTimer(entry);
  return entry.client;
}

function runCommand(client: Client, target: string, command: string, timeoutMs: number): Promise<ExecResult> {
  return new Promise<ExecResult>((resolve, reject) => {
    let settled = false;
    let onClientError: (error: Error) => void = () => undefined;
    const finish = (failure: SshExecFailure | null, result?: ExecResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      client.removeListener('error', onClientError);
      if (failure) reject(failure);
      else resolve(result as ExecResult);
    };
    const timer = setTimeout(() => finish(new SshExecFailure('La commande SSH a dépassé le délai d’attente.', false)), timeoutMs);
    onClientError = (error: Error) => finish(new SshExecFailure(describeSshError(error, target), true));
    client.on('error', onClientError);
    try {
      client.exec(command, (error, stream) => {
        if (error) {
          finish(new SshExecFailure(describeSshError(error, target), true));
          return;
        }
        const stdout: Buffer[] = [];
        const stderr: Buffer[] = [];
        let size = 0;
        stream.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > 512 * 1024) return;
          stdout.push(chunk);
        });
        stream.stderr.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > 512 * 1024) return;
          stderr.push(chunk);
        });
        stream.on('close', (code: number | null) => {
          finish(null, {
            stdout: Buffer.concat(stdout).toString('utf8'),
            stderr: Buffer.concat(stderr).toString('utf8'),
            code: code ?? 0,
          });
        });
        stream.on('error', (streamError: Error) => finish(new SshExecFailure(`Flux SSH interrompu : ${streamError.message}`, true)));
      });
    } catch (error) {
      // ssh2 lève une erreur synchrone si la connexion n’est plus ouverte.
      finish(new SshExecFailure(describeSshError(error, target), true));
    }
  });
}

/** Connexion ponctuelle, fermée à la fin : utilisée par le test de connexion. */
async function execSshOnce(integration: IntegrationRecord, command: string, timeoutMs: number): Promise<ExecResult> {
  const client = await connectSsh(integration);
  try {
    return await runCommand(client, sshTargetLabel(integration), command, timeoutMs);
  } finally {
    try {
      client.end();
    } catch {
      // Fermeture de connexion : les erreurs sont ignorées.
    }
  }
}

async function execOnPooledConnection(integration: IntegrationRecord, command: string, timeoutMs: number): Promise<ExecResult> {
  const client = await getPooledSshClient(integration);
  try {
    return await runCommand(client, sshTargetLabel(integration), command, timeoutMs);
  } catch (error) {
    // Connexion en cache devenue inutilisable : on la ferme, la prochaine requête se reconnecte.
    // Si une autre commande partage cette connexion, elle échoue aussi puis retente une fois.
    const entry = sshPool.get(integration.id);
    if (entry && entry.client === client) disposeEntry(entry);
    throw error;
  }
}

/**
 * Exécute une commande via la connexion SSH en cache de l’intégration.
 * Si une connexion réutilisée échoue (serveur redémarré, réseau coupé), une seule
 * nouvelle tentative est faite sur une connexion neuve.
 */
export async function execSsh(integration: IntegrationRecord, command: string, timeoutMs = 20000): Promise<ExecResult> {
  const reused = sshPool.has(integration.id);
  try {
    return await execOnPooledConnection(integration, command, timeoutMs);
  } catch (error) {
    if (reused && error instanceof SshExecFailure && error.retryable) {
      return execOnPooledConnection(integration, command, timeoutMs);
    }
    throw error;
  }
}

function parseSections(stdout: string): Record<string, string> {
  const sections: Record<string, string> = {};
  let current = '';
  for (const line of stdout.replace(/\r\n/g, '\n').split('\n')) {
    const marker = /^###([A-Z]+)###\s*$/.exec(line);
    if (marker) {
      current = marker[1];
      if (current !== 'END') sections[current] = '';
      continue;
    }
    if (current && current !== 'END') sections[current] += `${line}\n`;
  }
  for (const key of Object.keys(sections)) sections[key] = sections[key].trim();
  return sections;
}

function parseSshData(integration: IntegrationRecord, sections: Record<string, string>): SshData {
  const uptime = safeNumber(sections.UPTIME);
  const loadValues = (sections.LOAD ?? '').split(/\s+/).map((value) => safeNumber(value));
  const load = loadValues.length >= 3 && loadValues[0] !== undefined && loadValues[1] !== undefined && loadValues[2] !== undefined
    ? ([loadValues[0], loadValues[1], loadValues[2]] as [number, number, number])
    : undefined;
  const cpuCountRaw = safeNumber(sections.CPU);
  const cpuCount = cpuCountRaw !== undefined ? Math.round(cpuCountRaw) : undefined;

  let memory: SshData['memory'];
  const memParts = (sections.MEM ?? '').split(/\s+/).map((value) => safeNumber(value));
  if (memParts.length >= 3 && memParts[0] !== undefined && memParts[1] !== undefined && memParts[2] !== undefined && memParts[0] > 0) {
    memory = { totalBytes: memParts[0], usedBytes: memParts[1], availableBytes: memParts[2] };
  }

  const disks: SshDisk[] = [];
  for (const line of (sections.DISKS ?? '').split('\n')) {
    const parts = line.trim().split('|');
    if (parts.length < 6) continue;
    const [filesystem, mount, sizeK, usedK, availableK, percentText] = parts;
    const size = safeNumber(sizeK);
    const used = safeNumber(usedK);
    const available = safeNumber(availableK);
    if (size === undefined || used === undefined || available === undefined) continue;
    const usePercent = safeNumber(percentText.replace('%', '')) ?? (size > 0 ? Math.round((used / size) * 100) : 0);
    disks.push({
      mount: mount || '/',
      filesystem,
      sizeBytes: size * 1024,
      usedBytes: used * 1024,
      availableBytes: available * 1024,
      usePercent,
    });
  }
  disks.sort((a, b) => b.sizeBytes - a.sizeBytes);
  const ips = Array.from(new Set((sections.IPS ?? '').split(/\s+/).filter((ip) => ip && /^[0-9a-fA-F:.]+$/.test(ip)))).slice(0, 6);

  return {
    kind: 'ssh',
    hostname: sections.HOST || sshHost(integration),
    os: sections.OS || undefined,
    kernel: sections.KERNEL || undefined,
    uptimeSeconds: uptime,
    load,
    cpuCount,
    memory,
    disks: disks.slice(0, 8),
    ips,
  };
}

async function test(integration: IntegrationRecord): Promise<AdapterTest> {
  const started = Date.now();
  // Test de connexion : toujours une connexion neuve, jamais la connexion en cache.
  const result = await execSshOnce(integration, "printf 'IM_OK '; uname -sr 2>/dev/null || uname -s", 15000);
  const output = result.stdout.trim();
  if (!output.includes('IM_OK')) {
    throw new Error(result.stderr.trim() || 'Le shell distant n’a pas répondu correctement.');
  }
  const system = output.replace('IM_OK', '').trim();
  const target = sshTargetLabel(integration);
  return {
    ok: true,
    message: `Connexion SSH réussie sur ${target}.`,
    latencyMs: Date.now() - started,
    details: [system ? `Système : ${system}` : '', 'Authentification et shell vérifiés'].filter(Boolean),
  };
}

async function overview(integration: IntegrationRecord): Promise<AdapterOverview> {
  const result = await execSsh(integration, INFO_COMMAND, 20000);
  const sections = parseSections(result.stdout);
  if (!sections.HOST && !sections.END) {
    const detail = result.stderr.trim();
    throw new Error(detail ? `Impossible de lire les informations système : ${detail.slice(0, 180)}` : 'Le serveur SSH n’a renvoyé aucune information système.');
  }
  const data = parseSshData(integration, sections);
  const missingMetrics = data.uptimeSeconds === undefined && !data.memory && data.disks.length === 0;
  return {
    data: data as OverviewData,
    status: 'online',
    warning: missingMetrics ? 'Le système distant n’a pas fourni de métriques Linux (/proc et df sont peut-être indisponibles).' : undefined,
  };
}

export const sshAdapter: Adapter = {
  kind: 'ssh',
  test,
  overview,
};
