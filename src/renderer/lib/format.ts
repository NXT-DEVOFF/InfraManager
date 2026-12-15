import type { HealthStatus, ServerState } from '../../shared/types';

const numberFormatters = new Map<number, Intl.NumberFormat>();

function nf(digits: number): Intl.NumberFormat {
  let formatter = numberFormatters.get(digits);
  if (!formatter) {
    formatter = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: digits, minimumFractionDigits: 0 });
    numberFormatters.set(digits, formatter);
  }
  return formatter;
}

export function formatNumber(value: number | null | undefined, digits = 0): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return nf(digits).format(value);
}

export function formatPercent(value: number | null | undefined, digits = 0): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${nf(digits).format(Math.max(0, Math.min(100, value)))} %`;
}

export function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

export function ratioPercent(used: number | null | undefined, total: number | null | undefined): number | null {
  if (used === null || used === undefined || total === null || total === undefined || total <= 0) return null;
  return clampPercent((used / total) * 100);
}

export function formatBytes(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value) || value < 0) return '—';
  if (value < 1024) return `${Math.round(value)} o`;
  const units = ['Ko', 'Mo', 'Go', 'To', 'Po'];
  let size = value / 1024;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }
  return `${nf(digits).format(size)} ${units[unitIndex]}`;
}

export function formatLatency(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return '—';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${nf(2).format(ms / 1000)} s`;
}

export function formatUptime(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) return '—';
  const total = Math.floor(seconds);
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (days > 0) return hours > 0 ? `${days} j ${hours} h` : `${days} j`;
  if (hours > 0) return minutes > 0 ? `${hours} h ${minutes} min` : `${hours} h`;
  if (minutes > 0) return `${minutes} min`;
  return 'moins d’1 min';
}

export function formatAbsolute(dateInput: string | number | Date): string {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function formatDateTime(dateInput: string | number | Date): string {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' }) + ' · ' + date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}

export function formatTime(dateInput: string | number | Date): string {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}

export function formatRelative(dateInput: string | number | Date): string {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(date.getTime())) return '—';
  const diffSeconds = Math.round((Date.now() - date.getTime()) / 1000);
  if (diffSeconds < 10) return 'à l’instant';
  if (diffSeconds < 60) return `il y a ${diffSeconds} s`;
  const minutes = Math.floor(diffSeconds / 60);
  if (minutes < 60) return `il y a ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `il y a ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'hier';
  if (days < 7) return `il y a ${days} j`;
  return formatAbsolute(date);
}

export function pluralize(count: number, singular: string, plural?: string): string {
  return `${count} ${count > 1 ? (plural ?? `${singular}s`) : singular}`;
}

export function initials(name: string): string {
  const parts = name
    .replace(/[^\p{L}\p{N}\s_-]/gu, ' ')
    .split(/[\s_-]+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function displayHost(raw: string | undefined): string {
  if (!raw) return '';
  try {
    const url = new URL(raw);
    return `${url.hostname}${url.port ? `:${url.port}` : ''}${url.pathname !== '/' ? url.pathname.replace(/\/$/, '') : ''}`;
  } catch {
    return raw;
  }
}

export type Tone = 'success' | 'warning' | 'danger' | 'info' | 'accent' | 'neutral' | 'muted';

export interface StateMeta {
  label: string;
  tone: Tone;
  actionableRunning: boolean;
}

export function serverStateMeta(state: ServerState | string | undefined): StateMeta {
  switch (state) {
    case 'running':
      return { label: 'En ligne', tone: 'success', actionableRunning: true };
    case 'offline':
      return { label: 'Hors ligne', tone: 'neutral', actionableRunning: false };
    case 'starting':
      return { label: 'Démarrage…', tone: 'warning', actionableRunning: true };
    case 'stopping':
      return { label: 'Arrêt…', tone: 'warning', actionableRunning: true };
    case 'installing':
      return { label: 'Installation…', tone: 'info', actionableRunning: false };
    case 'suspended':
      return { label: 'Suspendu', tone: 'danger', actionableRunning: false };
    default:
      return { label: 'Inconnu', tone: 'muted', actionableRunning: false };
  }
}

export function healthMeta(status: HealthStatus | 'pending'): { label: string; tone: Tone } {
  switch (status) {
    case 'online':
      return { label: 'En ligne', tone: 'success' };
    case 'degraded':
      return { label: 'Dégradé', tone: 'warning' };
    case 'offline':
      return { label: 'Hors ligne', tone: 'danger' };
    default:
      return { label: 'Vérification…', tone: 'muted' };
  }
}
