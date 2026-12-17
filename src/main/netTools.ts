import dns from 'node:dns/promises';
import net from 'node:net';
import type { DnsLookupResult, DnsRecord, HttpCheckResult, PortCheckResult } from '../shared/types';
import { request, safeString } from './http';

function cleanHost(raw: unknown): string {
  let host = String(raw ?? '')
    .trim()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//i, '')
    .replace(/\/.*$/, '');
  if (host.startsWith('[')) {
    const end = host.indexOf(']');
    host = end > 0 ? host.slice(1, end) : host.slice(1);
  } else if ((host.match(/:/g) ?? []).length === 1) {
    host = host.replace(/:\d+$/, '');
  }
  if (!host) throw new Error('Le nom d’hôte est requis.');
  if (host.length > 253) throw new Error('Le nom d’hôte est trop long.');
  if (/\s/.test(host)) throw new Error('Le nom d’hôte ne doit pas contenir d’espace.');
  if (!/^[A-Za-z0-9._:[\]-]+$/.test(host)) throw new Error('Le nom d’hôte contient des caractères non autorisés.');
  return host;
}

export async function lookupDns(rawHost: string): Promise<DnsLookupResult> {
  const host = cleanHost(rawHost);
  const started = Date.now();
  const [v4, v6, cname, mx, ns] = await Promise.all([
    dns.resolve4(host).catch(() => [] as string[]),
    dns.resolve6(host).catch(() => [] as string[]),
    dns.resolveCname(host).catch(() => [] as string[]),
    dns.resolveMx(host).catch(() => [] as { exchange: string; priority: number }[]),
    dns.resolveNs(host).catch(() => [] as string[]),
  ]);

  const addresses: DnsRecord[] = [
    ...v4.map((address) => ({ value: address, hint: 'IPv4' })),
    ...v6.map((address) => ({ value: address, hint: 'IPv6' })),
  ];

  if (addresses.length === 0 && cname.length === 0 && mx.length === 0 && ns.length === 0) {
    const fallback = await dns.lookup(host, { all: true }).catch(() => []);
    if (fallback.length === 0) throw new Error(`Aucune réponse DNS pour « ${host} ». Vérifiez le nom ou le serveur DNS.`);
    return {
      host,
      addresses: fallback.map((entry) => ({ value: entry.address, hint: entry.family === 6 ? 'IPv6' : 'IPv4' })),
      mail: [],
      nameServers: [],
      durationMs: Date.now() - started,
    };
  }

  return {
    host,
    addresses,
    cname: cname[0],
    mail: mx
      .sort((a, b) => a.priority - b.priority)
      .map((entry) => ({ value: entry.exchange, hint: `Priorité ${entry.priority}` })),
    nameServers: ns,
    durationMs: Date.now() - started,
  };
}

function describeSocketError(error: NodeJS.ErrnoException): string {
  switch (error.code) {
    case 'ECONNREFUSED':
      return 'Connexion refusée : aucun service n’écoute sur ce port.';
    case 'ENOTFOUND':
      return 'Nom d’hôte introuvable.';
    case 'EHOSTUNREACH':
    case 'ENETUNREACH':
      return 'Hôte inaccessible depuis ce PC.';
    case 'ECONNRESET':
      return 'La connexion a été interrompue par l’hôte.';
    default:
      return error.message || 'Connexion impossible.';
  }
}

export function checkPort(rawHost: string, rawPort: number): Promise<PortCheckResult> {
  const host = cleanHost(rawHost);
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Port invalide : saisissez un nombre entre 1 et 65535.');
  const started = Date.now();

  return new Promise<PortCheckResult>((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    const finish = (open: boolean, message: string) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve({ host, port, open, latencyMs: Date.now() - started, message });
    };
    socket.setTimeout(6000);
    socket.once('connect', () => finish(true, 'Port ouvert : le service accepte les connexions.'));
    socket.once('timeout', () => finish(false, 'Aucune réponse en 6 secondes. Le port est filtré ou le service ne répond pas.'));
    socket.once('error', (error: NodeJS.ErrnoException) => finish(false, describeSocketError(error)));
    socket.connect(port, host);
  });
}

export async function checkHttp(rawUrl: string): Promise<HttpCheckResult> {
  let url = String(rawUrl ?? '').trim();
  if (!url) throw new Error('L’adresse est requise.');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) url = `https://${url}`;
  if (/\s/.test(url)) throw new Error('L’adresse ne doit pas contenir d’espace.');
  const started = Date.now();
  const response = await request(url, {
    method: 'GET',
    followRedirects: true,
    headersOnly: true,
    timeoutMs: 15000,
    headers: { Accept: 'text/html,application/json;q=0.9,*/*;q=0.8' },
  });
  const finalUrl = response.url;
  return {
    url,
    finalUrl,
    status: response.status,
    statusText: response.statusText,
    latencyMs: Date.now() - started,
    server: safeString(response.headers.server) || undefined,
    contentType: safeString(response.headers['content-type']) || undefined,
    redirect: finalUrl !== url ? finalUrl : undefined,
  };
}
