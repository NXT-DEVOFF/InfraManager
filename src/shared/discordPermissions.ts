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
  { key: 'administrator', bit: 1n << 3n, label: 'Administrateur', description: 'Tous les droits, sans tenir compte des restrictions de salons.', danger: true },
  { key: 'manageGuild', bit: 1n << 5n, label: 'Gérer le serveur', description: 'Modifier le nom, l’icône et les réglages du serveur.' },
  { key: 'manageRoles', bit: 1n << 28n, label: 'Gérer les rôles', description: 'Créer et modifier les rôles inférieurs au sien.' },
  { key: 'manageChannels', bit: 1n << 4n, label: 'Gérer les salons', description: 'Créer, modifier et supprimer les salons.' },
  { key: 'kickMembers', bit: 1n << 1n, label: 'Expulser des membres', description: 'Retirer un membre du serveur.' },
  { key: 'banMembers', bit: 1n << 2n, label: 'Bannir des membres', description: 'Bannir un membre et lever les bannissements.' },
  { key: 'moderateMembers', bit: 1n << 40n, label: 'Exclure temporairement', description: 'Mettre un membre en sourdine pour une durée limitée.' },
  { key: 'manageMessages', bit: 1n << 13n, label: 'Gérer les messages', description: 'Supprimer les messages des autres membres.' },
  { key: 'mentionEveryone', bit: 1n << 17n, label: 'Mentionner @everyone', description: 'Notifier tout le serveur dans un message.' },
  { key: 'manageNicknames', bit: 1n << 27n, label: 'Gérer les pseudos', description: 'Changer le pseudo des autres membres.' },
  { key: 'manageWebhooks', bit: 1n << 29n, label: 'Gérer les webhooks', description: 'Créer et supprimer les webhooks des salons.' },
  { key: 'viewAuditLog', bit: 1n << 7n, label: 'Voir le journal d’audit', description: 'Consulter l’historique des actions du serveur.' },
  { key: 'manageThreads', bit: 1n << 34n, label: 'Gérer les fils', description: 'Modifier et supprimer les fils de discussion.' },
  { key: 'manageEmojis', bit: 1n << 30n, label: 'Gérer les emojis', description: 'Ajouter ou retirer les emojis du serveur.' },
  { key: 'manageEvents', bit: 1n << 33n, label: 'Gérer les événements', description: 'Créer et modifier les événements du serveur.' },
  { key: 'moveMembers', bit: 1n << 24n, label: 'Déplacer les membres', description: 'Déplacer un membre vers un autre salon vocal.' },
  { key: 'muteMembers', bit: 1n << 22n, label: 'Couper le micro', description: 'Couper le micro des autres membres en vocal.' },
  { key: 'deafenMembers', bit: 1n << 23n, label: 'Couper le son', description: 'Couper le son des autres membres en vocal.' },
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
  { key: 'viewChannel', bit: 1n << 10n, label: 'Voir le salon', description: 'Voir le salon et y accéder.', kinds: ['text', 'voice'] },
  { key: 'manageChannel', bit: 1n << 4n, label: 'Gérer le salon', description: 'Modifier le nom, la limite et les réglages du salon.', kinds: ['text', 'voice'] },
  { key: 'managePermissions', bit: 1n << 28n, label: 'Gérer les permissions', description: 'Modifier les permissions et les règles spéciales du salon.', kinds: ['text', 'voice'] },
  { key: 'createInvite', bit: 1n << 0n, label: 'Créer une invitation', description: 'Inviter d’autres membres dans ce salon.', kinds: ['text', 'voice'] },
  { key: 'connect', bit: 1n << 20n, label: 'Se connecter', description: 'Rejoindre le salon vocal.', kinds: ['voice'] },
  { key: 'speak', bit: 1n << 21n, label: 'Parler', description: 'Parler dans le salon vocal.', kinds: ['voice'] },
  { key: 'stream', bit: 1n << 9n, label: 'Partager son écran', description: 'Lancer un partage d’écran ou une vidéo.', kinds: ['voice'] },
  { key: 'prioritySpeaker', bit: 1n << 8n, label: 'Voix prioritaire', description: 'Baisser le son des autres membres quand ce membre parle.', kinds: ['voice'] },
  { key: 'useVad', bit: 1n << 25n, label: 'Détection de voix', description: 'Utiliser la détection automatique de la voix.', kinds: ['voice'] },
  { key: 'muteMembers', bit: 1n << 22n, label: 'Couper le micro', description: 'Rendre un membre muet dans ce salon.', kinds: ['voice'] },
  { key: 'deafenMembers', bit: 1n << 23n, label: 'Couper le son', description: 'Rendre un membre sourd dans ce salon.', kinds: ['voice'] },
  { key: 'moveMembers', bit: 1n << 24n, label: 'Déplacer les membres', description: 'Déplacer un membre vers un autre salon vocal.', kinds: ['voice'] },
  { key: 'sendMessages', bit: 1n << 11n, label: 'Envoyer des messages', description: 'Écrire des messages dans le salon.', kinds: ['text'] },
  { key: 'attachFiles', bit: 1n << 15n, label: 'Joindre des fichiers', description: 'Envoyer des images et des fichiers.', kinds: ['text'] },
  { key: 'embedLinks', bit: 1n << 14n, label: 'Intégrer des liens', description: 'Afficher un aperçu des liens envoyés.', kinds: ['text'] },
  { key: 'readHistory', bit: 1n << 16n, label: 'Voir l’historique', description: 'Lire les anciens messages du salon.', kinds: ['text'] },
  { key: 'addReactions', bit: 1n << 6n, label: 'Ajouter des réactions', description: 'Réagir aux messages avec des emojis.', kinds: ['text'] },
  { key: 'manageMessages', bit: 1n << 13n, label: 'Gérer les messages', description: 'Supprimer les messages des autres membres.', kinds: ['text'] },
  { key: 'mentionEveryone', bit: 1n << 17n, label: 'Mentionner @everyone', description: 'Notifier tous les membres du serveur.', kinds: ['text'] },
];

/** Retourne les permissions utiles pour un type de salon Discord. */
export function channelPermissionDefs(channelType: number): DiscordChannelPermissionDef[] {
  if (channelType === 2 || channelType === 13) return DISCORD_CHANNEL_PERMISSIONS.filter((entry) => entry.kinds.includes('voice'));
  if (channelType === 4) return DISCORD_CHANNEL_PERMISSIONS;
  return DISCORD_CHANNEL_PERMISSIONS.filter((entry) => entry.kinds.includes('text'));
}
