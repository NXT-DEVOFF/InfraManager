import type {
  DiscordBan,
  DiscordChannel,
  DiscordCommand,
  DiscordGuildDetail,
  DiscordInvite,
  DiscordMember,
  DiscordMessage,
  DiscordPermissionOverwrite,
  DiscordRole,
  DiscordVoiceState,
  IntegrationRecord,
} from '../shared/types';
import { asRecord, safeNumber, safeString } from './http';
import { DiscordApiError, discordApiRequest } from './discordApi';
import { discordBotDiagnostic } from './discordDiagnostics';
import type { AdapterAction } from './adapters/types';

const SNOWFLAKE_RE = /^\d{5,25}$/;
const INVITE_RE = /^[A-Za-z0-9-]{2,32}$/;
const COMMAND_RE = /^[a-z0-9_-]{1,32}$/;
const CHANNEL_TYPES = [0, 2, 4];
const MAX_TIMEOUT_MINUTES = 40320;

function snowflake(value: unknown, label: string): string {
  const text = String(value ?? '').trim();
  if (!SNOWFLAKE_RE.test(text)) throw new Error(`${label} invalide.`);
  return text;
}

function cleanText(value: unknown, label: string, min: number, max: number, multiline = false): string {
  const text = String(value ?? '').trim();
  if (text.length < min) throw new Error(`${label} est requis.`);
  if (text.length > max) throw new Error(`${label} ne doit pas dépasser ${max} caractères.`);
  const forbidden = multiline ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/ : /[\u0000-\u001f\u007f]/;
  if (forbidden.test(text)) throw new Error(`${label} contient des caractères interdits.`);
  return text;
}

function intIn(value: unknown, label: string, min: number, max: number): number {
  const raw = String(value ?? '').trim();
  const parsed = typeof value === 'number' ? value : Number(raw);
  if (raw === '' || !Number.isFinite(parsed) || !Number.isInteger(parsed)) throw new Error(`${label} doit être un nombre entier.`);
  if (parsed < min || parsed > max) throw new Error(`${label} doit être compris entre ${min} et ${max}.`);
  return parsed;
}

function boolFlag(value: unknown): boolean {
  return value === true || value === 'true';
}

function permissionBits(value: unknown, label: string): bigint {
  const raw = String(value ?? '').trim();
  if (!/^\d{1,20}$/.test(raw)) throw new Error(`${label} invalides.`);
  const bits = BigInt(raw);
  if (bits < 0n || bits >= 1n << 64n) throw new Error(`${label} invalides.`);
  return bits;
}

function optionalReason(value: unknown): string | undefined {
  const clean = String(value ?? '').trim();
  if (!clean) return undefined;
  if (clean.length > 400) throw new Error('La raison ne doit pas dépasser 400 caractères.');
  return clean;
}

function userAvatarUrl(user: Record<string, unknown>): string | undefined {
  const id = safeString(user.id);
  const avatar = safeString(user.avatar);
  if (!id || !avatar) return undefined;
  return `https://cdn.discordapp.com/avatars/${id}/${avatar}.${avatar.startsWith('a_') ? 'gif' : 'png'}?size=64`;
}

function userDisplayName(user: Record<string, unknown>): string {
  return safeString(user.global_name) || safeString(user.username) || 'Utilisateur';
}

function guildIconUrl(guildId: string, icon: string): string | undefined {
  return icon ? `https://cdn.discordapp.com/icons/${guildId}/${icon}.png?size=64` : undefined;
}

function durationLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 1440) return `${Math.round((minutes / 60) * 10) / 10} h`;
  return `${Math.round((minutes / 1440) * 10) / 10} j`;
}

function mapOverwrites(raw: unknown): DiscordPermissionOverwrite[] {
  if (!Array.isArray(raw)) return [];
  const list: DiscordPermissionOverwrite[] = [];
  for (const item of raw) {
    const entry = asRecord(item);
    const id = safeString(entry.id);
    const type = safeNumber(entry.type);
    if (!id || (type !== 0 && type !== 1)) continue;
    const allow = safeString(entry.allow) || '0';
    const deny = safeString(entry.deny) || '0';
    if (!/^\d+$/.test(allow) || !/^\d+$/.test(deny)) continue;
    list.push({ id, type, allow, deny });
  }
  return list;
}

function mapChannel(raw: unknown): DiscordChannel | null {
  const entry = asRecord(raw);
  const id = safeString(entry.id);
  if (!id) return null;
  const parentId = safeString(entry.parent_id);
  const userLimit = safeNumber(entry.user_limit);
  return {
    id,
    name: safeString(entry.name) || 'salon',
    type: safeNumber(entry.type) ?? 0,
    parentId: parentId || undefined,
    position: safeNumber(entry.position) ?? 0,
    userLimit: userLimit !== undefined && userLimit > 0 ? userLimit : 0,
    overwrites: mapOverwrites(entry.permission_overwrites),
  };
}

function mapRole(raw: unknown, guildId: string): DiscordRole | null {
  const entry = asRecord(raw);
  const id = safeString(entry.id);
  if (!id) return null;
  const managed = entry.managed === true;
  return {
    id,
    name: safeString(entry.name) || 'Rôle',
    color: safeNumber(entry.color) ?? 0,
    position: safeNumber(entry.position) ?? 0,
    managed,
    hoist: entry.hoist === true,
    mentionable: entry.mentionable === true,
    permissions: safeString(entry.permissions) || '0',
    locked: id === guildId || managed,
  };
}

