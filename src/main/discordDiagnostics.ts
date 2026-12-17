import type {
  DiscordAuthorizationDiagnostic,
  DiscordBlockedMember,
  DiscordBlockedRole,
  DiscordChannelDiagnostic,
  DiscordChannelOverwriteDiagnostic,
  DiscordDiagnostic,
  DiscordDiagnosticCheck,
  DiscordPermissionOverwrite,
  DiscordRoleHierarchyDiagnostic,
  DiscordTokenDiagnostic,
  IntegrationRecord,
} from '../shared/types';
import {
  DISCORD_ALL_PERMISSIONS,
  DISCORD_BITS,
  DISCORD_CHANNEL_PERMISSIONS,
  DISCORD_PERMISSIONS,
  channelPermissionDefs,
} from '../shared/discordPermissions';
import { asRecord, requireSecret, safeNumber, safeString } from './http';
import { discordApiRequest } from './discordApi';
import type { AdapterAction } from './adapters/types';

const SNOWFLAKE_RE = /^\d{5,25}$/;
const ADMINISTRATOR = DISCORD_BITS.administrator;
const VIEW_CHANNEL = DISCORD_BITS.viewChannel;
const ALL_KNOWN_PERMISSIONS = DISCORD_ALL_PERMISSIONS;
const MAX_BLOCKED_MEMBERS = 20;
const MEMBER_PAGES = 5;

interface RoleInfo {
  id: string;
  name: string;
  position: number;
  permissions: bigint;
  managed: boolean;
}

interface ChannelInfo {
  id: string;
  name: string;
  type: number;
  position: number;
  overwrites: DiscordPermissionOverwrite[];
}

interface MemberInfo {
  id: string;
  username: string;
  displayName: string;
  roleIds: string[];
}

const PERMISSION_LABELS = new Map<bigint, string>();
for (const def of DISCORD_PERMISSIONS) {
  if (!PERMISSION_LABELS.has(def.bit)) PERMISSION_LABELS.set(def.bit, def.label);
}
for (const def of DISCORD_CHANNEL_PERMISSIONS) {
  if (!PERMISSION_LABELS.has(def.bit)) PERMISSION_LABELS.set(def.bit, def.label);
}

const GUILD_CHECKS: Array<{ key: string; bit: bigint; required: boolean; usage: string }> = [
  { key: 'manageRoles', bit: DISCORD_BITS.manageRoles, required: true, usage: 'Modifier les rôles et les permissions des salons.' },
  { key: 'manageChannels', bit: DISCORD_BITS.manageChannels, required: true, usage: 'Créer, renommer et supprimer les salons ; modifier la limite vocale.' },
  { key: 'kickMembers', bit: DISCORD_BITS.kickMembers, required: true, usage: 'Expulser des membres.' },
  { key: 'banMembers', bit: DISCORD_BITS.banMembers, required: true, usage: 'Bannir et débannir des membres.' },
  { key: 'moderateMembers', bit: DISCORD_BITS.moderateMembers, required: true, usage: 'Exclure temporairement un membre.' },
  { key: 'manageNicknames', bit: DISCORD_BITS.manageNicknames, required: true, usage: 'Changer le pseudo d’un membre.' },
  { key: 'administrator', bit: ADMINISTRATOR, required: false, usage: 'Accorde tous les droits, sans tenir compte des règles des salons.' },
  { key: 'manageMessages', bit: DISCORD_BITS.manageMessages, required: false, usage: 'Supprimer les messages (aussi accordable par salon).' },
  { key: 'createInvite', bit: DISCORD_BITS.createInvite, required: false, usage: 'Créer et lister les invitations (aussi accordable par salon).' },
  { key: 'viewChannel', bit: VIEW_CHANNEL, required: false, usage: 'Voir les salons (aussi accordable par salon).' },
  { key: 'sendMessages', bit: DISCORD_BITS.sendMessages, required: false, usage: 'Envoyer des messages (aussi accordable par salon).' },
  { key: 'readHistory', bit: DISCORD_BITS.readHistory, required: false, usage: 'Lire l’historique des messages (aussi accordable par salon).' },
  { key: 'attachFiles', bit: DISCORD_BITS.attachFiles, required: false, usage: 'Joindre des fichiers (aussi accordable par salon).' },
  { key: 'embedLinks', bit: DISCORD_BITS.embedLinks, required: false, usage: 'Afficher les aperçus de liens (aussi accordable par salon).' },
  { key: 'addReactions', bit: DISCORD_BITS.addReactions, required: false, usage: 'Ajouter des réactions (aussi accordable par salon).' },
  { key: 'mentionEveryone', bit: DISCORD_BITS.mentionEveryone, required: false, usage: 'Mentionner @everyone (aussi accordable par salon).' },
  { key: 'connect', bit: DISCORD_BITS.connect, required: false, usage: 'Accéder aux salons vocaux (aussi accordable par salon).' },
  { key: 'speak', bit: DISCORD_BITS.speak, required: false, usage: 'Parler dans les salons vocaux (aussi accordable par salon).' },
  { key: 'moveMembers', bit: DISCORD_BITS.moveMembers, required: false, usage: 'Déplacer un membre dans un salon vocal (aussi accordable par salon).' },
  { key: 'muteMembers', bit: DISCORD_BITS.muteMembers, required: false, usage: 'Couper le micro en vocal (aussi accordable par salon).' },
  { key: 'deafenMembers', bit: DISCORD_BITS.deafenMembers, required: false, usage: 'Couper le son en vocal (aussi accordable par salon).' },
];

