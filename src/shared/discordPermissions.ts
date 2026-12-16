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