function mapMember(raw: unknown): DiscordMember | null {
  const entry = asRecord(raw);
  const user = asRecord(entry.user);
  const id = safeString(user.id);
  if (!id) return null;
  const roles = Array.isArray(entry.roles) ? entry.roles.map((role) => safeString(role)).filter(Boolean) : [];
  const nick = safeString(entry.nick);
  const username = safeString(user.username) || `Utilisateur ${id}`;
  const timeout = safeString(entry.communication_disabled_until);
  return {
    id,
    username,
    displayName: nick || userDisplayName(user),
    avatarUrl: userAvatarUrl(user),
    nickname: nick || undefined,
    roleIds: roles,
    joinedAt: safeString(entry.joined_at) || undefined,
    bot: user.bot === true || entry.bot === true,
    timeoutUntil: timeout || undefined,
  };
}

function mapBan(raw: unknown): DiscordBan | null {
  const entry = asRecord(raw);
  const user = asRecord(entry.user);
  const userId = safeString(user.id);
  if (!userId) return null;
  return {
    userId,
    username: safeString(user.username) || `Utilisateur ${userId}`,
    avatarUrl: userAvatarUrl(user),
    reason: safeString(entry.reason) || undefined,
  };
}

function mapMessage(raw: unknown): DiscordMessage | null {
  const entry = asRecord(raw);
  const id = safeString(entry.id);
  if (!id) return null;
  const author = asRecord(entry.author);
  const attachments = Array.isArray(entry.attachments) ? entry.attachments.length : 0;
  const embeds = Array.isArray(entry.embeds) ? entry.embeds.length : 0;
  const stickers = Array.isArray(entry.sticker_items) ? entry.sticker_items.length : 0;
  return {
    id,
    authorName: userDisplayName(author),
    authorAvatarUrl: userAvatarUrl(author),
    bot: author.bot === true,
    content: safeString(entry.content),
    timestamp: safeString(entry.timestamp),
    edited: Boolean(safeString(entry.edited_timestamp)),
    pinned: entry.pinned === true,
    attachments,
    embeds: embeds + stickers,
  };
}

function mapInvite(raw: unknown): DiscordInvite | null {
  const entry = asRecord(raw);
  const code = safeString(entry.code);
  if (!code) return null;
  const inviter = asRecord(entry.inviter);
  return {
    code,
    url: `https://discord.gg/${code}`,
    inviterName: inviter.username ? userDisplayName(inviter) : undefined,
    uses: safeNumber(entry.uses),
    maxUses: safeNumber(entry.max_uses),
    temporary: entry.temporary === true,
    expiresAt: safeString(entry.expires_at) || undefined,
  };
}

function mapCommand(raw: unknown): DiscordCommand | null {
  const entry = asRecord(raw);
  const id = safeString(entry.id);
  if (!id) return null;
  return {
    id,
    name: safeString(entry.name),
    description: safeString(entry.description),
    optionsCount: Array.isArray(entry.options) ? entry.options.length : 0,
  };
}

async function botId(integration: IntegrationRecord): Promise<string> {
  const me = asRecord(await discordApiRequest(integration, '/users/@me'));
  const id = safeString(me.id);
  if (!id) throw new Error('Discord n’a pas renvoyé l’identité du bot.');
  return id;
}

async function channelName(integration: IntegrationRecord, channelId: string): Promise<string> {
  const channel = asRecord(await discordApiRequest(integration, `/channels/${channelId}`).catch(() => undefined));
  return safeString(channel.name);
}

/** Charge jusqu’à 500 membres (5 pages de 100) en suivant le curseur « after ». */
async function fetchMembers(integration: IntegrationRecord, guildId: string): Promise<DiscordMember[]> {
  const members: DiscordMember[] = [];
  let after = '0';
  for (let page = 0; page < 5; page += 1) {
    const raw = await discordApiRequest(integration, `/guilds/${guildId}/members?limit=100&after=${after}`);
    const list = Array.isArray(raw) ? raw : [];
    const mapped = list.map(mapMember).filter((entry): entry is DiscordMember => entry !== null);
    members.push(...mapped);
    if (list.length < 100 || mapped.length === 0) break;
    after = mapped[mapped.length - 1].id;
  }
  return members;
}

async function memberLabel(integration: IntegrationRecord, guildId: string, userId: string): Promise<string> {
  const member = asRecord(await discordApiRequest(integration, `/guilds/${guildId}/members/${userId}`).catch(() => undefined));
  const user = asRecord(member.user);
  return safeString(user.username) || safeString(user.global_name) || `l’utilisateur ${userId}`;
}

async function findRole(
  integration: IntegrationRecord,
  guildId: string,
  roleId: string,
): Promise<{ name: string; role?: Record<string, unknown> }> {
  const raw = await discordApiRequest(integration, `/guilds/${guildId}/roles`).catch(() => undefined);
  const role = (Array.isArray(raw) ? raw : [])
    .map((entry) => asRecord(entry))
    .find((entry) => safeString(entry.id) === roleId);
  return { name: role ? safeString(role.name) || roleId : roleId, role };
}

