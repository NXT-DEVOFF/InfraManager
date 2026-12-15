import type { CSSProperties } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  Bot,
  Boxes,
  Container,
  Feather,
  Gamepad2,
  Radar,
  Server,
  Terminal,
  Webhook,
} from 'lucide-react';
import type { IntegrationKind } from '../shared/types';

export type FieldType = 'text' | 'url' | 'password' | 'number' | 'select' | 'textarea' | 'toggle';

export interface FieldDef {
  key: string;
  label: string;
  type: FieldType;
  placeholder?: string;
  help?: string;
  required?: boolean;
  secret?: boolean;
  defaultValue?: string | number | boolean;
  options?: { value: string; label: string }[];
  min?: number;
  max?: number;
  rows?: number;
  showIf?: { key: string; equals: string | number | boolean };
}

export interface KindMeta {
  kind: IntegrationKind;
  label: string;
  shortLabel: string;
  categoryId: CategoryId;
  description: string;
  color: string;
  icon: LucideIcon;
  fields: FieldDef[];
  guideTitle: string;
  guideSteps: string[];
  docUrl?: string;
  docLabel?: string;
  testNote?: string;
}

export type CategoryId = 'proxmox' | 'panels' | 'servers' | 'docker' | 'discord' | 'monitors';

export interface CategoryMeta {
  id: CategoryId;
  label: string;
  navLabel: string;
  description: string;
  kinds: IntegrationKind[];
  color: string;
  icon: LucideIcon;
}

const ignoreTlsField: FieldDef = {
  key: 'ignoreTls',
  label: 'Accepter les certificats auto-signés',
  type: 'toggle',
  defaultValue: false,
  help: "À activer si l'équipement utilise un certificat interne ou auto-signé.",
};

