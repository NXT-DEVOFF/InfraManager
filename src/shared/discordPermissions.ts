/** Bits de permission Discord utilisés par l’application. */
export const DISCORD_BITS = {
  createInvite: 1n << 0n,
  kickMembers: 1n << 1n,
  banMembers: 1n << 2n,
  administrator: 1n << 3n,
  manageChannels: 1n << 4n,
  addReactions: 1n << 6n,
  prioritySpeaker: 1n << 8n,
  stream: 1n << 9n,
  viewChannel: 1n << 10n,
  sendMessages: 1n << 11n,
  manageMessages: 1n << 13n,
  embedLinks: 1n << 14n,
  attachFiles: 1n << 15n,
  readHistory: 1n << 16n,
  mentionEveryone: 1n << 17n,
  connect: 1n << 20n,
  speak: 1n << 21n,
  muteMembers: 1n << 22n,
  deafenMembers: 1n << 23n,
  moveMembers: 1n << 24n,
  useVad: 1n << 25n,
  manageNicknames: 1n << 27n,
  manageRoles: 1n << 28n,
  manageWebhooks: 1n << 29n,
  manageEmojis: 1n << 30n,
  manageEvents: 1n << 33n,
  manageThreads: 1n << 34n,
  moderateMembers: 1n << 40n,
} as const;

/** Tous les bits de permission connus de Discord (0 à 50). */
export const DISCORD_ALL_PERMISSIONS = (1n << 51n) - 1n;

export interface DiscordPermissionDef {
  key: string;
  /** Bit du champ permissions de Discord (voir la documentation « Permissions »). */
  bit: bigint;
  label: string;
  description: string;
  danger?: boolean;
}

/** Permissions principales proposées dans l’éditeur de rôle. Les autres bits du rôle sont conservés tels quels. */
export const DISCORD_PERMISSIONS: DiscordPermissionDef[] = [
  { key: 'administrator', bit: DISCORD_BITS.administrator, label: 'Administrateur', description: 'Tous les droits, sans tenir compte des restrictions de salons.', danger: true },
  { key: 'manageGuild', bit: 1n << 5n, label: 'Gérer le serveur', description: 'Modifier le nom, l’icône et les réglages du serveur.' },
  { key: 'manageRoles', bit: DISCORD_BITS.manageRoles, label: 'Gérer les rôles', description: 'Créer et modifier les rôles inférieurs au sien.' },
  { key: 'manageChannels', bit: DISCORD_BITS.manageChannels, label: 'Gérer les salons', description: 'Créer, modifier et supprimer les salons.' },
  { key: 'kickMembers', bit: DISCORD_BITS.kickMembers, label: 'Expulser des membres', description: 'Retirer un membre du serveur.' },
  { key: 'banMembers', bit: DISCORD_BITS.banMembers, label: 'Bannir des membres', description: 'Bannir un membre et lever les bannissements.' },
  { key: 'moderateMembers', bit: DISCORD_BITS.moderateMembers, label: 'Exclure temporairement', description: 'Mettre un membre en sourdine pour une durée limitée.' },
  { key: 'manageMessages', bit: DISCORD_BITS.manageMessages, label: 'Gérer les messages', description: 'Supprimer les messages des autres membres.' },
  { key: 'mentionEveryone', bit: DISCORD_BITS.mentionEveryone, label: 'Mentionner @everyone', description: 'Notifier tout le serveur dans un message.' },
  { key: 'manageNicknames', bit: DISCORD_BITS.manageNicknames, label: 'Gérer les pseudos', description: 'Changer le pseudo des autres membres.' },
  { key: 'manageWebhooks', bit: DISCORD_BITS.manageWebhooks, label: 'Gérer les webhooks', description: 'Créer et supprimer les webhooks des salons.' },
  { key: 'viewAuditLog', bit: 1n << 7n, label: 'Voir le journal d’audit', description: 'Consulter l’historique des actions du serveur.' },
  { key: 'manageThreads', bit: DISCORD_BITS.manageThreads, label: 'Gérer les fils', description: 'Modifier et supprimer les fils de discussion.' },
  { key: 'manageEmojis', bit: DISCORD_BITS.manageEmojis, label: 'Gérer les emojis', description: 'Ajouter ou retirer les emojis du serveur.' },
  { key: 'manageEvents', bit: DISCORD_BITS.manageEvents, label: 'Gérer les événements', description: 'Créer et modifier les événements du serveur.' },
  { key: 'moveMembers', bit: DISCORD_BITS.moveMembers, label: 'Déplacer les membres', description: 'Déplacer un membre vers un autre salon vocal.' },
  { key: 'muteMembers', bit: DISCORD_BITS.muteMembers, label: 'Couper le micro', description: 'Couper le micro des autres membres en vocal.' },
  { key: 'deafenMembers', bit: DISCORD_BITS.deafenMembers, label: 'Couper le son', description: 'Couper le son des autres membres en vocal.' },
];