async function guildDetail(integration: IntegrationRecord, params: Record<string, unknown>): Promise<AdapterAction> {
  const guildId = snowflake(params.guildId, 'Serveur');
  const [guildRaw, channelsRaw, membersResult, bansResult] = await Promise.all([
    discordApiRequest(integration, `/guilds/${guildId}?with_counts=true`),
    discordApiRequest(integration, `/guilds/${guildId}/channels`),
    fetchMembers(integration, guildId).then(
      (value) => ({ ok: true as const, value }),
      () => ({ ok: false as const }),
    ),
    discordApiRequest(integration, `/guilds/${guildId}/bans?limit=100`).then(
      (value) => ({ ok: true as const, value }),
      () => ({ ok: false as const }),
    ),
  ]);

  const guild = asRecord(guildRaw);
  const channels = (Array.isArray(channelsRaw) ? channelsRaw : [])
    .map(mapChannel)
    .filter((entry): entry is DiscordChannel => entry !== null)
    .sort((a, b) => a.position - b.position || a.name.localeCompare(b.name, 'fr'));
  const roles = (Array.isArray(guild.roles) ? guild.roles : [])
    .map((raw) => mapRole(raw, guildId))
    .filter((entry): entry is DiscordRole => entry !== null)
    .sort((a, b) => b.position - a.position || a.name.localeCompare(b.name, 'fr'));

  let members: DiscordMember[] = [];
  let membersWarning: string | undefined;
  if (membersResult.ok) {
    members = membersResult.value;
  } else {
    membersWarning = 'La liste des membres n’a pas pu être lue. Activez l’intention « Server Members » du bot dans le portail Discord.';
  }

  let bans: DiscordBan[] = [];
  let bansWarning: string | undefined;
  if (bansResult.ok) {
    const list = Array.isArray(bansResult.value) ? bansResult.value : [];
    bans = list.map(mapBan).filter((entry): entry is DiscordBan => entry !== null);
  } else {
    bansWarning = 'La liste des bannissements n’a pas pu être lue. Le bot doit avoir la permission « Bannir des membres ».';
  }

  const data: DiscordGuildDetail = {
    guild: {
      id: guildId,
      name: safeString(guild.name) || `Serveur ${guildId}`,
      iconUrl: guildIconUrl(guildId, safeString(guild.icon)),
      memberCount: safeNumber(guild.approximate_member_count) ?? safeNumber(guild.member_count),
    },
    channels,
    roles,
    members,
    membersWarning,
    bans,
    bansWarning,
  };
  return { message: 'Serveur chargé.', data, log: false };
}

async function createChannel(integration: IntegrationRecord, params: Record<string, unknown>): Promise<AdapterAction> {
  const guildId = snowflake(params.guildId, 'Serveur');
  const name = cleanText(params.name, 'Nom du salon', 1, 100);
  const type = intIn(params.type ?? 0, 'Type de salon', 0, 4);
  if (!CHANNEL_TYPES.includes(type)) throw new Error('Type de salon invalide. Choisissez un salon textuel, vocal ou une catégorie.');
  const hasParent = params.parentId !== undefined && params.parentId !== null && params.parentId !== '';
  const parentId = hasParent ? snowflake(params.parentId, 'Catégorie') : undefined;
  if (type === 4 && parentId) throw new Error('Une catégorie ne peut pas être placée dans une autre catégorie.');
  const payload: Record<string, unknown> = { name, type };
  if (parentId) payload.parent_id = parentId;
  const created = asRecord(
    await discordApiRequest(integration, `/guilds/${guildId}/channels`, {
      method: 'POST',
      json: payload,
      auditReason: 'Salon créé depuis InfraManager',
    }),
  );
  const createdName = safeString(created.name) || name;
  const label = type === 4 ? 'Catégorie' : type === 2 ? 'Salon vocal' : 'Salon';
  return { message: `${label} « ${createdName} » créé.`, data: { id: safeString(created.id) } };
}

async function renameChannel(integration: IntegrationRecord, params: Record<string, unknown>): Promise<AdapterAction> {
  const channelId = snowflake(params.channelId, 'Salon');
  const name = cleanText(params.name, 'Nom du salon', 1, 100);
  const updated = asRecord(
    await discordApiRequest(integration, `/channels/${channelId}`, {
      method: 'PATCH',
      json: { name },
      auditReason: 'Salon renommé depuis InfraManager',
    }),
  );
  return { message: `Salon renommé en « ${safeString(updated.name) || name} ».` };
}

async function deleteChannel(integration: IntegrationRecord, params: Record<string, unknown>): Promise<AdapterAction> {
  const channelId = snowflake(params.channelId, 'Salon');
  const name = (await channelName(integration, channelId)) || channelId;
  await discordApiRequest(integration, `/channels/${channelId}`, {
    method: 'DELETE',
    auditReason: 'Salon supprimé depuis InfraManager',
  });
  return { message: `Salon « ${name} » supprimé.` };
}

async function fetchChannelRecord(integration: IntegrationRecord, channelId: string): Promise<Record<string, unknown>> {
  const channel = asRecord(await discordApiRequest(integration, `/channels/${channelId}`));
  if (!safeString(channel.id)) throw new Error('Salon introuvable sur Discord.');
  return channel;
}

function overwritesPayload(overwrites: DiscordPermissionOverwrite[]): Array<Record<string, string | number>> {
  return overwrites.map((entry) => ({ id: entry.id, type: entry.type, allow: entry.allow, deny: entry.deny }));
}

