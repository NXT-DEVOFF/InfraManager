import type { IntegrationKind } from '../../shared/types';
import { calagopusAdapter } from './calagopus';
import { discordBotAdapter, discordWebhookAdapter } from './discord';
import { dockerAdapter } from './docker';
import { featherAdapter } from './feather';
import { httpMonitorAdapter } from './httpMonitor';
import { invalidateProxmoxAuth, proxmoxAdapter } from './proxmox';
import { pterodactylAdapter } from './pterodactyl';
import { closeSshConnection, sshAdapter } from './ssh';
import type { Adapter } from './types';

export const ADAPTERS: Record<IntegrationKind, Adapter> = {
  proxmox: proxmoxAdapter,
  pterodactyl: pterodactylAdapter,
  calagopus: calagopusAdapter,
  feather: featherAdapter,
  docker: dockerAdapter,
  ssh: sshAdapter,
  discord_bot: discordBotAdapter,
  discord_webhook: discordWebhookAdapter,
  http_monitor: httpMonitorAdapter,
};

export function invalidateIntegrationCache(integrationId: string): void {
  invalidateProxmoxAuth(integrationId);
  closeSshConnection(integrationId);
}

export function getAdapter(kind: IntegrationKind): Adapter {
  return ADAPTERS[kind];
}
