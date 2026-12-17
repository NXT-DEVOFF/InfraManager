import http from 'node:http';
import https from 'node:https';
import zlib from 'node:zlib';

export interface HttpResponse {
  status: number;
  statusText: string;
  headers: http.IncomingHttpHeaders;
  buffer: Buffer;
  text: string;
  url: string;
}

export interface RequestOptions {
  method?: string;
  headers?: Record<string, string>;
  json?: unknown;
  form?: Record<string, string>;
  body?: string | Buffer;
  ignoreTls?: boolean;
  timeoutMs?: number;
  maxBytes?: number;
  followRedirects?: boolean;
  /** Ne lit que les en-têtes puis ferme la connexion, sans télécharger le corps. */
  headersOnly?: boolean;
}

const MAX_REDIRECTS = 5;

function describeNetworkError(error: NodeJS.ErrnoException, timedOut: boolean, timeoutMs: number): string {
  if (timedOut) return `Délai d'attente dépassé (${Math.round(timeoutMs / 1000)} s). Le service ne répond pas.`;
  const code = error.code ?? '';
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return "Nom d'hôte introuvable. Vérifiez l'adresse saisie.";
  if (code === 'ECONNREFUSED') return 'Connexion refusée. Vérifiez l’adresse et le port du service.';
  if (code === 'ECONNRESET') return 'La connexion a été interrompue par le serveur.';
  if (code === 'EHOSTUNREACH' || code === 'ENETUNREACH') return 'Hôte inaccessible depuis ce PC. Vérifiez le réseau ou le VPN.';
  if (code === 'ETIMEDOUT') return "Le serveur n'a pas répondu à temps.";
  if (
    code.startsWith('CERT_') ||
    code.startsWith('ERR_TLS') ||
    code === 'DEPTH_ZERO_SELF_SIGNED_CERT' ||
    code === 'SELF_SIGNED_CERT_IN_CHAIN' ||
    code === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' ||
    code === 'ERR_SSL_WRONG_VERSION_NUMBER'
  ) {
    return 'Certificat TLS refusé. Activez « Accepter les certificats auto-signés » si l’équipement est de confiance.';
  }
  return error.message || 'Erreur réseau inconnue.';
}

function decompress(buffer: Buffer, encoding: string | undefined, maxBytes: number): Promise<Buffer> {
  // Un corps vide (HEAD, 204, 304) peut porter un en-tête Content-Encoding sans données à décompresser.
  if (!encoding || buffer.length === 0) return Promise.resolve(buffer);
  const value = encoding.toLowerCase();
  const options = { maxOutputLength: maxBytes };
  const run = (done: (error: Error | null, result: Buffer) => void) => {
    if (value === 'gzip' || value === 'x-gzip') zlib.gunzip(buffer, options, done);
    else if (value === 'deflate') zlib.inflate(buffer, options, done);
    else if (value === 'br') zlib.brotliDecompress(buffer, options, done);
    else done(null, buffer);
  };
  return new Promise((resolve, reject) => {
    run((error, result) => {
      if (error) reject(new Error('La réponse compressée du serveur est illisible.'));
      else resolve(result);
    });
  });
}

function makeResponse(status: number, statusText: string, headers: http.IncomingHttpHeaders, buffer: Buffer, url: string): HttpResponse {
  let textCache: string | undefined;
  return {
    status,
    statusText,
    headers,
    buffer,
    url,
    // Le texte n’est décodé que s’il est lu (les réponses binaires évitent une conversion inutile).
    get text(): string {
      if (textCache === undefined) textCache = buffer.toString('utf8');
      return textCache;
    },
  };
}