async function overwriteTargetName(
  integration: IntegrationRecord,
  guildId: string,
  targetId: string,
  targetType: 0 | 1,
): Promise<string> {
  if (targetType === 0) {
    if (targetId === guildId) return '@everyone';
    const { name, role } = await findRole(integration, guildId, targetId);
    if (!role) throw new Error('Rôle introuvable sur ce serveur.');
    return name;
  }
  return memberLabel(integration, guildId, targetId);
}

async function setChannelLimit(integration: IntegrationRecord, params: Record<string, unknown>): Promise<AdapterAction> {
  const channelId = snowflake(params.channelId, 'Salon');
  const channel = await fetchChannelRecord(integration, channelId);
  const type = safeNumber(channel.type) ?? 0;
  const isVoice = type === 2;
  const isStage = type === 13;
  if (!isVoice && !isStage) throw new Error('La limite d’utilisateurs s’applique uniquement aux salons vocaux.');
  const max = isStage ? 10000 : 99;
  if (params.userLimit === undefined || params.userLimit === null || String(params.userLimit).trim() === '') {
    throw new Error('La limite d’utilisateurs est requise.');
  }
  const userLimit = intIn(params.userLimit, 'Limite d’utilisateurs', 0, max);
  const updated = await discordApiRequest(integration, `/channels/${channelId}`, {
    method: 'PATCH',
    json: { user_limit: userLimit },
    auditReason: 'Limite d’utilisateurs modifiée depuis InfraManager',
  });
  const mapped = mapChannel(updated) ?? { ...(mapChannel(channel) as DiscordChannel), userLimit };
  const name = mapped.name || channelId;
  return {
    message:
      userLimit > 0
        ? `Salon vocal « ${name} » limité à ${userLimit} membre${userLimit > 1 ? 's' : ''}.`
        : `Limite d’utilisateurs retirée pour le salon vocal « ${name} » (illimité).`,
    data: { channel: mapped },
  };
}

async function setChannelPermission(integration: IntegrationRecord, params: Record<string, unknown>): Promise<AdapterAction> {
  const channelId = snowflake(params.channelId, 'Salon');
  const targetId = snowflake(params.targetId, 'Rôle ou membre');
  const targetType = intIn(params.targetType, 'Type de cible', 0, 1) as 0 | 1;
  const allow = permissionBits(params.allow ?? '0', 'Permissions autorisées');
  const deny = permissionBits(params.deny ?? '0', 'Permissions refusées');
  if ((allow & deny) !== 0n) throw new Error('Une permission ne peut pas être à la fois autorisée et refusée.');
  if (allow === 0n && deny === 0n) throw new Error('Choisissez au moins une permission à autoriser ou à refuser.');
  const channel = await fetchChannelRecord(integration, channelId);
  const guildId = safeString(channel.guild_id);
  if (!guildId) throw new Error('Ce salon n’appartient pas à un serveur.');
  const current = mapOverwrites(channel.permission_overwrites);
  const next: DiscordPermissionOverwrite[] = current.filter((entry) => entry.id !== targetId);
  next.push({ id: targetId, type: targetType, allow: allow.toString(), deny: deny.toString() });
  const targetName = await overwriteTargetName(integration, guildId, targetId, targetType);
  const updated = await discordApiRequest(integration, `/channels/${channelId}`, {
    method: 'PATCH',
    json: { permission_overwrites: overwritesPayload(next) },
    auditReason: 'Permissions du salon modifiées depuis InfraManager',
  });
  const mapped = mapChannel(updated) ?? mapChannel({ ...channel, permission_overwrites: next });
  const name = mapped?.name || safeString(channel.name) || channelId;
  const targetLabel = targetType === 0 ? 'rôle' : 'membre';
  return {
    message: `Permissions du salon « ${name} » mises à jour pour le ${targetLabel} ${targetName}.`,
    data: { channel: mapped },
  };
}

async function deleteChannelPermission(integration: IntegrationRecord, params: Record<string, unknown>): Promise<AdapterAction> {
  const channelId = snowflake(params.channelId, 'Salon');
  const targetId = snowflake(params.targetId, 'Rôle ou membre');
  const channel = await fetchChannelRecord(integration, channelId);
  const guildId = safeString(channel.guild_id);
  if (!guildId) throw new Error('Ce salon n’appartient pas à un serveur.');
  const current = mapOverwrites(channel.permission_overwrites);
  const target = current.find((entry) => entry.id === targetId);
  if (!target) throw new Error('Aucune permission spéciale n’est définie pour ce rôle ou ce membre.');
  const next = current.filter((entry) => entry.id !== targetId);
  const targetName = await overwriteTargetName(integration, guildId, targetId, target.type).catch(() => targetId);
  const updated = await discordApiRequest(integration, `/channels/${channelId}`, {
    method: 'PATCH',
    json: { permission_overwrites: overwritesPayload(next) },
    auditReason: 'Permissions du salon réinitialisées depuis InfraManager',
  });
  const mapped = mapChannel(updated) ?? mapChannel({ ...channel, permission_overwrites: next });
  const name = mapped?.name || safeString(channel.name) || channelId;
  return {
    message: `Permissions spéciales retirées pour ${targetName} dans « ${name} ».`,
    data: { channel: mapped },
  };
}

