import type { ActionResponse } from '../../shared/types';

/** Exécute une action du bot Discord et renvoie le message et les données fournis par le processus principal. */
export async function botAction<T = unknown>(
  integrationId: string,
  action: string,
  params: Record<string, unknown> = {},
): Promise<{ message: string; data?: T }> {
  const response = (await window.infra.action({ integrationId, action, params })) as ActionResponse;
  return { message: response.message, data: response.data as T | undefined };
}

export function discordError(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

export function channelTypeLabel(type: number): string {
  switch (type) {
    case 0:
      return 'Textuel';
    case 2:
      return 'Vocal';
    case 4:
      return 'Catégorie';
    case 5:
      return 'Annonces';
    case 13:
      return 'Conférence';
    case 15:
      return 'Forum';
    default:
      return 'Salon';
  }
}

/** Les types 0 (textuel) et 5 (annonces) acceptent les messages classiques. */
export function isTextChannel(type: number): boolean {
  return type === 0 || type === 5;
}

/** Les types 0, 2, 5 et 13 acceptent la création d’invitations. */
export function supportsInvites(type: number): boolean {
  return type === 0 || type === 2 || type === 5 || type === 13;
}

export function roleColorHex(color: number): string {
  return color > 0 ? `#${color.toString(16).padStart(6, '0')}` : '#8B8B94';
}
