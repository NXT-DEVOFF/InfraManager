import type { IntegrationRecord } from '../shared/types';
import { asRecord, request, requireSecret, safeNumber, safeString } from './http';

const DISCORD_API = (process.env.INFRAMANAGER_DISCORD_API_BASE ?? '').trim().replace(/\/+$/, '') || 'https://discord.com/api/v10';

export interface DiscordApiOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  json?: unknown;
  /** Raison affichée dans le journal d’audit Discord. */
  auditReason?: string;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Erreur renvoyée par l’API Discord, avec le code HTTP et le code d’erreur Discord. */
export class DiscordApiError extends Error {
  readonly status: number;
  readonly code?: number;

  constructor(message: string, status: number, code?: number) {
    super(message);
    this.name = 'DiscordApiError';
    this.status = status;
    this.code = code;
  }
}

function discordErrorMessage(status: number, message: string, code?: number): string {
  const hints: Record<number, string> = {
    400: 'Vérifiez les valeurs saisies.',
    401: 'Le jeton du bot est invalide ou a été réinitialisé.',
    403: 'Le bot n’a pas la permission nécessaire sur ce serveur ou ce salon.',
    404: 'L’élément demandé est introuvable (supprimé ou identifiant incorrect).',
    429: 'Trop de requêtes : patientez quelques secondes.',
  };
  const codeHints: Record<number, string> = {
    40032: 'Le membre n’est pas connecté à un salon vocal.',
  };
  const hint = (code !== undefined ? codeHints[code] : undefined) ?? hints[status] ?? (status >= 500 ? 'Discord rencontre une erreur interne. Réessayez plus tard.' : '');
  const codeText = code !== undefined ? `, code ${code}` : '';
  return `Discord : ${message} (HTTP ${status}${codeText}).${hint ? ` ${hint}` : ''}`;
}

/**
 * Appelle l’API REST Discord avec le jeton du bot.
 * En cas de limite de débit (429), réessaie une fois après le délai indiqué par Discord.
 */
export async function discordApiRequest(
  integration: IntegrationRecord,
  path: string,
  options: DiscordApiOptions = {},
): Promise<unknown> {
  const token = requireSecret(integration, 'token', 'Le jeton du bot Discord');
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = {
    Authorization: `Bot ${token}`,
    Accept: 'application/json',
  };
  if (options.auditReason) {
    headers['X-Audit-Log-Reason'] = encodeURIComponent(options.auditReason.trim().slice(0, 400));
  }

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const response = await request(`${DISCORD_API}${path}`, {
      method,
      json: options.json,
      headers,
      timeoutMs: 15000,
    });

    let payload: unknown;
    try {
      payload = response.text.trim() ? JSON.parse(response.text) : undefined;
    } catch {
      payload = undefined;
    }

    if (response.status === 429 && attempt === 0) {
      const retryAfter = safeNumber(asRecord(payload).retry_after) ?? 1;
      await delay(Math.min(Math.max(retryAfter * 1000, 250), 4000));
      continue;
    }

    if (response.status < 200 || response.status >= 300) {
      const record = asRecord(payload);
      const message = safeString(record.message) || response.statusText || 'Erreur inconnue';
      const code = safeNumber(record.code);
      throw new DiscordApiError(discordErrorMessage(response.status, message, code), response.status, code);
    }
    return payload;
  }
  throw new Error('Discord n’a pas répondu après plusieurs tentatives (limite de requêtes).');
}