async function listMessages(integration: IntegrationRecord, params: Record<string, unknown>): Promise<AdapterAction> {
  const channelId = snowflake(params.channelId, 'Salon');
  const raw = await discordApiRequest(integration, `/channels/${channelId}/messages?limit=50`);
  const messages = (Array.isArray(raw) ? raw : []).map(mapMessage).filter((entry): entry is DiscordMessage => entry !== null);
  return { message: 'Messages chargés.', data: messages, log: false };
}

async function sendMessage(integration: IntegrationRecord, params: Record<string, unknown>): Promise<AdapterAction> {
  const channelId = snowflake(params.channelId, 'Salon');
  const content = cleanText(params.content, 'Message', 1, 2000, true);
  const name = await channelName(integration, channelId);
  await discordApiRequest(integration, `/channels/${channelId}/messages`, {
    method: 'POST',
    json: { content, allowed_mentions: { parse: ['users'] } },
    auditReason: 'Message envoyé depuis InfraManager',
  });
  return { message: name ? `Message envoyé dans #${name}.` : 'Message envoyé dans le salon.' };
}

async function deleteMessage(integration: IntegrationRecord, params: Record<string, unknown>): Promise<AdapterAction> {
  const channelId = snowflake(params.channelId, 'Salon');
  const messageId = snowflake(params.messageId, 'Message');
  const name = await channelName(integration, channelId);
  await discordApiRequest(integration, `/channels/${channelId}/messages/${messageId}`, {
    method: 'DELETE',
    auditReason: 'Message supprimé depuis InfraManager',
  });
  return { message: name ? `Message supprimé dans #${name}.` : 'Message supprimé.' };
}

async function createRole(integration: IntegrationRecord, params: Record<string, unknown>): Promise<AdapterAction> {
  const guildId = snowflake(params.guildId, 'Serveur');
  const name = cleanText(params.name, 'Nom du rôle', 1, 100);
  const hasColor = params.color !== undefined && params.color !== null && params.color !== '';
  const color = hasColor ? intIn(params.color, 'Couleur', 0, 0xffffff) : 0;
  const payload = { name, color, hoist: boolFlag(params.hoist), mentionable: boolFlag(params.mentionable) };
  const created = asRecord(
    await discordApiRequest(integration, `/guilds/${guildId}/roles`, {
      method: 'POST',
      json: payload,
      auditReason: 'Rôle créé depuis InfraManager',
    }),
  );
  return { message: `Rôle « ${safeString(created.name) || name} » créé.`, data: { id: safeString(created.id) } };
}

async function updateRole(integration: IntegrationRecord, params: Record<string, unknown>): Promise<AdapterAction> {
  const guildId = snowflake(params.guildId, 'Serveur');
  const roleId = snowflake(params.roleId, 'Rôle');
  if (roleId === guildId) throw new Error('Le rôle @everyone ne peut pas être modifié ici.');
  const { role } = await findRole(integration, guildId, roleId);
  if (!role) throw new Error('Rôle introuvable sur ce serveur.');
  if (role.managed === true) throw new Error('Ce rôle est géré par une intégration et ne peut pas être modifié.');
  const name = cleanText(params.name, 'Nom du rôle', 1, 100);
  const color = intIn(params.color ?? 0, 'Couleur', 0, 0xffffff);
  const payload: Record<string, unknown> = { name, color, hoist: boolFlag(params.hoist), mentionable: boolFlag(params.mentionable) };
  if (params.permissions !== undefined && params.permissions !== null && params.permissions !== '') {
    payload.permissions = permissionBits(params.permissions, 'Permissions').toString();
  }
  await discordApiRequest(integration, `/guilds/${guildId}/roles/${roleId}`, {
    method: 'PATCH',
    json: payload,
    auditReason: 'Rôle modifié depuis InfraManager',
  });
  return { message: `Rôle « ${name} » modifié.` };
}

async function deleteRole(integration: IntegrationRecord, params: Record<string, unknown>): Promise<AdapterAction> {
  const guildId = snowflake(params.guildId, 'Serveur');
  const roleId = snowflake(params.roleId, 'Rôle');
  if (roleId === guildId) throw new Error('Le rôle @everyone ne peut pas être supprimé.');
  const { name, role } = await findRole(integration, guildId, roleId);
  if (!role) throw new Error('Rôle introuvable sur ce serveur.');
  if (role.managed === true) throw new Error('Ce rôle est géré par une intégration et ne peut pas être supprimé.');
  await discordApiRequest(integration, `/guilds/${guildId}/roles/${roleId}`, {
    method: 'DELETE',
    auditReason: 'Rôle supprimé depuis InfraManager',
  });
  return { message: `Rôle « ${name} » supprimé.` };
}

async function assertNotSelf(integration: IntegrationRecord, userId: string): Promise<void> {
  const selfId = await botId(integration);
  if (userId === selfId) {
    throw new Error('Ce membre est le compte du bot : cette action est interdite sur lui-même. Utilisez « Quitter le serveur » pour le retirer.');
  }
}

