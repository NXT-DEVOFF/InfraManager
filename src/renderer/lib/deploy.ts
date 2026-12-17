import type { LucideIcon } from 'lucide-react';
import { Boxes, Container, Feather, Monitor } from 'lucide-react';
import type { DeployKind, IntegrationKind } from '../../shared/types';

export interface DeployTargetMeta {
  kind: DeployKind;
  label: string;
  shortLabel: string;
  description: string;
  icon: LucideIcon;
  color: string;
  integrationKind: IntegrationKind;
  requirement: string;
}

export const DEPLOY_TARGETS: DeployTargetMeta[] = [
  {
    kind: 'proxmox_vm',
    label: 'Machine virtuelle Proxmox',
    shortLabel: 'VM Proxmox',
    description: 'Créez une VM QEMU avec son disque, une image ISO, son réseau et le démarrage automatique.',
    icon: Monitor,
    color: '#E5484D',
    integrationKind: 'proxmox',
    requirement: 'Jeton Proxmox avec le rôle PVEAdmin.',
  },
  {
    kind: 'proxmox_lxc',
    label: 'Conteneur LXC Proxmox',
    shortLabel: 'Conteneur LXC',
    description: 'Déployez un conteneur léger depuis un modèle vztmpl, avec ses cœurs, sa mémoire et son disque.',
    icon: Container,
    color: '#E5484D',
    integrationKind: 'proxmox',
    requirement: 'Jeton Proxmox avec le rôle PVEAdmin.',
  },
  {
    kind: 'pterodactyl_server',
    label: 'Serveur de jeux Pterodactyl',
    shortLabel: 'Serveur Pterodactyl',
    description: 'Créez un serveur depuis un œuf (egg), avec son propriétaire, son allocation et ses limites.',
    icon: Boxes,
    color: '#B4B4BC',
    integrationKind: 'pterodactyl',
    requirement: 'Clé API application (ptla_) avec les droits serveurs.',
  },
  {
    kind: 'feather_server',
    label: 'Serveur de jeux FeatherPanel',
    shortLabel: 'Serveur FeatherPanel',
    description: 'Créez un serveur depuis un sort (spell) et un royaume, avec ses variables et son allocation.',
    icon: Feather,
    color: '#C4C4CC',
    integrationKind: 'feather',
    requirement: 'Clé API d’un compte administrateur (admin.servers.create).',
  },
];

export const DEPLOY_TARGET_MAP: Record<DeployKind, DeployTargetMeta> = Object.fromEntries(
  DEPLOY_TARGETS.map((target) => [target.kind, target]),
) as Record<DeployKind, DeployTargetMeta>;

export function isDeployActivity(message: string): boolean {
  return /^(VM|Conteneur|Serveur) «/.test(message);
}