export const KIND_LIST: KindMeta[] = [
  {
    kind: 'proxmox',
    label: 'Proxmox VE',
    shortLabel: 'Proxmox',
    categoryId: 'proxmox',
    description: 'Clusters, nœuds, machines virtuelles et conteneurs LXC.',
    color: '#E5484D',
    icon: Server,
    guideTitle: 'Créer un jeton API Proxmox',
    guideSteps: [
      "Connectez-vous à l'interface web Proxmox, puis ouvrez Datacenter › Permissions › API Tokens.",
      'Cliquez sur « Add », choisissez un utilisateur (par exemple root@pam) et nommez le jeton « inframanager ».',
      "Décochez « Privilege Separation » ou attribuez les rôles PVEAdmin et PVEAuditor au jeton.",
      "Copiez l'identifiant (utilisateur@royaume!nom) et le secret affiché une seule fois.",
    ],
    docUrl: 'https://pve.proxmox.com/wiki/Proxmox_VE_API',
    docLabel: "Documentation de l'API Proxmox",
    fields: [
      {
        key: 'url',
        label: "URL de l'interface Proxmox",
        type: 'url',
        placeholder: 'https://192.168.1.10:8006',
        required: true,
        help: "Adresse de l'interface web, sans /api2/json à la fin.",
      },
      {
        key: 'authMode',
        label: "Méthode d'authentification",
        type: 'select',
        defaultValue: 'token',
        options: [
          { value: 'token', label: 'Jeton API (recommandé)' },
          { value: 'password', label: 'Utilisateur et mot de passe' },
        ],
      },
      {
        key: 'tokenId',
        label: 'Identifiant du jeton',
        type: 'text',
        placeholder: 'root@pam!inframanager',
        required: true,
        showIf: { key: 'authMode', equals: 'token' },
        help: "Format : utilisateur@royaume!nom_du_jeton.",
      },
      {
        key: 'tokenSecret',
        label: 'Secret du jeton',
        type: 'password',
        secret: true,
        required: true,
        placeholder: 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx',
        showIf: { key: 'authMode', equals: 'token' },
      },
      {
        key: 'username',
        label: 'Utilisateur',
        type: 'text',
        placeholder: 'root@pam',
        required: true,
        showIf: { key: 'authMode', equals: 'password' },
      },
      {
        key: 'password',
        label: 'Mot de passe',
        type: 'password',
        secret: true,
        required: true,
        showIf: { key: 'authMode', equals: 'password' },
      },
      ignoreTlsField,
    ],
  },
  {
    kind: 'pterodactyl',
    label: 'Pterodactyl',
    shortLabel: 'Pterodactyl',
    categoryId: 'panels',
    description: 'Serveurs de jeux, ressources en direct, console et gestion des nœuds.',
    color: '#B4B4BC',
    icon: Boxes,
    guideTitle: 'Créer vos clés Pterodactyl',
    guideSteps: [
      'Clé client : ouvrez Account › API Credentials et créez une clé. Elle donne accès à vos serveurs, à leur état en direct, à la console et aux actions démarrer/arrêter.',
      "Clé application : ouvrez Admin › Application API et créez une clé avec les droits de lecture sur les serveurs et les nœuds. Elle est facultative et ajoute la vue administrateur.",
      'Renseignez au moins une des deux clés. Pour tout piloter depuis InfraManager, ajoutez les deux.',
    ],
    docUrl: 'https://docs.pterodactyl.io/v1/api',
    docLabel: "Documentation de l'API Pterodactyl",
    fields: [
      {
        key: 'url',
        label: 'URL du panneau',
        type: 'url',
        placeholder: 'https://panel.exemple.com',
        required: true,
      },
      {
        key: 'clientKey',
        label: 'Clé API client',
        type: 'password',
        secret: true,
        placeholder: 'ptlc_...',
        help: 'Pour vos serveurs, la console et les actions. Laisser vide en modification pour conserver la clé actuelle.',
      },
      {
        key: 'appKey',
        label: 'Clé API application (optionnelle)',
        type: 'password',
        secret: true,
        placeholder: 'ptla_...',
        help: 'Pour la liste complète des serveurs et des nœuds.',
      },
      ignoreTlsField,
    ],
  },
  {
    kind: 'calagopus',
    label: 'Calagopus',
    shortLabel: 'Calagopus',
    categoryId: 'panels',
    description: 'Panneau de jeux nouvelle génération : serveurs, ressources et console.',
    color: '#A1A1AA',
    icon: Gamepad2,
    guideTitle: 'Créer une clé API Calagopus',
    guideSteps: [
      'Ouvrez votre compte Calagopus, puis la page API Keys.',
      'Créez une clé nommée « InfraManager » avec les permissions servers.read, control.start, control.stop, control.restart et control.read-console.',
      "Copiez la clé : elle n'est affichée qu'une seule fois.",
    ],
    docUrl: 'https://calagopus.com/docs/panel/features/dashboard/api-keys',
    docLabel: 'Documentation des clés API Calagopus',
    fields: [
      {
        key: 'url',
        label: 'URL du panneau',
        type: 'url',
        placeholder: 'https://panel.exemple.com',
        required: true,
      },
      {
        key: 'apiKey',
        label: 'Clé API',
        type: 'password',
        secret: true,
        required: true,
        placeholder: 'Collez votre clé API Calagopus',
      },
      ignoreTlsField,
    ],
  },
  {
    kind: 'feather',
    label: 'FeatherPanel',
    shortLabel: 'Feather',
    categoryId: 'panels',
    description: 'Serveurs de jeux, ressources, console et actions via l’API FeatherPanel.',
    color: '#C4C4CC',
    icon: Feather,
    guideTitle: 'Créer une clé API FeatherPanel',
    guideSteps: [
      'Ouvrez Account › API keys dans FeatherPanel.',
      'Créez une clé et copiez la clé privée (private key), pas la clé publique.',
      'Vérifiez que votre rôle autorise la lecture des serveurs et le contrôle (démarrage, arrêt, console).',
    ],
    docUrl: 'https://featherpanel.com/docs/api/authentication',
    docLabel: "Documentation de l'API FeatherPanel",
    fields: [
      {
        key: 'url',
        label: 'URL du panneau',
        type: 'url',
        placeholder: 'https://panel.exemple.com',
        required: true,
      },
      {
        key: 'apiKey',
        label: 'Clé API privée',
        type: 'password',
        secret: true,
        required: true,
        placeholder: 'Collez votre clé privée FeatherPanel',
      },
      ignoreTlsField,
    ],
  },
  {
    kind: 'ssh',
    label: 'VPS / Accès SSH',
    shortLabel: 'VPS & SSH',
    categoryId: 'servers',
    description: 'Supervision d’un serveur Linux et terminal SSH interactif.',
    color: '#9A9AA4',
    icon: Terminal,
    guideTitle: 'Préparer l’accès SSH',
    guideSteps: [
      'Utilisez de préférence une clé SSH : ajoutez la clé publique dans ~/.ssh/authorized_keys du serveur.',
      'Collez ici la clé privée complète, y compris les lignes BEGIN et END.',
      'Le compte doit pouvoir lire /proc, lancer df et ouvrir un shell. Un compte non-root fonctionne pour la supervision.',
    ],
    fields: [
      {
        key: 'host',
        label: 'Hôte ou adresse IP',
        type: 'text',
        placeholder: '192.168.1.30 ou vps.exemple.com',
        required: true,
      },
      {
        key: 'port',
        label: 'Port SSH',
        type: 'number',
        defaultValue: 22,
        min: 1,
        max: 65535,
        required: true,
      },
      {
        key: 'username',
        label: 'Utilisateur',
        type: 'text',
        placeholder: 'root',
        required: true,
      },
      {
        key: 'authMode',
        label: "Méthode d'authentification",
        type: 'select',
        defaultValue: 'key',
        options: [
          { value: 'key', label: 'Clé privée (recommandé)' },
          { value: 'password', label: 'Mot de passe' },
        ],
      },
      {
        key: 'privateKey',
        label: 'Clé privée',
        type: 'textarea',
        secret: true,
        rows: 5,
        required: true,
        placeholder: '-----BEGIN OPENSSH PRIVATE KEY-----',
        showIf: { key: 'authMode', equals: 'key' },
      },
      {
        key: 'passphrase',
        label: 'Phrase secrète de la clé (optionnelle)',
        type: 'password',
        secret: true,
        showIf: { key: 'authMode', equals: 'key' },
      },
      {
        key: 'password',
        label: 'Mot de passe',
        type: 'password',
        secret: true,
        required: true,
        showIf: { key: 'authMode', equals: 'password' },
      },
    ],
  },
  {
    kind: 'docker',
    label: 'Docker Engine',
    shortLabel: 'Docker',
    categoryId: 'docker',
    description: 'Conteneurs, images, journaux et actions de redémarrage à distance.',
    color: '#A8A8B2',
    icon: Container,
    guideTitle: 'Exposer l’API Docker',
    guideSteps: [
      "Sur l'hôte Docker, l'API doit écouter sur le réseau : ajoutez -H tcp://0.0.0.0:2375 (HTTP) ou 2376 (HTTPS) à la commande dockerd, ou configurez l'accès distant via systemd.",
      "N'exposez jamais le port 2375 sur Internet : utilisez un VPN, un pare-feu ou un reverse proxy avec TLS.",
      'Renseignez ensuite http://hôte:2375 ou https://hôte:2376.',
    ],
    docUrl: 'https://docs.docker.com/engine/daemon/remote-access/',
    docLabel: "Documentation de l'accès distant Docker",
    fields: [
      {
        key: 'url',
        label: "URL de l'API Docker",
        type: 'url',
        placeholder: 'http://192.168.1.20:2375',
        required: true,
        help: 'Utilisez https:// et le port 2376 si le démon est protégé par TLS.',
      },
      ignoreTlsField,
    ],
  },
  {
    kind: 'discord_bot',
    label: 'Bot Discord',
    shortLabel: 'Bot Discord',
    categoryId: 'discord',
    description: 'Identité du bot, serveurs rejoints et lien d’invitation.',
    color: '#B0B0BA',
    icon: Bot,
    guideTitle: 'Récupérer le jeton du bot',
    guideSteps: [
      'Ouvrez le Discord Developer Portal, sélectionnez votre application puis l’onglet Bot.',
      'Cliquez sur « Reset Token » et copiez le jeton. Il n’est affiché qu’une seule fois.',
      "Invitez le bot sur un serveur avec le lien fourni dans InfraManager, puis actualisez.",
    ],
    docUrl: 'https://discord.com/developers/applications',
    docLabel: 'Discord Developer Portal',
    fields: [
      {
        key: 'token',
        label: 'Jeton du bot',
        type: 'password',
        secret: true,
        required: true,
        placeholder: 'Collez le jeton du bot',
        help: 'Le jeton reste chiffré sur ce PC et n’est envoyé qu’à api.discord.com.',
      },
    ],
  },
  {
    kind: 'discord_webhook',
    label: 'Webhook Discord',
    shortLabel: 'Webhook',
    categoryId: 'discord',
    description: 'Canal de notification pour envoyer des messages de test ou d’alerte.',
    color: '#A8A8B2',
    icon: Webhook,
    guideTitle: 'Créer un webhook Discord',
    guideSteps: [
      'Dans Discord, ouvrez les paramètres du salon textuel › Intégrations › Webhooks.',
      'Créez un webhook nommé « InfraManager » et copiez son URL.',
      "L'URL contient un secret : elle est chiffrée localement et jamais journalisée.",
    ],
    docUrl: 'https://support.discord.com/hc/fr/articles/228383668',
    docLabel: 'Guide des webhooks Discord',
    testNote: 'Le test de connexion vérifie le webhook sans envoyer de message.',
    fields: [
      {
        key: 'webhookUrl',
        label: 'URL du webhook',
        type: 'password',
        secret: true,
        required: true,
        placeholder: 'https://discord.com/api/webhooks/...',
      },
    ],
  },
  {
    kind: 'http_monitor',
    label: 'Site ou API HTTP',
    shortLabel: 'Supervision HTTP',
    categoryId: 'monitors',
    description: 'Disponibilité, code de réponse, latence et présence d’un mot-clé.',
    color: '#C8C8CE',
    icon: Radar,
    guideTitle: 'Surveiller un service HTTP',
    guideSteps: [
      "Indiquez l'URL complète du service à vérifier (page web, API, panneau).",
      'Laissez le code attendu vide pour accepter toute réponse 2xx ou 3xx.',
      'Ajoutez un mot-clé pour vérifier que la page contient bien le texte attendu.',
    ],
    fields: [
      {
        key: 'url',
        label: 'URL à vérifier',
        type: 'url',
        placeholder: 'https://exemple.com/health',
        required: true,
      },
      {
        key: 'method',
        label: 'Méthode HTTP',
        type: 'select',
        defaultValue: 'GET',
        options: [
          { value: 'GET', label: 'GET' },
          { value: 'HEAD', label: 'HEAD' },
        ],
      },
      {
        key: 'expectedStatus',
        label: 'Code HTTP attendu (optionnel)',
        type: 'number',
        placeholder: '200',
        min: 100,
        max: 599,
        help: 'Laisser vide pour accepter toute réponse 2xx ou 3xx.',
      },
      {
        key: 'keyword',
        label: 'Mot-clé attendu (optionnel)',
        type: 'text',
        placeholder: 'ok',
        help: 'Recherche insensible à la casse dans les 2 premiers Mo de la réponse.',
      },
      ignoreTlsField,
    ],
  },
];