async function memberRole(integration: IntegrationRecord, params: Record<string, unknown>): Promise<AdapterAction> {
  const guildId = snowflake(params.guildId, 'Serveur');
  const userId = snowflake(params.userId, 'Membre');
  const roleId = snowflake(params.roleId, 'Rôle');
  const mode = params.mode === 'remove' ? 'remove' : params.mode === 'add' ? 'add' : null;
  if (!mode) throw new Error('Action de rôle invalide.');
  if (roleId === guildId) throw new Error('Le rôle @everyone ne peut pas être modifié.');
  const [{ name: roleName, role }, memberName] = await Promise.all([
    findRole(integration, guildId, roleId),
    memberLabel(integration, guildId, userId),
  ]);
  if (role && role.managed === true) throw new Error('Ce rôle est géré par une intégration et ne peut pas être attribué manuellement.');
  await discordApiRequest(integration, `/guilds/${guildId}/members/${userId}/roles/${roleId}`, {
    method: mode === 'add' ? 'PUT' : 'DELETE',
    auditReason: mode === 'add' ? 'Rôle ajouté depuis InfraManager' : 'Rôle retiré depuis InfraManager',
  });
  return {
    message: mode === 'add' ? `Rôle « ${roleName} » ajouté à ${memberName}.` : `Rôle « ${roleName} » retiré à ${memberName}.`,
  };
}

async function memberNick(integration: IntegrationRecord, params: Record<string, unknown>): Promise<AdapterAction> {
  const guildId = snowflake(params.guildId, 'Serveur');
  const userId = snowflake(params.userId, 'Membre');
  const nick = String(params.nick ?? '').trim();
  if (nick.length > 32) throw new Error('Le pseudo ne doit pas dépasser 32 caractères.');
  if (/[\u0000-\u001f\u007f]/.test(nick)) throw new Error('Le pseudo contient des caractères interdits.');
  const memberName = await memberLabel(integration, guildId, userId);
  await discordApiRequest(integration, `/guilds/${guildId}/members/${userId}`, {
    method: 'PATCH',
    json: { nick: nick || null },
    auditReason: 'Pseudo modifié depuis InfraManager',
  });
  return { message: nick ? `Pseudo de ${memberName} changé en « ${nick} ».` : `Pseudo de ${memberName} réinitialisé.` };
}

async function memberTimeout(integration: IntegrationRecord, params: Record<string, unknown>): Promise<AdapterAction> {
  const guildId = snowflake(params.guildId, 'Serveur');
  const userId = snowflake(params.userId, 'Membre');
  const minutes = intIn(params.minutes ?? 0, 'Durée de l’exclusion', 0, MAX_TIMEOUT_MINUTES);
  const reason = optionalReason(params.reason);
  await assertNotSelf(integration, userId);
  const memberName = await memberLabel(integration, guildId, userId);
  const until = minutes > 0 ? new Date(Date.now() + minutes * 60_000).toISOString() : null;
  await discordApiRequest(integration, `/guilds/${guildId}/members/${userId}`, {
    method: 'PATCH',
    json: { communication_disabled_until: until },
    auditReason: reason || 'Exclusion temporaire depuis InfraManager',
  });
  return {
    message: minutes > 0 ? `${memberName} exclu temporairement pendant ${durationLabel(minutes)}.` : `Exclusion temporaire de ${memberName} retirée.`,
  };
}

async function memberKick(integration: IntegrationRecord, params: Record<string, unknown>): Promise<AdapterAction> {
  const guildId = snowflake(params.guildId, 'Serveur');
  const userId = snowflake(params.userId, 'Membre');
  const reason = optionalReason(params.reason);
  await assertNotSelf(integration, userId);
  const memberName = await memberLabel(integration, guildId, userId);
  await discordApiRequest(integration, `/guilds/${guildId}/members/${userId}`, {
    method: 'DELETE',
    auditReason: reason || 'Expulsé depuis InfraManager',
  });
  return { message: `${memberName} expulsé du serveur.` };
}

async function memberBan(integration: IntegrationRecord, params: Record<string, unknown>): Promise<AdapterAction> {
  const guildId = snowflake(params.guildId, 'Serveur');
  const userId = snowflake(params.userId, 'Membre');
  const reason = optionalReason(params.reason);
  const deleteSeconds = intIn(params.deleteMessageSeconds ?? 0, 'Suppression des messages', 0, 604800);
  await assertNotSelf(integration, userId);
  const memberName = await memberLabel(integration, guildId, userId);
  await discordApiRequest(integration, `/guilds/${guildId}/bans/${userId}`, {
    method: 'PUT',
    json: { delete_message_seconds: deleteSeconds },
    auditReason: reason || 'Banni depuis InfraManager',
  });
  return { message: `${memberName} banni du serveur.` };
}

async function memberUnban(integration: IntegrationRecord, params: Record<string, unknown>): Promise<AdapterAction> {
  const guildId = snowflake(params.guildId, 'Serveur');
  const userId = snowflake(params.userId, 'Membre');
  const reason = optionalReason(params.reason);
  const ban = asRecord(await discordApiRequest(integration, `/guilds/${guildId}/bans/${userId}`).catch(() => undefined));
  const user = asRecord(ban.user);
  const name = safeString(user.username) || `l’utilisateur ${userId}`;
  await discordApiRequest(integration, `/guilds/${guildId}/bans/${userId}`, {
    method: 'DELETE',
    auditReason: reason || 'Bannissement levé depuis InfraManager',
  });
  return { message: `${name} débanni du serveur.` };
}