function singleRequest(url: URL, method: string, headers: Record<string, string>, body: Buffer | undefined, options: RequestOptions): Promise<HttpResponse> {
  const timeoutMs = options.timeoutMs ?? 15000;
  const maxBytes = options.maxBytes ?? 4 * 1024 * 1024;
  const transport = url.protocol === 'https:' ? https : http;

  return new Promise<HttpResponse>((resolve, reject) => {
    let settled = false;
    let timedOut = false;
    const timeoutError = () =>
      new Error(describeNetworkError(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' }), true, timeoutMs));
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadlineTimer);
      reject(error);
    };

    const requestOptions: https.RequestOptions = {
      protocol: url.protocol,
      hostname: url.hostname,
      port: url.port || undefined,
      path: `${url.pathname}${url.search}`,
      method,
      headers: body ? { ...headers, 'Content-Length': String(body.length) } : headers,
    };
    if (url.protocol === 'https:') {
      requestOptions.rejectUnauthorized = !options.ignoreTls;
    }

    // Délai total (et pas seulement d’inactivité) : même un serveur qui envoie quelques octets au compte-gouttes
    // ne peut pas bloquer indéfiniment une actualisation.
    let deadlineTimer: NodeJS.Timeout | undefined;
    const req = transport.request(requestOptions, (res) => {
      if (options.headersOnly) {
        settled = true;
        clearTimeout(deadlineTimer);
        resolve(makeResponse(res.statusCode ?? 0, res.statusMessage ?? '', res.headers, Buffer.alloc(0), url.toString()));
        res.resume();
        req.destroy();
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      res.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > maxBytes * 2) {
          req.destroy();
          fail(new Error('La réponse du serveur est trop volumineuse.'));
          return;
        }
        chunks.push(chunk);
      });
      res.on('error', (error: NodeJS.ErrnoException) => fail(new Error(describeNetworkError(error, timedOut, timeoutMs))));
      res.on('aborted', () => fail(new Error('La connexion a été interrompue par le serveur.')));
      res.on('end', () => {
        if (settled) return;
        const raw = Buffer.concat(chunks);
        // Décompression asynchrone : les grosses réponses ne bloquent pas le processus principal.
        decompress(raw, res.headers['content-encoding'], maxBytes)
          .then((decoded) => {
            if (settled) return;
            if (decoded.length > maxBytes) {
              fail(new Error('La réponse du serveur est trop volumineuse.'));
              return;
            }
            settled = true;
            clearTimeout(deadlineTimer);
            resolve(makeResponse(res.statusCode ?? 0, res.statusMessage ?? '', res.headers, decoded, url.toString()));
          })
          .catch((error: unknown) => {
            fail(error instanceof Error ? error : new Error('Lecture de la réponse impossible.'));
          });
      });
    });

    req.setTimeout(timeoutMs, () => {
      timedOut = true;
      fail(timeoutError());
      req.destroy();
    });
    deadlineTimer = setTimeout(() => {
      timedOut = true;
      fail(timeoutError());
      req.destroy();
    }, timeoutMs);
    req.on('error', (error: NodeJS.ErrnoException) => {
      fail(new Error(describeNetworkError(error, timedOut, timeoutMs)));
    });
    if (body) req.write(body);
    req.end();
  });
}

export async function request(rawUrl: string, options: RequestOptions = {}): Promise<HttpResponse> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error('Adresse URL invalide.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Seules les adresses http:// et https:// sont prises en charge.');
  }

  let method = (options.method ?? 'GET').toUpperCase();
  const headers: Record<string, string> = {
    'User-Agent': 'InfraManager/1.0',
    Accept: 'application/json, text/plain, */*',
    ...(options.headers ?? {}),
  };
  if (method !== 'HEAD' && !Object.keys(headers).some((key) => key.toLowerCase() === 'accept-encoding')) {
    headers['Accept-Encoding'] = 'gzip, deflate, br';
  }

  let body: Buffer | undefined;
  if (options.json !== undefined) {
    body = Buffer.from(JSON.stringify(options.json), 'utf8');
    if (!Object.keys(headers).some((key) => key.toLowerCase() === 'content-type')) {
      headers['Content-Type'] = 'application/json';
    }
  } else if (options.form) {
    body = Buffer.from(new URLSearchParams(options.form).toString(), 'utf8');
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
  } else if (options.body !== undefined) {
    body = Buffer.isBuffer(options.body) ? options.body : Buffer.from(options.body, 'utf8');
  }

  let currentUrl = url;
  for (let redirect = 0; redirect <= MAX_REDIRECTS; redirect += 1) {
    const response = await singleRequest(currentUrl, method, headers, body, options);
    const location = response.headers.location;
    if (options.followRedirects && location && [301, 302, 303, 307, 308].includes(response.status)) {
      if (redirect === MAX_REDIRECTS) throw new Error('Trop de redirections HTTP.');
      currentUrl = new URL(location, currentUrl);
      if (currentUrl.protocol !== 'http:' && currentUrl.protocol !== 'https:') {
        throw new Error('Redirection vers un protocole non pris en charge.');
      }
      if (response.status === 303 || ((response.status === 301 || response.status === 302) && method === 'POST')) {
        method = 'GET';
        body = undefined;
        delete headers['Content-Type'];
        delete headers['Content-Length'];
      }
      continue;
    }
    return response;
  }
  throw new Error('Trop de redirections HTTP.');
}

export function parseJson<T = unknown>(response: HttpResponse): T {
  if (!response.text.trim()) return undefined as T;
  try {
    return JSON.parse(response.text) as T;
  } catch {
    const snippet = response.text.replace(/\s+/g, ' ').slice(0, 120);
    throw new Error(`Réponse inattendue (HTTP ${response.status}) : le serveur n’a pas renvoyé de JSON valide. ${snippet}`);
  }
}