export const KIND_META: Record<IntegrationKind, KindMeta> = Object.fromEntries(
  KIND_LIST.map((meta) => [meta.kind, meta]),
) as Record<IntegrationKind, KindMeta>;

export const CATEGORY_LIST: CategoryMeta[] = [
  {
    id: 'proxmox',
    label: 'Proxmox',
    navLabel: 'Proxmox',
    description: 'Pilotez vos nœuds Proxmox, vos machines virtuelles et vos conteneurs LXC.',
    kinds: ['proxmox'],
    color: '#E5484D',
    icon: Server,
  },
  {
    id: 'panels',
    label: 'Panneaux de jeux',
    navLabel: 'Panneaux de jeux',
    description: 'Gérez vos serveurs de jeux sur Pterodactyl, Calagopus et FeatherPanel.',
    kinds: ['pterodactyl', 'calagopus', 'feather'],
    color: '#B4B4BC',
    icon: Boxes,
  },
  {
    id: 'servers',
    label: 'VPS & accès SSH',
    navLabel: 'VPS & SSH',
    description: 'Supervisez vos serveurs Linux et ouvrez un terminal SSH sécurisé.',
    kinds: ['ssh'],
    color: '#9A9AA4',
    icon: Terminal,
  },
  {
    id: 'docker',
    label: 'Docker',
    navLabel: 'Docker',
    description: 'Suivez vos conteneurs, consultez leurs journaux et redémarrez-les.',
    kinds: ['docker'],
    color: '#A8A8B2',
    icon: Container,
  },
  {
    id: 'discord',
    label: 'Bots & Discord',
    navLabel: 'Bots & Discord',
    description: 'Gardez un œil sur vos bots Discord et envoyez des notifications par webhook.',
    kinds: ['discord_bot', 'discord_webhook'],
    color: '#B0B0BA',
    icon: Bot,
  },
  {
    id: 'monitors',
    label: 'Supervision HTTP',
    navLabel: 'Supervision HTTP',
    description: 'Vérifiez la disponibilité et la latence de vos sites et API.',
    kinds: ['http_monitor'],
    color: '#C8C8CE',
    icon: Radar,
  },
];

export const CATEGORY_META: Record<CategoryId, CategoryMeta> = Object.fromEntries(
  CATEGORY_LIST.map((category) => [category.id, category]),
) as Record<CategoryId, CategoryMeta>;

export function kindStyle(color: string): CSSProperties {
  return { '--kind-color': color } as CSSProperties;
}

export function needsTlsLabel(kind: IntegrationKind): boolean {
  return KIND_META[kind].fields.some((field) => field.key === 'ignoreTls');
}