async function memberVoiceState(integration: IntegrationRecord, params: Record<string, unknown>): Promise<AdapterAction> {
  const guildId = snowflake(params.guildId, 'Serveur');
  const userId = snowflake(params.userId, 'Membre');
  let raw: unknown;
  try {
    raw = await discordApiRequest(integration, `/guilds/${guildId}/voice-states/${userId}`);
  } catch (error) {
    if (error instanceof DiscordApiError && (error.status === 404 || error.code === 10065 || error.code === 40032)) {
      const data: DiscordVoiceState = { connected: false };
      return { message: 'Membre non connecté à un salon vocal.', data, log: false };
    }
    throw error;
  }
  const state = asRecord(raw);
  const channelId = safeString(state.channel_id) || undefined;
  const connected = Boolean(channelId) && state.channel_id !== null;
  const data: DiscordVoiceState = {
    connected,
    channelId: connected ? channelId : undefined,
    selfMute: state.self_mute === true,
    selfDeaf: state.self_deaf === true,
    selfStream: state.self_stream === true,
    selfVideo: state.self_video === true,
    suppress: state.suppress === true,
    mute: state.mute === true,
    deaf: state.deaf === true,
  };
  return { message: connected ? 'État vocal chargé.' : 'Membre non connecté à un salon vocal.', data, log: false };
}

async function moveMember(integration: IntegrationRecord, params: Record<string, unknown>): Promise<AdapterAction> {
  const guildId = snowflake(params.guildId, 'Serveur');
  const userId = snowflake(params.userId, 'Membre');
  const channelId = snowflake(params.channelId, 'Salon vocal');
  if (userId === (await botId(integration))) throw new Error('Le compte du bot ne peut pas être déplacé ici.');
  const channel = await fetchChannelRecord(integration, channelId);
  const type = safeNumber(channel.type) ?? 0;
  if (type !== 2 && type !== 13) throw new Error('Le membre doit être déplacé vers un salon vocal.');
  const channelGuild = safeString(channel.guild_id);
  if (channelGuild && channelGuild !== guildId) throw new Error('Ce salon vocal n’appartient pas à ce serveur.');
  const name = safeString(channel.name) || channelId;
  const memberName = await memberLabel(integration, guildId, userId);
  await discordApiRequest(integration, `/guilds/${guildId}/members/${userId}`, {
    method: 'PATCH',
    json: { channel_id: channelId },
    auditReason: `Déplacement de ${memberName} depuis InfraManager`,
  });
  return { message: `${memberName} déplacé dans le salon vocal « ${name} ».` };
}

async function listInvites(integration: IntegrationRecord, params: Record<string, unknown>): Promise<AdapterAction> {
  const channelId = snowflake(params.channelId, 'Salon');
  const raw = await discordApiRequest(integration, `/channels/${channelId}/invites`);
  const invites = (Array.isArray(raw) ? raw : []).map(mapInvite).filter((entry): entry is DiscordInvite => entry !== null);
  return { message: 'Invitations chargées.', data: invites, log: false };
}

async function createInvite(integration: IntegrationRecord, params: Record<string, unknown>): Promise<AdapterAction> {
  const channelId = snowflake(params.channelId, 'Salon');
  const hasAge = params.maxAge !== undefined && params.maxAge !== null && params.maxAge !== '';
  const maxAge = hasAge ? intIn(params.maxAge, 'Durée de l’invitation', 0, 604800) : 86400;
  const hasUses = params.maxUses !== undefined && params.maxUses !== null && params.maxUses !== '';
  const maxUses = hasUses ? intIn(params.maxUses, 'Utilisations maximales', 0, 100) : 0;
  const temporary = boolFlag(params.temporary);
  const created = asRecord(
    await discordApiRequest(integration, `/channels/${channelId}/invites`, {
      method: 'POST',
      json: { max_age: maxAge, max_uses: maxUses, temporary },
      auditReason: 'Invitation créée depuis InfraManager',
    }),
  );
  const code = safeString(created.code);
  if (!code) throw new Error('Discord n’a pas renvoyé de code d’invitation.');
  return { message: `Invitation créée : https://discord.gg/${code}`, data: mapInvite(created) };
}

async function deleteInvite(integration: IntegrationRecord, params: Record<string, unknown>): Promise<AdapterAction> {
  const code = String(params.code ?? '').trim();
  if (!INVITE_RE.test(code)) throw new Error('Code d’invitation invalide.');
  await discordApiRequest(integration, `/invites/${encodeURIComponent(code)}`, {
    method: 'DELETE',
    auditReason: 'Invitation supprimée depuis InfraManager',
  });
  return { message: `Invitation ${code} supprimée.` };
}

async function listCommands(integration: IntegrationRecord): Promise<AdapterAction> {
  const appId = await botId(integration);
  const raw = await discordApiRequest(integration, `/applications/${appId}/commands`);
  const commands = (Array.isArray(raw) ? raw : []).map(mapCommand).filter((entry): entry is DiscordCommand => entry !== null);
  return { message: 'Commandes chargées.', data: commands, log: false };
}

async function createCommand(integration: IntegrationRecord, params: Record<string, unknown>): Promise<AdapterAction> {
  const name = String(params.name ?? '').trim();
  if (!COMMAND_RE.test(name)) {
    throw new Error('Le nom de la commande doit contenir 1 à 32 lettres minuscules, chiffres, tirets ou tirets bas.');
  }
  const description = cleanText(params.description, 'Description', 1, 100);
  const appId = await botId(integration);
  const created = asRecord(
    await discordApiRequest(integration, `/applications/${appId}/commands`, {
      method: 'POST',
      json: { name, description, type: 1 },
    }),
  );
  return { message: `Commande /${name} créée.`, data: { id: safeString(created.id) } };
}

