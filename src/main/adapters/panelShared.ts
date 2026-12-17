import type { IntegrationRecord, ServerState } from '../../shared/types';
import { cfgBool, cfgStr, normalizeBaseUrl, safeString } from '../http';

export function panelBaseUrl(integration: IntegrationRecord): string {
  return normalizeBaseUrl(cfgStr(integration, 'url'));
}

export function panelTls(integration: IntegrationRecord): boolean {
  return cfgBool(integration, 'ignoreTls');
}

export function normalizeServerState(value: unknown, suspended = false): ServerState {
  if (suspended) return 'suspended';
  let raw: unknown = value;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const record = raw as Record<string, unknown>;
    raw = record.state ?? record.status ?? record.current_state ?? record.value ?? record.type;
  }
  const text = safeString(raw).trim().toLowerCase();
  if (!text) return 'unknown';
  if (['running', 'online', 'active', 'started'].includes(text)) return 'running';
  if (['offline', 'stopped', 'exited', 'inactive', 'dead', 'install_failed', 'crashed'].includes(text)) return 'offline';
  if (text.startsWith('start')) return 'starting';
  if (text.startsWith('stop')) return 'stopping';
  if (text.includes('install') || text.includes('restor') || text.includes('transfer')) return 'installing';
  if (text.includes('suspend')) return 'suspended';
  return 'unknown';
}

export function mbToBytes(value: number | undefined): number | undefined {
  return value === undefined || value <= 0 ? undefined : value * 1024 * 1024;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function dataArray(payload: unknown): unknown[] {
  const record = isRecord(payload) ? payload : {};
  return Array.isArray(record.data) ? record.data : [];
}

export function paginationTotal(payload: unknown): number | undefined {
  if (!isRecord(payload)) return undefined;
  const meta = isRecord(payload.meta) ? payload.meta : {};
  const pagination = isRecord(meta.pagination) ? meta.pagination : {};
  const total = pagination.total ?? meta.total ?? (isRecord(payload.data) ? payload.data.total : undefined);
  return typeof total === 'number' && Number.isFinite(total) ? total : undefined;
}

export function paginationPages(payload: unknown): number {
  if (!isRecord(payload)) return 1;
  const meta = isRecord(payload.meta) ? payload.meta : {};
  const pagination = isRecord(meta.pagination) ? meta.pagination : {};
  const pages = pagination.total_pages ?? pagination.last_page ?? meta.total_pages;
  if (typeof pages === 'number' && Number.isFinite(pages)) return Math.max(1, Math.min(pages, 5));
  return 1;
}

export function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Charge une liste paginée : la première page donne le nombre total de pages,
 * les pages suivantes sont chargées en parallèle (5 pages au maximum).
 */
export async function fetchPaged<T>(fetchPage: (page: number) => Promise<T>, pageCountOf: (first: T) => number): Promise<T[]> {
  const first = await fetchPage(1);
  const requested = pageCountOf(first);
  const totalPages = Number.isFinite(requested) ? Math.max(1, Math.min(Math.round(requested), 5)) : 1;
  if (totalPages === 1) return [first];
  const rest = await Promise.all(Array.from({ length: totalPages - 1 }, (_, index) => fetchPage(index + 2)));
  return [first, ...rest];
}