const TEXT_REQUIRED = new Set(['viewChannel', 'sendMessages', 'readHistory', 'manageMessages', 'createInvite', 'manageChannel', 'managePermissions']);
const FORUM_REQUIRED = new Set(['viewChannel', 'manageChannel', 'managePermissions']);
const VOICE_REQUIRED = new Set(['viewChannel', 'moveMembers', 'createInvite', 'manageChannel', 'managePermissions']);
const STAGE_REQUIRED = new Set(['viewChannel', 'moveMembers', 'createInvite', 'manageChannel', 'managePermissions']);
const CATEGORY_KEYS = ['viewChannel', 'manageChannel', 'managePermissions'];
const CATEGORY_REQUIRED = new Set(['manageChannel', 'managePermissions']);

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : 'Erreur inconnue.';
}

function parseBits(value: unknown): bigint {
  const text = String(value ?? '0').trim();
  if (!/^\d+$/.test(text)) return 0n;
  try {
    return BigInt(text);
  } catch {
    return 0n;
  }
}

function parseOverwrites(raw: unknown): DiscordPermissionOverwrite[] {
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

function parseRoles(raw: unknown, guildId: string): RoleInfo[] {
  if (!Array.isArray(raw)) return [];
  const roles: RoleInfo[] = [];
  for (const item of raw) {
    const entry = asRecord(item);
    const id = safeString(entry.id);
    if (!id) continue;
    roles.push({
      id,
      name: safeString(entry.name) || (id === guildId ? '@everyone' : id),
      position: safeNumber(entry.position) ?? 0,
      permissions: parseBits(entry.permissions),
      managed: entry.managed === true,
    });
  }
  return roles;
}

function parseMember(raw: unknown): MemberInfo | null {
  const entry = asRecord(raw);
  const user = asRecord(entry.user);
  const id = safeString(user.id) || safeString(entry.id);
  if (!id) return null;
  const username = safeString(user.username) || `Utilisateur ${id}`;
  const displayName = safeString(entry.nick) || safeString(user.global_name) || username;
  const roleIds = Array.isArray(entry.roles) ? entry.roles.map((role) => safeString(role)).filter(Boolean) : [];
  return { id, username, displayName, roleIds };
}

function parseChannels(raw: unknown): ChannelInfo[] {
  if (!Array.isArray(raw)) return [];
  const channels: ChannelInfo[] = [];
  for (const item of raw) {
    const entry = asRecord(item);
    const id = safeString(entry.id);
    if (!id) continue;
    channels.push({
      id,
      name: safeString(entry.name) || 'salon',
      type: safeNumber(entry.type) ?? 0,
      position: safeNumber(entry.position) ?? 0,
      overwrites: parseOverwrites(entry.permission_overwrites),
    });
  }
  return channels.sort((a, b) => a.position - b.position || a.name.localeCompare(b.name, 'fr'));
}

/** Charge jusqu’à 500 membres (5 pages de 100) en suivant le curseur « after ». */
async function fetchGuildMembers(integration: IntegrationRecord, guildId: string): Promise<MemberInfo[]> {
  const members: MemberInfo[] = [];
  let after = '0';
  for (let page = 0; page < MEMBER_PAGES; page += 1) {
    const raw = await discordApiRequest(integration, `/guilds/${guildId}/members?limit=100&after=${after}`);
    const list = Array.isArray(raw) ? raw : [];
    const mapped = list.map(parseMember).filter((entry): entry is MemberInfo => entry !== null);
    members.push(...mapped);
    if (list.length < 100 || mapped.length === 0) break;
    after = mapped[mapped.length - 1].id;
  }
  return members;
}

function permissionLabel(bit: bigint): string {
  return PERMISSION_LABELS.get(bit) ?? `Permission ${bit.toString()}`;
}

function decodeLabels(bits: bigint): string[] {
  if (bits === 0n) return [];
  const labels: string[] = [];
  for (const [bit, label] of PERMISSION_LABELS) {
    if ((bits & bit) === bit) labels.push(label);
  }
  if (labels.length === 0) labels.push(`Permissions ${bits.toString()}`);
  return labels;
}

function applyOverwrite(permissions: bigint, allow: bigint, deny: bigint): bigint {
  return (permissions & ~deny) | allow;
}

/** Calcule les permissions effectives du bot dans un salon (règles @everyone, rôles, membre). */
function computeChannelPermissions(
  base: bigint,
  guildId: string,
  botId: string,
  botRoleIds: Set<string>,
  overwrites: DiscordPermissionOverwrite[],
): bigint {
  if ((base & ADMINISTRATOR) === ADMINISTRATOR) return ALL_KNOWN_PERMISSIONS;
  let permissions = base;
  const everyone = overwrites.find((entry) => entry.type === 0 && entry.id === guildId);
  if (everyone) permissions = applyOverwrite(permissions, parseBits(everyone.allow), parseBits(everyone.deny));
  let allow = 0n;
  let deny = 0n;
  for (const entry of overwrites) {
    if (entry.type !== 0 || entry.id === guildId || !botRoleIds.has(entry.id)) continue;
    allow |= parseBits(entry.allow);
    deny |= parseBits(entry.deny);
  }
  permissions = applyOverwrite(permissions, allow, deny);
  const member = overwrites.find((entry) => entry.type === 1 && entry.id === botId);
  if (member) permissions = applyOverwrite(permissions, parseBits(member.allow), parseBits(member.deny));
  if ((permissions & ADMINISTRATOR) === ADMINISTRATOR) return ALL_KNOWN_PERMISSIONS;
  return permissions;
}

function channelKind(type: number): 'text' | 'forum' | 'voice' | 'stage' | 'category' {
  if (type === 4) return 'category';
  if (type === 13) return 'stage';
  if (type === 2) return 'voice';
  if (type === 15 || type === 16) return 'forum';
  return 'text';
}

function channelCheckDefs(type: number): Array<{ key: string; bit: bigint; label: string; description: string }> {
  if (type === 4) {
    return DISCORD_CHANNEL_PERMISSIONS.filter((def) => CATEGORY_KEYS.includes(def.key));
  }
  return channelPermissionDefs(type);
}

function requiredKeysFor(kind: 'text' | 'forum' | 'voice' | 'stage' | 'category'): Set<string> {
  if (kind === 'category') return CATEGORY_REQUIRED;
  if (kind === 'forum') return FORUM_REQUIRED;
  if (kind === 'voice') return VOICE_REQUIRED;
  if (kind === 'stage') return STAGE_REQUIRED;
  return TEXT_REQUIRED;
}

function diagnoseChannel(
  channel: ChannelInfo,
  base: bigint,
  guildId: string,
  botId: string,
  botRoleIds: Set<string>,
  rolesById: Map<string, RoleInfo>,
  botUsername: string,
): DiscordChannelDiagnostic {
  const kind = channelKind(channel.type);
  const effective = computeChannelPermissions(base, guildId, botId, botRoleIds, channel.overwrites);
  const requiredKeys = requiredKeysFor(kind);
  const canView = kind === 'category' || (effective & VIEW_CHANNEL) === VIEW_CHANNEL;
  const checks: DiscordDiagnosticCheck[] = channelCheckDefs(channel.type).map((def) => {
    const bitGranted = (effective & def.bit) === def.bit;
    // Sans « Voir le salon », Discord refuse la lecture, l’envoi de messages et les actions vocales.
    const usable = bitGranted && (canView || def.key === 'manageChannel' || def.key === 'managePermissions');
    return {
      key: def.key,
      label: def.label,
      granted: usable,
      required: requiredKeys.has(def.key),
      usage: def.description,
    };
  });
  const missingRequired = checks.filter((check) => check.required && !check.granted).map((check) => check.label);
  const viewDenied = kind !== 'category' && !canView;
  let status: DiscordChannelDiagnostic['status'] = 'ok';
  let warning: string | undefined;
  if (viewDenied) {
    status = 'error';
    warning = 'Le bot ne voit pas ce salon : Discord refuse la lecture, l’envoi de messages et la connexion vocale.';
  } else if (missingRequired.length > 0) {
    status = 'warning';
    warning = `Permissions manquantes : ${missingRequired.join(', ')}.`;
  }
  const overwrites: DiscordChannelOverwriteDiagnostic[] = channel.overwrites
    .filter((entry) => (entry.type === 0 && (entry.id === guildId || botRoleIds.has(entry.id))) || (entry.type === 1 && entry.id === botId))
    .map((entry) => {
      const allow = parseBits(entry.allow);
      const deny = parseBits(entry.deny);
      let targetName: string;
      if (entry.type === 0) targetName = entry.id === guildId ? '@everyone' : rolesById.get(entry.id)?.name ?? entry.id;
      else targetName = entry.id === botId ? botUsername : entry.id;
      return {
        targetId: entry.id,
        targetName,
        targetType: entry.type,
        allowLabels: decodeLabels(allow),
        denyLabels: decodeLabels(deny),
      };
    });
  return {
    id: channel.id,
    name: channel.name,
    type: channel.type,
    status,
    checks,
    missingRequired,
    warning,
    overwrites,
  };
}

/**
 * Diagnostique les permissions du bot Discord dans un serveur :
 * jeton, autorisations du serveur, hiérarchie des rôles et permissions par salon.
 * Aucune donnée du jeton n’est renvoyée en dehors de son état.
 */
export async function discordBotDiagnostic(integration: IntegrationRecord, params: Record<string, unknown>): Promise<AdapterAction> {
  const rawGuildId = String(params.guildId ?? '').trim();
  if (!SNOWFLAKE_RE.test(rawGuildId)) throw new Error('Serveur invalide.');
  const guildId = rawGuildId;
  const checkedAt = new Date().toISOString();

  let rawToken: string;
  try {
    rawToken = requireSecret(integration, 'token', 'Le jeton du bot Discord');
  } catch (error) {
    const message = errorMessage(error);
    const token: DiscordTokenDiagnostic = { ok: false, latencyMs: 0, message, formatLooksValid: false, error: message };
    const data: DiscordDiagnostic = { guildId, checkedAt, token, error: message, warnings: [] };
    return { message: 'Diagnostic impossible : jeton manquant.', data, log: false };
  }
  const tokenParts = rawToken.split('.');
  const formatLooksValid = tokenParts.length === 3 && tokenParts.every((part) => part.length >= 4);

  const started = Date.now();
  let meRaw: unknown;
  try {
    meRaw = await discordApiRequest(integration, '/users/@me');
  } catch (error) {
    const message = errorMessage(error);
    const token: DiscordTokenDiagnostic = {
      ok: false,
      latencyMs: Date.now() - started,
      formatLooksValid,
      error: message,
      message,
    };
    const data: DiscordDiagnostic = { guildId, checkedAt, token, error: message, warnings: ['Le jeton n’a pas pu être validé auprès de Discord.'] };
    return { message: 'Jeton Discord refusé.', data, log: false };
  }
  const tokenLatency = Date.now() - started;
  const me = asRecord(meRaw);
  const botId = safeString(me.id);
  const username = safeString(me.username) || 'bot';
  if (!botId) {
    const message = 'Discord n’a pas renvoyé l’identité du bot.';
    const token: DiscordTokenDiagnostic = { ok: false, latencyMs: tokenLatency, formatLooksValid, error: message, message };
    const data: DiscordDiagnostic = { guildId, checkedAt, token, error: message, warnings: [] };
    return { message: 'Diagnostic impossible : identité du bot introuvable.', data, log: false };
  }
  const botAccount = me.bot === true;
  const verified = me.verified === true;
  const token: DiscordTokenDiagnostic = {
    ok: true,
    latencyMs: tokenLatency,
    formatLooksValid,
    botAccount,
    verified,
    username,
    message: botAccount
      ? `Jeton valide pour @${username} (compte de bot${verified ? ', vérifié par Discord' : ''}).`
      : `Jeton valide pour @${username}. Attention : ce jeton appartient à un compte utilisateur, pas à un bot.`,
  };
  const warnings: string[] = [];
  if (!formatLooksValid) warnings.push('Le format du jeton ne correspond pas au format habituel d’un jeton Discord.');
  if (!botAccount) warnings.push('Le jeton appartient à un compte utilisateur, pas à un bot Discord.');

  let guildRaw: unknown;
  let channelsRaw: unknown;
  let memberRaw: unknown;
  try {
    [guildRaw, channelsRaw, memberRaw] = await Promise.all([
      discordApiRequest(integration, `/guilds/${guildId}?with_counts=true`),
      discordApiRequest(integration, `/guilds/${guildId}/channels`),
      discordApiRequest(integration, `/guilds/${guildId}/members/${botId}`),
    ]);
  } catch (error) {
    const message = errorMessage(error);
    const data: DiscordDiagnostic = { guildId, checkedAt, token, error: message, warnings };
    return { message: 'Diagnostic incomplet : serveur illisible.', data, log: false };
  }

  const guild = asRecord(guildRaw);
  const ownerId = safeString(guild.owner_id);
  const owner = ownerId === botId;
  const roleList = parseRoles(guild.roles, guildId);
  const rolesById = new Map(roleList.map((role) => [role.id, role]));
  const botMember = parseMember(memberRaw);
  const botRoleIds = new Set(botMember?.roleIds ?? []);
  const everyoneRole = rolesById.get(guildId);
  let base = everyoneRole?.permissions ?? 0n;
  for (const roleId of botRoleIds) {
    const role = rolesById.get(roleId);
    if (role) base |= role.permissions;
  }
  const administrator = owner || (base & ADMINISTRATOR) === ADMINISTRATOR;
  const guildEffective = administrator ? ALL_KNOWN_PERMISSIONS : base;

  let highest: RoleInfo | undefined;
  for (const roleId of botRoleIds) {
    const role = rolesById.get(roleId);
    if (role && (!highest || role.position > highest.position)) highest = role;
  }
  const botHighestRoleId = highest?.id;
  const botHighestRoleName = highest?.name ?? '@everyone';
  const botHighestRolePosition = highest?.position ?? 0;

  const checks: DiscordDiagnosticCheck[] = GUILD_CHECKS.map((def) => ({
    key: def.key,
    label: permissionLabel(def.bit),
    granted: (guildEffective & def.bit) === def.bit,
    required: def.required,
    usage: def.usage,
  }));
  const missingRequired = checks.filter((check) => check.required && !check.granted).map((check) => check.label);
  if (missingRequired.length > 0) {
    warnings.push(`Autorisations manquantes pour certaines actions : ${missingRequired.join(', ')}.`);
  }
  const authorization: DiscordAuthorizationDiagnostic = {
    owner,
    administrator,
    highestRoleName: botHighestRoleName,
    highestRolePosition: botHighestRolePosition,
    checks,
    missingRequired,
  };

  const hierarchyRoles = roleList.filter((role) => role.id !== guildId);
  const blockedRoles: DiscordBlockedRole[] = hierarchyRoles
    .filter((role) => role.id !== botHighestRoleId && (role.managed || (!owner && role.position >= botHighestRolePosition)))
    .map((role) => {
      const above = !owner && role.position >= botHighestRolePosition;
      let reason: string;
      if (role.managed && above) reason = 'Rôle géré par une intégration, placé au niveau ou au-dessus du rôle le plus haut du bot.';
      else if (role.managed) reason = 'Rôle géré par une intégration : Discord interdit sa modification.';
      else reason = 'Rôle placé au niveau ou au-dessus du rôle le plus haut du bot.';
      return { id: role.id, name: role.name, position: role.position, reason };
    })
    .sort((a, b) => b.position - a.position || a.name.localeCompare(b.name, 'fr'));
  const manageableRoleCount = hierarchyRoles.filter((role) => !role.managed && (owner || role.position < botHighestRolePosition)).length;

  let members: MemberInfo[] = [];
  let membersUnavailable = false;
  try {
    members = await fetchGuildMembers(integration, guildId);
  } catch {
    membersUnavailable = true;
  }
  const blockedAll: DiscordBlockedMember[] = [];
  if (!membersUnavailable) {
    for (const member of members) {
      if (member.id === botId) continue;
      let topRole: RoleInfo | undefined;
      for (const roleId of member.roleIds) {
        const role = rolesById.get(roleId);
        if (role && (!topRole || role.position > topRole.position)) topRole = role;
      }
      const topRolePosition = topRole?.position ?? 0;
      const topRoleName = topRole?.name ?? '@everyone';
      const isOwnerMember = member.id === ownerId;
      const aboveBot = !owner && !isOwnerMember && topRolePosition >= botHighestRolePosition;
      if (!isOwnerMember && !aboveBot) continue;
      blockedAll.push({
        id: member.id,
        displayName: member.displayName,
        username: member.username,
        topRoleName,
        topRolePosition,
        reason: isOwnerMember ? 'Propriétaire du serveur : au-dessus de la hiérarchie.' : 'Rôle le plus haut au niveau ou au-dessus de celui du bot.',
      });
    }
  }
  blockedAll.sort((a, b) => b.topRolePosition - a.topRolePosition || a.displayName.localeCompare(b.displayName, 'fr'));
  const hierarchyWarnings: string[] = [];
  if (!owner && botHighestRolePosition === 0) {
    hierarchyWarnings.push('Le bot n’a que le rôle @everyone : il ne peut gérer aucun rôle ni aucun membre. Placez son rôle plus haut dans la hiérarchie.');
  }
  if (blockedRoles.length > 0) hierarchyWarnings.push(`Rôles non modifiables par le bot : ${blockedRoles.length}.`);
  if (blockedAll.length > 0) hierarchyWarnings.push(`Membres non modérables par le bot : ${blockedAll.length}.`);
  if (membersUnavailable) {
    hierarchyWarnings.push('La liste des membres n’a pas pu être lue : la hiérarchie des membres n’a pas été vérifiée. Activez l’intention « Server Members » du bot dans le portail Discord.');
  }
  const hierarchy: DiscordRoleHierarchyDiagnostic = {
    botHighestRoleName,
    botHighestRolePosition,
    owner,
    manageableRoleCount,
    blockedRoles,
    blockedMemberCount: blockedAll.length,
    blockedMembers: blockedAll.slice(0, MAX_BLOCKED_MEMBERS),
    membersUnavailable,
    warnings: hierarchyWarnings,
  };

  const botUsername = botMember?.username ?? username;
  const channelList = parseChannels(channelsRaw);
  const channelDiagnostics = channelList.map((channel) =>
    diagnoseChannel(channel, base, guildId, botId, botRoleIds, rolesById, botUsername),
  );
  const problemChannels = channelDiagnostics.filter((channel) => channel.type !== 4 && channel.status !== 'ok').length;
  if (problemChannels > 0) warnings.push(`Salons avec des permissions manquantes : ${problemChannels}.`);

  const data: DiscordDiagnostic = {
    guildId,
    checkedAt,
    token,
    authorization,
    hierarchy,
    channels: channelDiagnostics,
    warnings,
  };
  const message =
    warnings.length > 0 || hierarchyWarnings.length > 0 || problemChannels > 0
      ? 'Diagnostic terminé : des points à vérifier ont été trouvés.'
      : 'Diagnostic terminé : aucune anomalie détectée.';
  return { message, data, log: false };
}