async function updateCommand(integration: IntegrationRecord, params: Record<string, unknown>): Promise<AdapterAction> {
  const commandId = snowflake(params.commandId, 'Commande');
  const description = cleanText(params.description, 'Description', 1, 100);
  const payload: Record<string, unknown> = { description };
  let renamed: string | undefined;
  if (params.name !== undefined && params.name !== null && params.name !== '') {
    const name = String(params.name).trim();
    if (!COMMAND_RE.test(name)) {
      throw new Error('Le nom de la commande doit contenir 1 à 32 lettres minuscules, chiffres, tirets ou tirets bas.');
    }
    payload.name = name;
    renamed = name;
  }
  const appId = await botId(integration);
  await discordApiRequest(integration, `/applications/${appId}/commands/${commandId}`, {
    method: 'PATCH',
    json: payload,
  });
  return { message: renamed ? `Commande /${renamed} mise à jour.` : 'Description de la commande mise à jour.' };
}

async function deleteCommand(integration: IntegrationRecord, params: Record<string, unknown>): Promise<AdapterAction> {
  const commandId = snowflake(params.commandId, 'Commande');
  const appId = await botId(integration);
  const raw = await discordApiRequest(integration, `/applications/${appId}/commands`).catch(() => undefined);
  const command = (Array.isArray(raw) ? raw : [])
    .map((entry) => asRecord(entry))
    .find((entry) => safeString(entry.id) === commandId);
  await discordApiRequest(integration, `/applications/${appId}/commands/${commandId}`, { method: 'DELETE' });
  const name = command ? safeString(command.name) : '';
  return { message: name ? `Commande /${name} supprimée.` : 'Commande supprimée.' };
}

async function renameBot(integration: IntegrationRecord, params: Record<string, unknown>): Promise<AdapterAction> {
  const username = cleanText(params.username, 'Nom du bot', 2, 32);
  if (/[@#:`]/.test(username)) throw new Error('Le nom du bot ne doit pas contenir les caractères @ # : `');
  const updated = asRecord(
    await discordApiRequest(integration, '/users/@me', {
      method: 'PATCH',
      json: { username },
    }),
  );
  return { message: `Nom du bot changé en « ${safeString(updated.username) || username} ».` };
}

async function leaveGuild(integration: IntegrationRecord, params: Record<string, unknown>): Promise<AdapterAction> {
  const guildId = snowflake(params.guildId, 'Serveur');
  const guild = asRecord(await discordApiRequest(integration, `/guilds/${guildId}?with_counts=true`).catch(() => undefined));
  const name = safeString(guild.name) || guildId;
  await discordApiRequest(integration, `/users/@me/guilds/${guildId}`, { method: 'DELETE' });
  return { message: `Bot retiré du serveur « ${name} ».` };
}

export async function discordBotAction(
  integration: IntegrationRecord,
  action: string,
  params: Record<string, unknown>,
): Promise<AdapterAction> {
  switch (action) {
    case 'bot.guild.detail':
      return guildDetail(integration, params);
    case 'bot.guild.diagnose':
      return discordBotDiagnostic(integration, params);
    case 'bot.channel.create':
      return createChannel(integration, params);
    case 'bot.channel.rename':
      return renameChannel(integration, params);
    case 'bot.channel.delete':
      return deleteChannel(integration, params);
    case 'bot.channel.limit':
      return setChannelLimit(integration, params);
    case 'bot.channel.permission.set':
      return setChannelPermission(integration, params);
    case 'bot.channel.permission.delete':
      return deleteChannelPermission(integration, params);
    case 'bot.messages.list':
      return listMessages(integration, params);
    case 'bot.message.send':
      return sendMessage(integration, params);
    case 'bot.message.delete':
      return deleteMessage(integration, params);
    case 'bot.role.create':
      return createRole(integration, params);
    case 'bot.role.update':
      return updateRole(integration, params);
    case 'bot.role.delete':
      return deleteRole(integration, params);
    case 'bot.member.role':
      return memberRole(integration, params);
    case 'bot.member.nick':
      return memberNick(integration, params);
    case 'bot.member.timeout':
      return memberTimeout(integration, params);
    case 'bot.member.kick':
      return memberKick(integration, params);
    case 'bot.member.ban':
      return memberBan(integration, params);
    case 'bot.member.unban':
      return memberUnban(integration, params);
    case 'bot.member.voiceState':
      return memberVoiceState(integration, params);
    case 'bot.member.move':
      return moveMember(integration, params);
    case 'bot.invites.list':
      return listInvites(integration, params);
    case 'bot.invite.create':
      return createInvite(integration, params);
    case 'bot.invite.delete':
      return deleteInvite(integration, params);
    case 'bot.commands.list':
      return listCommands(integration);
    case 'bot.command.create':
      return createCommand(integration, params);
    case 'bot.command.update':
      return updateCommand(integration, params);
    case 'bot.command.delete':
      return deleteCommand(integration, params);
    case 'bot.profile.rename':
      return renameBot(integration, params);
    case 'bot.guild.leave':
      return leaveGuild(integration, params);
    default:
      throw new Error('Action Discord inconnue.');
  }
}
