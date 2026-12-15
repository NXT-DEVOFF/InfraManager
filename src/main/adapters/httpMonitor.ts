import type { HttpMonitorData, IntegrationRecord, OverviewData } from '../../shared/types';
import {
  cfgBool,
  cfgNumber,
  cfgStr,
  request,
  safeString,
  truncate,
} from '../http';
import type { Adapter, AdapterOverview, AdapterTest } from './types';

interface MonitorCheck {
  data: HttpMonitorData;
  healthy: boolean;
  problem?: string;
}

function monitorUrl(integration: IntegrationRecord): string {
  let raw = cfgStr(integration, 'url');
  if (!raw) throw new Error('L’URL à vérifier est manquante.');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) raw = `https://${raw}`;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('L’URL à vérifier est invalide.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Seules les adresses http:// et https:// sont prises en charge.');
  }
  return url.toString();
}

async function check(integration: IntegrationRecord): Promise<MonitorCheck> {
  const url = monitorUrl(integration);
  const method = cfgStr(integration, 'method', 'GET') === 'HEAD' ? 'HEAD' : 'GET';
  const expectedStatus = cfgNumber(integration, 'expectedStatus');
  const keyword = cfgStr(integration, 'keyword');
  const started = Date.now();
  const response = await request(url, {
    method,
    followRedirects: true,
    ignoreTls: cfgBool(integration, 'ignoreTls'),
    timeoutMs: 12000,
    maxBytes: 2 * 1024 * 1024,
    headers: {
      Accept: 'text/html, application/json, text/plain, */*',
      'Cache-Control': 'no-cache',
    },
  });
  const responseMs = Math.max(1, Date.now() - started);
  const statusOk = expectedStatus !== undefined
    ? response.status === expectedStatus
    : response.status >= 200 && response.status < 400;
  let keywordFound: boolean | null = null;
  if (keyword && method === 'GET') {
    keywordFound = response.text.toLowerCase().includes(keyword.toLowerCase());
  }
  const contentType = safeString(response.headers['content-type']).split(';')[0] || undefined;

  const data: HttpMonitorData = {
    kind: 'http_monitor',
    url,
    finalUrl: response.url !== url ? response.url : undefined,
    statusCode: response.status,
    statusText: response.statusText || undefined,
    responseMs,
    keywordFound,
    contentType,
  };

  let problem: string | undefined;
  if (!statusOk) {
    problem = expectedStatus !== undefined
      ? `Le service répond HTTP ${response.status} au lieu du code attendu ${expectedStatus}.`
      : `Le service répond HTTP ${response.status} (hors plage 2xx–3xx).`;
  } else if (keyword && method === 'GET' && keywordFound === false) {
    problem = `Le mot-clé « ${truncate(keyword, 40)} » est introuvable dans la réponse.`;
  }
  return { data, healthy: !problem, problem };
}

async function test(integration: IntegrationRecord): Promise<AdapterTest> {
  const started = Date.now();
  const result = await check(integration);
  if (!result.healthy) throw new Error(result.problem ?? 'Le contrôle HTTP a échoué.');
  const data = result.data;
  const details = [
    `Code HTTP : ${data.statusCode} ${data.statusText ?? ''}`.trim(),
    `Latence : ${data.responseMs} ms`,
    data.finalUrl ? `Redirigé vers : ${data.finalUrl}` : '',
    data.keywordFound === true ? 'Mot-clé trouvé dans la réponse' : '',
  ].filter(Boolean);
  return {
    ok: true,
    message: `Service disponible — HTTP ${data.statusCode} en ${data.responseMs} ms.`,
    latencyMs: Date.now() - started,
    details,
  };
}

async function overview(integration: IntegrationRecord): Promise<AdapterOverview> {
  const result = await check(integration);
  return {
    data: result.data as OverviewData,
    status: result.healthy ? 'online' : 'degraded',
    warning: result.problem,
  };
}

export const httpMonitorAdapter: Adapter = {
  kind: 'http_monitor',
  test,
  overview,
};