export type DiscordChannelKind = 'voice' | 'text';

export interface DiscordChannelPermissionDef {
  key: string;
  /** Bit du champ allow/deny d’une permission spéciale de salon. */
  bit: bigint;
  label: string;
  description: string;
  kinds: DiscordChannelKind[];
}

/** Permissions proposées dans l’éditeur de permissions d’un salon. Les autres bits sont conservés tels quels. */
export const DISCORD_CHANNEL_PERMISSIONS: DiscordChannelPermissionDef[] = [
  { key: 'viewChannel', bit: DISCORD_BITS.viewChannel, label: 'Voir le salon', description: 'Voir le salon et y accéder.', kinds: ['text', 'voice'] },
  { key: 'manageChannel', bit: DISCORD_BITS.manageChannels, label: 'Gérer le salon', description: 'Modifier le nom, la limite et les réglages du salon.', kinds: ['text', 'voice'] },
  { key: 'managePermissions', bit: DISCORD_BITS.manageRoles, label: 'Gérer les permissions', description: 'Modifier les permissions et les règles spéciales du salon.', kinds: ['text', 'voice'] },
  { key: 'createInvite', bit: DISCORD_BITS.createInvite, label: 'Créer une invitation', description: 'Inviter d’autres membres dans ce salon.', kinds: ['text', 'voice'] },
  { key: 'connect', bit: DISCORD_BITS.connect, label: 'Se connecter', description: 'Rejoindre le salon vocal.', kinds: ['voice'] },
  { key: 'speak', bit: DISCORD_BITS.speak, label: 'Parler', description: 'Parler dans le salon vocal.', kinds: ['voice'] },
  { key: 'stream', bit: DISCORD_BITS.stream, label: 'Partager son écran', description: 'Lancer un partage d’écran ou une vidéo.', kinds: ['voice'] },
  { key: 'prioritySpeaker', bit: DISCORD_BITS.prioritySpeaker, label: 'Voix prioritaire', description: 'Baisser le son des autres membres quand ce membre parle.', kinds: ['voice'] },
  { key: 'useVad', bit: DISCORD_BITS.useVad, label: 'Détection de voix', description: 'Utiliser la détection automatique de la voix.', kinds: ['voice'] },
  { key: 'muteMembers', bit: DISCORD_BITS.muteMembers, label: 'Couper le micro', description: 'Rendre un membre muet dans ce salon.', kinds: ['voice'] },
  { key: 'deafenMembers', bit: DISCORD_BITS.deafenMembers, label: 'Couper le son', description: 'Rendre un membre sourd dans ce salon.', kinds: ['voice'] },
  { key: 'moveMembers', bit: DISCORD_BITS.moveMembers, label: 'Déplacer les membres', description: 'Déplacer un membre vers un autre salon vocal.', kinds: ['voice'] },
  { key: 'sendMessages', bit: DISCORD_BITS.sendMessages, label: 'Envoyer des messages', description: 'Écrire des messages dans le salon.', kinds: ['text'] },
  { key: 'attachFiles', bit: DISCORD_BITS.attachFiles, label: 'Joindre des fichiers', description: 'Envoyer des images et des fichiers.', kinds: ['text'] },
  { key: 'embedLinks', bit: DISCORD_BITS.embedLinks, label: 'Intégrer des liens', description: 'Afficher un aperçu des liens envoyés.', kinds: ['text'] },
  { key: 'readHistory', bit: DISCORD_BITS.readHistory, label: 'Voir l’historique', description: 'Lire les anciens messages du salon.', kinds: ['text'] },
  { key: 'addReactions', bit: DISCORD_BITS.addReactions, label: 'Ajouter des réactions', description: 'Réagir aux messages avec des emojis.', kinds: ['text'] },
  { key: 'manageMessages', bit: DISCORD_BITS.manageMessages, label: 'Gérer les messages', description: 'Supprimer les messages des autres membres.', kinds: ['text'] },
  { key: 'mentionEveryone', bit: DISCORD_BITS.mentionEveryone, label: 'Mentionner @everyone', description: 'Notifier tous les membres du serveur.', kinds: ['text'] },
];

/** Retourne les permissions utiles pour un type de salon Discord. */
export function channelPermissionDefs(channelType: number): DiscordChannelPermissionDef[] {
  if (channelType === 2 || channelType === 13) return DISCORD_CHANNEL_PERMISSIONS.filter((entry) => entry.kinds.includes('voice'));
  if (channelType === 4) return DISCORD_CHANNEL_PERMISSIONS;
  return DISCORD_CHANNEL_PERMISSIONS.filter((entry) => entry.kinds.includes('text'));
}
