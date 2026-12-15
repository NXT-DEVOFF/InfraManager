import type {
  DiscordBotData,
  DiscordGuild,
  DiscordWebhookData,
  IntegrationRecord,
  OverviewData,
} from '../../shared/types';
import {
  asRecord,
  ensureOk,
  parseJson,
  request,
  requireSecret,
  safeNumber,
  safeString,
} from '../http';
import type { Adapter, AdapterAction, AdapterOverview, AdapterTest } from './types';

const DISCORD_API = (process.env.INFRAMANAGER_DISCORD_API_BASE ?? '').trim().replace(/\/+$/, '') || 'https://discord.com/api/v10';

async function discordBotRequest(integration: IntegrationRecord, path: string): Promise<unknown> {
  const token = requireSecret(integration, 'token', 'Le jeton du bot Discord');
  const response = await request(`${DISCORD_API}${path}`, {
    headers: {
      Authorization: `Bot ${token}`,
      Accept: 'application/json',
    },
    timeoutMs: 15000,
  });
  ensureOk(response, 'API Discord');
  return parseJson<unknown>(response);
}

function botIdentity(raw: unknown): DiscordBotData['bot'] {
  const user = asRecord(raw);
  const id = safeString(user.id);
  const username = safeString(user.username);
  if (!id || !username) throw new Error('Discord n’a pas renvoyé d’identité de bot valide.');
  const avatar = safeString(user.avatar);
  const avatarUrl = avatar
    ? `https://cdn.discordapp.com/avatars/${id}/${avatar}.${avatar.startsWith('a_') ? 'gif' : 'png'}?size=128`
    : undefined;
  return {
    id,
    username,
    displayName: safeString(user.global_name) || username,
    avatarUrl,
    verified: user.verified === true,
  };
}

async function botTest(integration: IntegrationRecord): Promise<AdapterTest> {
  const started = Date.now();
  const raw = await discordBotRequest(integration, '/users/@me');
  const bot = botIdentity(raw);
  const record = asRecord(raw);
  const details = [
    `Identifiant : ${bot.id}`,
    record.bot === true ? 'Compte de bot' : 'Attention : ce jeton appartient à un compte utilisateur, pas à un bot.',
    bot.verified ? 'Compte vérifié par Discord' : '',
  ].filter(Boolean);
  return {
    ok: true,
    message: `Connexion Discord réussie : @${bot.username}.`,
    latencyMs: Date.now() - started,
    details,
  };
}

async function botOverview(integration: IntegrationRecord): Promise<AdapterOverview> {
  const [userRaw, guildsRaw] = await Promise.all([
    discordBotRequest(integration, '/users/@me'),
    discordBotRequest(integration, '/users/@me/guilds?with_counts=true&limit=200'),
  ]);
  const bot = botIdentity(userRaw);
  const guilds: DiscordGuild[] = (Array.isArray(guildsRaw) ? guildsRaw : [])
    .map((entry): DiscordGuild | null => {
      const guild = asRecord(entry);
      const id = safeString(guild.id);
      if (!id) return null;
      const icon = safeString(guild.icon);
      return {
        id,
        name: safeString(guild.name) || `Serveur ${id}`,
        iconUrl: icon ? `https://cdn.discordapp.com/icons/${id}/${icon}.png?size=64` : undefined,
        owner: guild.owner === true,
        members: safeNumber(guild.approximate_member_count) ?? safeNumber(guild.member_count),
      };
    })
    .filter((guild): guild is DiscordGuild => guild !== null)
    .sort((a, b) => (b.members ?? 0) - (a.members ?? 0) || a.name.localeCompare(b.name, 'fr'));

  const data: DiscordBotData = {
    kind: 'discord_bot',
    bot,
    guilds,
    inviteUrl: `https://discord.com/oauth2/authorize?client_id=${encodeURIComponent(bot.id)}&permissions=8&integration_type=0&scope=bot+applications.commands`,
  };
  return { data: data as OverviewData, status: 'online' };
}

function webhookUrl(integration: IntegrationRecord): URL {
  const raw = requireSecret(integration, 'webhookUrl', 'L’URL du webhook Discord');
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('L’URL du webhook Discord est invalide.');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('L’URL du webhook doit utiliser https:// ou http://.');
  }
  return url;
}

async function fetchWebhookInfo(integration: IntegrationRecord): Promise<{ url: URL; info: Record<string, unknown> }> {
  const url = webhookUrl(integration);
  const response = await request(url.toString(), {
    headers: { Accept: 'application/json' },
    timeoutMs: 12000,
    followRedirects: true,
  });
  ensureOk(response, 'Webhook Discord');
  const info = asRecord(parseJson<unknown>(response));
  if (!safeString(info.id) && !safeString(info.name) && !safeString(info.channel_id)) {
    throw new Error('L’URL ne correspond pas à un webhook Discord valide.');
  }
  return { url, info };
}

async function webhookTest(integration: IntegrationRecord): Promise<AdapterTest> {
  const started = Date.now();
  const { info } = await fetchWebhookInfo(integration);
  const name = safeString(info.name) || 'sans nom';
  const details = [
    `Nom : ${name}`,
    safeString(info.channel_id) ? `Salon (ID) : ${safeString(info.channel_id)}` : '',
    safeString(info.guild_id) ? `Serveur (ID) : ${safeString(info.guild_id)}` : '',
  ].filter(Boolean);
  return {
    ok: true,
    message: `Webhook valide : « ${name} ». Aucun message n’a été envoyé.`,
    latencyMs: Date.now() - started,
    details,
  };
}

async function webhookOverview(integration: IntegrationRecord): Promise<AdapterOverview> {
  const { info } = await fetchWebhookInfo(integration);
  const id = safeString(info.id);
  const avatar = safeString(info.avatar);
  const data: DiscordWebhookData = {
    kind: 'discord_webhook',
    id,
    name: safeString(info.name) || 'Webhook Discord',
    channelId: safeString(info.channel_id) || undefined,
    guildId: safeString(info.guild_id) || undefined,
    avatarUrl: id && avatar ? `https://cdn.discordapp.com/avatars/${id}/${avatar}.png?size=64` : undefined,
  };
  return { data: data as OverviewData, status: 'online' };
}

async function webhookAction(integration: IntegrationRecord, actionName: string, params: Record<string, unknown>): Promise<AdapterAction> {
  if (actionName !== 'webhook.send') throw new Error('Action de webhook inconnue.');
  const content = safeString(params.content).trim();
  if (!content) throw new Error('Le message à envoyer est vide.');
  if (content.length > 1900) throw new Error('Le message dépasse 1 900 caractères.');
  const url = webhookUrl(integration);
  url.searchParams.set('wait', 'true');
  const response = await request(url.toString(), {
    method: 'POST',
    json: { content, allowed_mentions: { parse: [] } },
    timeoutMs: 15000,
    headers: { Accept: 'application/json' },
  });
  ensureOk(response, 'Envoi du message Discord');
  return { message: 'Message envoyé dans le salon Discord.' };
}

export const discordBotAdapter: Adapter = {
  kind: 'discord_bot',
  test: botTest,
  overview: botOverview,
};

export const discordWebhookAdapter: Adapter = {
  kind: 'discord_webhook',
  test: webhookTest,
  overview: webhookOverview,
  action: webhookAction,
};