function collectMessages(value: unknown, depth = 0): string[] {
  if (depth > 3 || value === null || value === undefined) return [];
  if (typeof value === 'string') return value.trim() ? [value.trim()] : [];
  if (Array.isArray(value)) return value.flatMap((item) => collectMessages(item, depth + 1));
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const messages: string[] = [];
    for (const key of ['detail', 'message', 'msg', 'error', 'error_message', 'error_description', 'reason', 'code']) {
      const entry = record[key];
      if (typeof entry === 'string' && entry.trim()) messages.push(entry.trim());
    }
    if (messages.length > 0) return [messages[0]];
    for (const entry of Object.values(record)) {
      messages.push(...collectMessages(entry, depth + 1));
    }
    return messages;
  }
  return [];
}

export function extractApiMessage(body: unknown): string | undefined {
  if (!body || typeof body !== 'object') return undefined;
  const record = body as Record<string, unknown>;
  if (typeof record.message === 'string' && record.message.trim() && record.message !== 'The given data was invalid.') {
    if (record.success === false || !record.errors) return record.message.trim();
  }
  for (const key of ['error', 'error_message', 'detail', 'error_description']) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  if (record.errors) {
    const messages = collectMessages(record.errors);
    if (messages.length > 0) return messages[0];
  }
  if (typeof record.message === 'string' && record.message.trim()) return record.message.trim();
  return undefined;
}

export function truncate(value: string, max = 180): string {
  const clean = value.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

export function httpFailure(response: HttpResponse, label: string): Error {
  let message: string | undefined;
  try {
    const parsed = parseJson<unknown>(response);
    message = extractApiMessage(parsed);
  } catch {
    // Non-JSON error page: keep the status code only.
  }
  let hint = '';
  if (response.status === 401) hint = ' Vérifiez la clé API ou les identifiants.';
  else if (response.status === 403) hint = ' Accès refusé : vérifiez les permissions de la clé.';
  else if (response.status === 404) hint = ' Ressource introuvable : vérifiez l’adresse du service.';
  else if (response.status === 429) hint = ' Trop de requêtes : patientez avant de réessayer.';
  else if (response.status >= 500) hint = ' Le service distant rencontre une erreur.';
  const detail = message ? ` (${truncate(message)})` : '';
  return new Error(`${label} : erreur HTTP ${response.status}${detail}.${hint}`.replace(/\.\./g, '.'));
}

export function ensureOk(response: HttpResponse, label: string): void {
  if (response.status < 200 || response.status >= 300) throw httpFailure(response, label);
}

export function joinUrl(base: string, path: string): string {
  const normalizedBase = base.replace(/\/+$/, '');
  return `${normalizedBase}${path.startsWith('/') ? path : `/${path}`}`;
}

export function normalizeBaseUrl(raw: string, defaultPort?: number): string {
  let value = String(raw ?? '').trim();
  if (!value) throw new Error("L’adresse du service est requise.");
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) value = `https://${value}`;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Adresse du service invalide.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Seules les adresses http:// et https:// sont prises en charge.');
  }
  url.hash = '';
  url.search = '';
  if (defaultPort && !url.port) url.port = String(defaultPort);
  url.pathname = url.pathname.replace(/\/+$/, '');
  return url.toString().replace(/\/+$/, '');
}

export function cfgStr(record: { config: Record<string, unknown> }, key: string, fallback = ''): string {
  const value = record.config[key];
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number') return String(value);
  return fallback;
}

export function cfgBool(record: { config: Record<string, unknown> }, key: string): boolean {
  const value = record.config[key];
  return value === true || value === 'true' || value === 1 || value === '1';
}

export function cfgNumber(record: { config: Record<string, unknown> }, key: string): number | undefined {
  const value = record.config[key];
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

export function requireSecret(record: { secrets: Record<string, string> }, key: string, label: string): string {
  const value = record.secrets[key];
  if (!value) throw new Error(`${label} est manquant. Modifiez l’intégration pour le renseigner.`);
  return value;
}

export function optionalSecret(record: { secrets: Record<string, string> }, key: string): string {
  return record.secrets[key] ?? '';
}

export async function mapLimit<T, R>(items: T[], limit: number, worker: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const run = async () => {
    while (true) {
      const index = next;
      next += 1;
      if (index >= items.length) return;
      results[index] = await worker(items[index], index);
    }
  };
  const workers = Array.from({ length: Math.min(Math.max(limit, 1), items.length) }, () => run());
  await Promise.all(workers);
  return results;
}

export function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export function safeString(value: unknown): string {
  return typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '';
}

export function safeNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}
