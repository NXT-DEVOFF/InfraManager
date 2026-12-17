import type {
  DeployChoice,
  DeployEgg,
  DeployEggVariable,
  DeployKind,
  DeployOptions,
  DeployRequest,
  DeployResult,
  DeploySelection,
  IntegrationRecord,
  ProxmoxSnapshot,
} from '../shared/types';
import { asRecord, mapLimit, safeNumber, safeString } from './http';
import { dataArray, paginationPages } from './adapters/panelShared';
import { proxmoxForm, proxmoxRequest } from './adapters/proxmox';
import { pterodactylRequest } from './adapters/pterodactyl';
import { featherRequest } from './adapters/feather';

const DEPLOY_KINDS: DeployKind[] = ['proxmox_vm', 'proxmox_lxc', 'pterodactyl_server', 'feather_server'];

export function isDeployKind(value: unknown): value is DeployKind {
  return typeof value === 'string' && (DEPLOY_KINDS as string[]).includes(value);
}

const NODE_RE = /^[A-Za-z0-9._-]{1,64}$/;
const VOLID_RE = /^[A-Za-z0-9._:/-]{1,200}$/;
const BRIDGE_RE = /^[A-Za-z0-9._-]{1,32}$/;
const SNAP_RE = /^[A-Za-z0-9_-]{1,40}$/;
const OSTYPES = ['l26', 'l24', 'l22', 'win11', 'win10', 'win8', 'win7', 'w2k8', 'wvista', 'wxp', 'solaris', 'other'];

function assertIntegrationKind(integration: IntegrationRecord, kind: DeployKind): void {
  const expected = kind === 'proxmox_vm' || kind === 'proxmox_lxc' ? 'proxmox' : kind === 'pterodactyl_server' ? 'pterodactyl' : 'feather';
  if (integration.kind === expected) return;
  const label = expected === 'proxmox' ? 'un cluster Proxmox' : expected === 'pterodactyl' ? 'un panneau Pterodactyl' : 'un panneau FeatherPanel';
  throw new Error(`Cette intégration n’est pas ${label}.`);
}

function cleanName(value: unknown): string {
  const name = String(value ?? '').trim();
  if (!name) throw new Error('Le nom est requis.');
  if (name.length > 80) throw new Error('Le nom ne doit pas dépasser 80 caractères.');
  if (/[\u0000-\u001f\u007f]/.test(name)) throw new Error('Le nom contient des caractères interdits.');
  return name;
}

/** Proxmox accepte un nom d’hôte DNS : minuscules, chiffres et tirets. */
function hostnameFrom(name: string, fallback: string): string {
  const slug = name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 63);
  return slug || fallback;
}

function intIn(value: unknown, label: string, min: number, max: number): number {
  const parsed = typeof value === 'number' ? value : Number(String(value ?? '').trim());
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed)) throw new Error(`${label} doit être un nombre entier.`);
  if (parsed < min || parsed > max) throw new Error(`${label} doit être compris entre ${min} et ${max}.`);
  return parsed;
}

function token(value: unknown, label: string, pattern: RegExp): string {
  const text = String(value ?? '').trim();
  if (!text) throw new Error(`${label} est requis.`);
  if (!pattern.test(text)) throw new Error(`${label} contient des caractères non autorisés.`);
  return text;
}

function optionalToken(value: unknown, label: string, pattern: RegExp): string | undefined {
  const text = String(value ?? '').trim();
  if (!text) return undefined;
  if (!pattern.test(text)) throw new Error(`${label} contient des caractères non autorisés.`);
  return text;
}

function vlanSuffix(raw: unknown): string {
  if (raw === undefined || raw === null || raw === '') return '';
  const vlan = intIn(raw, 'VLAN', 1, 4094);
  return `,tag=${vlan}`;
}

function listOf(payload: unknown, key: string): Record<string, unknown>[] {
  const record = asRecord(payload);
  const list = record[key];
  if (Array.isArray(list)) return list.map((entry) => asRecord(entry));
  if (Array.isArray(payload)) return payload.map((entry) => asRecord(entry));
  return [];
}

/* ------------------------------------------------------------------ */
/* Options de déploiement                                              */
/* ------------------------------------------------------------------ */

async function proxmoxOptions(integration: IntegrationRecord, kind: DeployKind, selection: DeploySelection): Promise<DeployOptions> {
  const notes: string[] = [];
  const nodesRaw = await proxmoxRequest<unknown[]>(integration, '/nodes');
  const nodes: DeployChoice[] = [];
  const online = new Set<string>();
  for (const entry of Array.isArray(nodesRaw) ? nodesRaw : []) {
    const node = asRecord(entry);
    const name = safeString(node.node);
    if (!name) continue;
    const status = safeString(node.status);
    if (status === 'online') online.add(name);
    nodes.push({ value: name, label: name, hint: status === 'online' ? 'En ligne' : status || undefined });
  }
  const node =
    selection.node && nodes.some((entry) => entry.value === selection.node)
      ? selection.node
      : (nodes.find((entry) => online.has(entry.value))?.value ?? nodes[0]?.value);

  let vmid: number | undefined;
  try {
    const next = await proxmoxRequest<string | number>(integration, '/cluster/nextid');
    vmid = safeNumber(next);
  } catch {
    notes.push('Prochain VMID indisponible : saisissez-le manuellement.');
  }

  const storages: DeployChoice[] = [];
  const isos: DeployChoice[] = [];
  const templates: DeployChoice[] = [];
  const bridges: DeployChoice[] = [];

  if (node) {
    const encodedNode = encodeURIComponent(node);
    const storageRaw = await proxmoxRequest<unknown[]>(integration, `/nodes/${encodedNode}/storage`);
    const storageList = (Array.isArray(storageRaw) ? storageRaw : []).map((entry) => asRecord(entry));
    const wantedContent = kind === 'proxmox_vm' ? 'images' : 'rootdir';
    for (const storage of storageList) {
      const storageName = safeString(storage.storage);
      if (!storageName) continue;
      const content = safeString(storage.content).split(',').map((item) => item.trim());
      const active = storage.active !== false && storage.active !== 0;
      if (content.includes(wantedContent) && active) {
        const freeGb = safeNumber(storage.avail);
        storages.push({
          value: storageName,
          label: storageName,
          hint: [safeString(storage.type), freeGb !== undefined ? `${Math.round(freeGb / 1024 / 1024 / 1024)} Go libres` : ''].filter(Boolean).join(' · '),
        });
      }
    }

    const contentKind = kind === 'proxmox_vm' ? 'iso' : 'vztmpl';
    const contentStorages = storageList.filter((storage) => safeString(storage.content).split(',').includes(contentKind));
    for (const storage of contentStorages) {
      const storageName = safeString(storage.storage);
      if (!storageName) continue;
      try {
        const content = await proxmoxRequest<unknown[]>(
          integration,
          `/nodes/${encodedNode}/storage/${encodeURIComponent(storageName)}/content?content=${contentKind}`,
        );
        for (const item of Array.isArray(content) ? content : []) {
          const record = asRecord(item);
          const volid = safeString(record.volid);
          if (!volid) continue;
          const choice: DeployChoice = {
            value: volid,
            label: volid.split('/').pop() ?? volid,
            hint: storageName,
          };
          if (kind === 'proxmox_vm') isos.push(choice);
          else templates.push(choice);
        }
      } catch {
        notes.push(`Contenu de « ${storageName} » illisible. Vérifiez les droits du jeton.`);
      }
    }

    try {
      const network = await proxmoxRequest<unknown[]>(integration, `/nodes/${encodedNode}/network`);
      for (const entry of Array.isArray(network) ? network : []) {
        const iface = asRecord(entry);
        if (safeString(iface.type) !== 'bridge') continue;
        const name = safeString(iface.iface);
        if (!name) continue;
        bridges.push({ value: name, label: name, hint: safeString(iface.address) || undefined });
      }
    } catch {
      notes.push('Liste des ponts réseau indisponible : vmbr0 est proposé par défaut.');
    }
  }

  if (storages.length === 0) {
    notes.push(
      kind === 'proxmox_vm'
        ? 'Aucun stockage actif de type « images ». Ajoutez-en un dans Proxmox (Datacenter › Stockage).'
        : 'Aucun stockage actif de type « rootdir ». Ajoutez-en un dans Proxmox (Datacenter › Stockage).',
    );
  }
  if (kind === 'proxmox_vm' && isos.length === 0) notes.push('Aucune image ISO trouvée. La VM sera créée sans média d’installation.');
  if (kind === 'proxmox_lxc' && templates.length === 0) notes.push('Aucun modèle de conteneur (vztmpl) trouvé. Téléchargez-en un dans Proxmox.');
  if (!bridges.some((entry) => entry.value === 'vmbr0')) bridges.unshift({ value: 'vmbr0', label: 'vmbr0' });

  return {
    kind,
    integrationId: integration.id,
    integrationName: integration.name,
    nodes,
    storages,
    isos,
    templates,
    bridges,
    eggs: [],
    users: [],
    allocations: [],
    defaults: {
      vmid,
      memoryMb: kind === 'proxmox_vm' ? 2048 : 1024,
      cores: 2,
      diskGb: kind === 'proxmox_vm' ? 20 : 8,
      bridge: bridges[0]?.value ?? 'vmbr0',
    },
    notes,
  };
}

async function pterodactylList(integration: IntegrationRecord, path: string): Promise<Record<string, unknown>[]> {
  const items: Record<string, unknown>[] = [];
  let page = 1;
  let totalPages = 1;
  do {
    const separator = path.includes('?') ? '&' : '?';
    const payload = await pterodactylRequest<unknown>(integration, 'application', `${path}${separator}per_page=100&page=${page}`);
    items.push(...dataArray(payload).map((entry) => asRecord(entry)));
    totalPages = paginationPages(payload);
    page += 1;
  } while (page <= totalPages);
  return items;
}

async function pterodactylOptions(integration: IntegrationRecord, kind: DeployKind, selection: DeploySelection): Promise<DeployOptions> {
  const notes: string[] = [];
  const nodes: DeployChoice[] = (await pterodactylList(integration, '/nodes'))
    .map((entry) => asRecord(entry.attributes))
    .filter((attributes) => attributes.id !== undefined)
    .map((attributes) => ({
      value: String(attributes.id),
      label: safeString(attributes.name) || `Nœud ${attributes.id}`,
      hint: safeString(attributes.fqdn) || undefined,
    }));

  const users: DeployChoice[] = (await pterodactylList(integration, '/users'))
    .map((entry) => asRecord(entry.attributes))
    .filter((attributes) => attributes.id !== undefined)
    .map((attributes) => ({
      value: String(attributes.id),
      label: safeString(attributes.username) || `Utilisateur ${attributes.id}`,
      hint: safeString(attributes.email) || undefined,
    }));

  const nests = (await pterodactylList(integration, '/nests'))
    .map((entry) => asRecord(entry.attributes))
    .filter((attributes) => attributes.id !== undefined)
    .map((attributes) => ({ id: String(attributes.id), name: safeString(attributes.name) || `Nid ${attributes.id}` }));

  const eggs: DeployEgg[] = [];
  await mapLimit(nests, 4, async (nest) => {
    try {
      const eggsEntries = await pterodactylList(integration, `/nests/${encodeURIComponent(nest.id)}/eggs?include=variables`);
      for (const entry of eggsEntries) {
        const attributes = asRecord(entry.attributes);
        if (attributes.id === undefined) continue;
        const relationships = asRecord(attributes.relationships);
        const variables: DeployEggVariable[] = dataArray(relationships.variables)
          .map((item) => asRecord(asRecord(item).attributes))
          .filter((variable) => safeString(variable.env_variable))
          .map((variable) => ({
            env: safeString(variable.env_variable),
            label: safeString(variable.name) || safeString(variable.env_variable),
            defaultValue: safeString(variable.default_value),
            required: variable.required === true,
          }));
        eggs.push({
          id: String(attributes.id),
          name: safeString(attributes.name) || `Egg ${attributes.id}`,
          group: nest.name,
          image: safeString(attributes.docker_image),
          startup: safeString(attributes.startup),
          variables,
        });
      }
    } catch {
      notes.push(`Les œufs du nid « ${nest.name} » n’ont pas pu être lus.`);
    }
  });
  eggs.sort((a, b) => a.group.localeCompare(b.group, 'fr') || a.name.localeCompare(b.name, 'fr'));

  const node = selection.node && nodes.some((entry) => entry.value === selection.node) ? selection.node : nodes[0]?.value;
  const allocations: DeployChoice[] = [];
  if (node) {
    try {
      const allocationEntries = await pterodactylList(integration, `/nodes/${encodeURIComponent(node)}/allocations`);
      for (const entry of allocationEntries) {
        const attributes = asRecord(entry.attributes);
        if (attributes.id === undefined || attributes.assigned === true) continue;
        allocations.push({
          value: String(attributes.id),
          label: `${safeString(attributes.ip)}:${safeString(attributes.port)}`,
          hint: safeString(attributes.ip_alias) || undefined,
        });
      }
    } catch {
      notes.push('Les allocations de ce nœud n’ont pas pu être lues.');
    }
  }
  if (allocations.length === 0) notes.push('Aucune allocation libre sur ce nœud. Créez une allocation dans Pterodactyl avant de déployer.');
  if (eggs.length === 0) notes.push('Aucun œuf (egg) installé sur ce panneau.');
  if (users.length === 0) notes.push('Aucun utilisateur trouvé. Créez un compte propriétaire dans Pterodactyl.');

  return {
    kind,
    integrationId: integration.id,
    integrationName: integration.name,
    nodes,
    storages: [],
    isos: [],
    templates: [],
    bridges: [],
    eggs,
    users,
    allocations,
    defaults: { memoryMb: 2048, cores: 2, diskGb: 10 },
    notes,
  };
}

async function featherOptions(integration: IntegrationRecord, kind: DeployKind, selection: DeploySelection): Promise<DeployOptions> {
  const notes: string[] = [];
  const nodesData = await featherRequest<unknown>(integration, '/api/admin/nodes?limit=100');
  const nodes: DeployChoice[] = listOf(nodesData, 'nodes')
    .filter((node) => node.id !== undefined)
    .map((node) => ({
      value: String(node.id),
      label: safeString(node.name) || `Nœud ${node.id}`,
      hint: safeString(node.fqdn) || undefined,
    }));

  const usersData = await featherRequest<unknown>(integration, '/api/admin/users?limit=100');
  const users: DeployChoice[] = listOf(usersData, 'users')
    .filter((user) => user.id !== undefined)
    .map((user) => ({
      value: String(user.id),
      label: safeString(user.username) || `Utilisateur ${user.id}`,
      hint: safeString(user.email) || undefined,
    }));

  const realmsData = await featherRequest<unknown>(integration, '/api/admin/realms?limit=100');
  const realms = listOf(realmsData, 'realms').filter((realm) => realm.id !== undefined);
  const realmNames = new Map(realms.map((realm) => [String(realm.id), safeString(realm.name) || `Royaume ${realm.id}`]));

  const spellsData = await featherRequest<unknown>(integration, '/api/admin/spells?limit=100');
  const eggs: DeployEgg[] = listOf(spellsData, 'spells')
    .filter((spell) => spell.id !== undefined)
    .map((spell) => {
      const realmId = safeString(spell.realms_id) || safeString(spell.realm_id) || (asRecord(spell.realm).id !== undefined ? String(asRecord(spell.realm).id) : '');
      return {
        id: String(spell.id),
        name: safeString(spell.name) || `Sort ${spell.id}`,
        group: realmNames.get(realmId) ?? 'Royaume inconnu',
        realmId: realmId || undefined,
        image: safeString(spell.docker_image) || safeString(spell.image),
        startup: safeString(spell.startup) || safeString(spell.startup_command),
        variables: [],
      };
    });
  eggs.sort((a, b) => a.group.localeCompare(b.group, 'fr') || a.name.localeCompare(b.name, 'fr'));

  const targetEggId = selection.eggId || eggs[0]?.id;
  if (targetEggId) {
    const selected = eggs.find((egg) => egg.id === targetEggId);
    if (selected) {
      try {
        const variablesData = await featherRequest<unknown>(
          integration,
          `/api/admin/spells/${encodeURIComponent(targetEggId)}/variables`,
        );
        const record = asRecord(variablesData);
        const list = Array.isArray(variablesData)
          ? variablesData
          : Array.isArray(record.variables)
            ? record.variables
            : Array.isArray(record.spell_variables)
              ? record.spell_variables
              : [];
        selected.variables = list
          .map((item) => asRecord(item))
          .filter((variable) => safeString(variable.env_variable))
          .map((variable) => {
            const rules = safeString(variable.rules);
            return {
              env: safeString(variable.env_variable),
              label: safeString(variable.name) || safeString(variable.env_variable),
              defaultValue: safeString(variable.default_value),
              required: variable.required === true || /\brequired\b/.test(rules),
            };
          });
      } catch {
        notes.push('Les variables de ce sort n’ont pas pu être lues. Le panneau appliquera ses valeurs par défaut.');
      }
    }
  }

  const node = selection.node && nodes.some((entry) => entry.value === selection.node) ? selection.node : nodes[0]?.value;
  const allocations: DeployChoice[] = [];
  if (node) {
    try {
      for (let page = 1; page <= 5; page += 1) {
        const allocationsData = await featherRequest<unknown>(
          integration,
          `/api/admin/allocations/available?node_id=${encodeURIComponent(node)}&limit=100&page=${page}`,
        );
        for (const allocation of listOf(allocationsData, 'allocations')) {
          if (allocation.id === undefined) continue;
          const host = safeString(allocation.ip_alias) || safeString(allocation.ip);
          allocations.push({
            value: String(allocation.id),
            label: `${host}:${safeString(allocation.port)}`,
            hint: safeString(allocation.ip_alias) ? safeString(allocation.ip) : undefined,
          });
        }
        const pagination = asRecord(asRecord(allocationsData).pagination);
        const pages = safeNumber(pagination.total_pages) ?? safeNumber(pagination.last_page) ?? 1;
        if (page >= pages) break;
      }
    } catch {
      notes.push('Les allocations libres de ce nœud n’ont pas pu être lues.');
    }
  }
  if (allocations.length === 0) notes.push('Aucune allocation libre sur ce nœud. Créez une allocation dans FeatherPanel.');
  if (eggs.length === 0) notes.push('Aucun sort (spell) installé sur ce panneau.');
  if (users.length === 0) notes.push('Aucun utilisateur trouvé. Créez un compte propriétaire dans FeatherPanel.');

  return {
    kind,
    integrationId: integration.id,
    integrationName: integration.name,
    nodes,
    storages: [],
    isos: [],
    templates: [],
    bridges: [],
    eggs,
    users,
    allocations,
    defaults: { memoryMb: 2048, cores: 2, diskGb: 10 },
    notes,
  };
}

export async function getDeployOptions(
  integration: IntegrationRecord,
  kind: DeployKind,
  selection: DeploySelection = {},
): Promise<DeployOptions> {
  assertIntegrationKind(integration, kind);
  if (kind === 'proxmox_vm' || kind === 'proxmox_lxc') return proxmoxOptions(integration, kind, selection);
  if (kind === 'pterodactyl_server') return pterodactylOptions(integration, kind, selection);
  return featherOptions(integration, kind, selection);
}

/* ------------------------------------------------------------------ */
/* Création                                                            */
/* ------------------------------------------------------------------ */

async function createProxmoxVm(integration: IntegrationRecord, request: DeployRequest): Promise<DeployResult> {
  const node = token(request.node, 'Nœud Proxmox', NODE_RE);
  const vmid = intIn(request.vmid, 'VMID', 100, 999_999_999);
  const name = cleanName(request.name);
  const guestName = hostnameFrom(name, `vm-${vmid}`);
  const cores = intIn(request.cores, 'Cœurs', 1, 128);
  const memory = intIn(request.memoryMb, 'Mémoire', 256, 1_048_576);
  const disk = intIn(request.diskGb, 'Disque', 1, 16_384);
  const storage = token(request.storage, 'Stockage', VOLID_RE);
  const bridge = token(request.bridge ?? 'vmbr0', 'Pont réseau', BRIDGE_RE);
  const iso = optionalToken(request.iso, 'Image ISO', VOLID_RE);
  const vlan = vlanSuffix(request.vlan);
  const ostype = String(request.ostype ?? 'l26').trim();
  if (!OSTYPES.includes(ostype)) throw new Error('Type de système invalide.');

  const form: Record<string, string> = {
    vmid: String(vmid),
    name: guestName,
    cores: String(cores),
    sockets: '1',
    memory: String(memory),
    scsihw: 'virtio-scsi-pci',
    scsi0: `${storage}:${disk}`,
    net0: `virtio,bridge=${bridge}${vlan}`,
    ostype,
    agent: '1',
    onboot: '0',
  };
  if (iso) {
    form.ide2 = `${iso},media=cdrom`;
    form.boot = 'order=ide2;scsi0';
  }

  await proxmoxForm(integration, `/nodes/${encodeURIComponent(node)}/qemu`, form);
  let detail = 'La machine virtuelle reste arrêtée.';
  if (request.start) {
    try {
      await proxmoxForm(integration, `/nodes/${encodeURIComponent(node)}/qemu/${vmid}/status/start`, {});
      detail = 'Démarrage demandé.';
    } catch (error) {
      // La VM existe déjà : on le signale clairement pour éviter un second essai avec le même VMID.
      const reason = (error instanceof Error && error.message ? error.message : 'erreur inconnue').replace(/\.\s*$/, '');
      detail = `La VM est créée, mais le démarrage a échoué : ${reason}. Vous pouvez la démarrer depuis Proxmox.`;
    }
  }
  return { message: `VM « ${name} » créée sur ${node} (VMID ${vmid}).`, detail };
}

async function createProxmoxLxc(integration: IntegrationRecord, request: DeployRequest): Promise<DeployResult> {
  const node = token(request.node, 'Nœud Proxmox', NODE_RE);
  const vmid = intIn(request.vmid, 'VMID', 100, 999_999_999);
  const name = cleanName(request.name);
  const hostname = hostnameFrom(name, `ct-${vmid}`);
  const cores = intIn(request.cores, 'Cœurs', 1, 128);
  const memory = intIn(request.memoryMb, 'Mémoire', 128, 1_048_576);
  const disk = intIn(request.diskGb, 'Disque', 1, 16_384);
  const storage = token(request.storage, 'Stockage', VOLID_RE);
  const template = token(request.template, 'Modèle de conteneur', VOLID_RE);
  const bridge = token(request.bridge ?? 'vmbr0', 'Pont réseau', BRIDGE_RE);
  const vlan = vlanSuffix(request.vlan);
  const password = String(request.password ?? '').trim();
  if (password.length > 128) throw new Error('Le mot de passe ne doit pas dépasser 128 caractères.');

  const form: Record<string, string> = {
    vmid: String(vmid),
    hostname,
    cores: String(cores),
    memory: String(memory),
    swap: '512',
    rootfs: `${storage}:${disk}`,
    ostemplate: template,
    net0: `name=eth0,bridge=${bridge}${vlan},ip=dhcp`,
    unprivileged: '1',
    features: 'nesting=1',
    onboot: '0',
  };
  if (password) form.password = password;

  await proxmoxForm(integration, `/nodes/${encodeURIComponent(node)}/lxc`, form);
  let detail = 'Le conteneur reste arrêté.';
  if (request.start) {
    try {
      await proxmoxForm(integration, `/nodes/${encodeURIComponent(node)}/lxc/${vmid}/status/start`, {});
      detail = 'Démarrage demandé.';
    } catch (error) {
      // Le conteneur existe déjà : on le signale clairement pour éviter un second essai avec le même VMID.
      const reason = (error instanceof Error && error.message ? error.message : 'erreur inconnue').replace(/\.\s*$/, '');
      detail = `Le conteneur est créé, mais le démarrage a échoué : ${reason}. Vous pouvez le démarrer depuis Proxmox.`;
    }
  }
  return { message: `Conteneur « ${name} » créé sur ${node} (VMID ${vmid}).`, detail };
}

async function createPterodactylServer(integration: IntegrationRecord, request: DeployRequest): Promise<DeployResult> {
  const name = cleanName(request.name);
  const userId = intIn(request.userId, 'Utilisateur', 1, 999_999_999);
  const eggId = intIn(request.eggId, 'Œuf (egg)', 1, 999_999_999);
  const allocationId = intIn(request.allocationId, 'Allocation', 1, 999_999_999);
  const memory = intIn(request.memoryMb, 'Mémoire', 128, 1_048_576);
  const disk = intIn(request.diskGb, 'Disque', 1, 16_384) * 1024;
  const cpu = intIn(request.cpuPercent, 'Limite CPU', 0, 6400);
  const databases = intIn(request.databases ?? 0, 'Bases de données', 0, 100);
  const backups = intIn(request.backups ?? 0, 'Sauvegardes', 0, 100);
  const image = String(request.dockerImage ?? '').trim();
  const startup = String(request.startup ?? '').trim();
  if (!image) throw new Error('L’image Docker est requise.');
  if (!startup) throw new Error('La commande de démarrage est requise.');
  if (image.length > 255) throw new Error('L’image Docker est trop longue.');
  if (startup.length > 4096) throw new Error('La commande de démarrage est trop longue.');

  const environment: Record<string, string> = {};
  for (const [key, value] of Object.entries(request.environment ?? {})) {
    if (!/^[A-Za-z0-9_]{1,80}$/.test(key)) continue;
    environment[key] = String(value).slice(0, 4096);
  }

  const payload = await pterodactylRequest<unknown>(integration, 'application', '/servers', {
    method: 'POST',
    json: {
      name,
      user: userId,
      egg: eggId,
      docker_image: image,
      startup,
      environment,
      limits: { memory, swap: 0, disk, io: 500, cpu },
      feature_limits: { databases, backups, allocations: 0 },
      allocation: { default: allocationId },
      start_on_completion: request.start === true,
    },
  });
  const attributes = asRecord(asRecord(payload).attributes);
  const identifier = safeString(attributes.identifier) || safeString(attributes.uuid);
  return {
    message: `Serveur « ${name} » créé sur Pterodactyl.`,
    detail: identifier ? `Identifiant : ${identifier}. L’installation démarre sur le nœud.` : 'L’installation démarre sur le nœud.',
  };
}

async function createFeatherServer(integration: IntegrationRecord, request: DeployRequest): Promise<DeployResult> {
  const name = cleanName(request.name);
  const nodeId = intIn(request.node, 'Nœud', 1, 999_999_999);
  const ownerId = intIn(request.userId, 'Utilisateur', 1, 999_999_999);
  const spellId = intIn(request.eggId, 'Sort (spell)', 1, 999_999_999);
  const realmId = intIn(request.realmId, 'Royaume', 1, 999_999_999);
  const allocationId = intIn(request.allocationId, 'Allocation', 1, 999_999_999);
  const memory = intIn(request.memoryMb, 'Mémoire', 128, 1_048_576);
  const disk = intIn(request.diskGb, 'Disque', 1, 16_384) * 1024;
  const cpu = intIn(request.cpuPercent, 'Limite CPU', 0, 6400);
  const image = String(request.dockerImage ?? '').trim();
  const startup = String(request.startup ?? '').trim();
  if (!image) throw new Error('L’image Docker est requise.');
  if (!startup) throw new Error('La commande de démarrage est requise.');
  if (image.length > 255) throw new Error('L’image Docker est trop longue.');
  if (startup.length > 4096) throw new Error('La commande de démarrage est trop longue.');

  const variables: Record<string, string> = {};
  for (const [key, value] of Object.entries(request.environment ?? {})) {
    if (!/^[A-Za-z0-9_]{1,80}$/.test(key)) continue;
    variables[key] = String(value).slice(0, 4096);
  }

  const payload = await featherRequest<unknown>(integration, '/api/admin/servers', {
    method: 'PUT',
    json: {
      node_id: nodeId,
      name,
      owner_id: ownerId,
      memory,
      swap: 0,
      disk,
      io: 500,
      cpu,
      allocation_id: allocationId,
      realms_id: realmId,
      spell_id: spellId,
      startup,
      image,
      variables,
    },
  });
  const serverId = safeNumber(asRecord(payload).server_id);
  return {
    message: `Serveur « ${name} » créé sur FeatherPanel.`,
    detail: serverId ? `Identifiant : ${serverId}. L’installation démarre sur le nœud.` : 'L’installation démarre sur le nœud.',
  };
}

export async function createDeployment(integration: IntegrationRecord, request: DeployRequest): Promise<DeployResult> {
  if (!isDeployKind(request.kind)) throw new Error('Type de déploiement inconnu.');
  assertIntegrationKind(integration, request.kind);
  if (request.kind === 'proxmox_vm') return createProxmoxVm(integration, request);
  if (request.kind === 'proxmox_lxc') return createProxmoxLxc(integration, request);
  if (request.kind === 'pterodactyl_server') return createPterodactylServer(integration, request);
  return createFeatherServer(integration, request);
}

/* ------------------------------------------------------------------ */
/* Sauvegardes Proxmox (snapshots)                                     */
/* ------------------------------------------------------------------ */

function guestPath(node: string, type: 'qemu' | 'lxc', vmid: number): string {
  const safeNode = token(node, 'Nœud Proxmox', NODE_RE);
  if (type !== 'qemu' && type !== 'lxc') throw new Error('Type de ressource invalide.');
  const safeVmid = intIn(vmid, 'VMID', 100, 999_999_999);
  return `/nodes/${encodeURIComponent(safeNode)}/${type}/${safeVmid}`;
}

export async function listSnapshots(
  integration: IntegrationRecord,
  node: string,
  type: 'qemu' | 'lxc',
  vmid: number,
): Promise<ProxmoxSnapshot[]> {
  if (integration.kind !== 'proxmox') throw new Error('Cette intégration n’est pas un cluster Proxmox.');
  const raw = await proxmoxRequest<unknown[]>(integration, `${guestPath(node, type, vmid)}/snapshot`);
  return (Array.isArray(raw) ? raw : [])
    .map((entry) => asRecord(entry))
    .filter((entry) => safeString(entry.name) && safeString(entry.name) !== 'current')
    .map((entry) => ({
      name: safeString(entry.name),
      description: safeString(entry.description) || undefined,
      snaptime: safeNumber(entry.snaptime),
      parent: safeString(entry.parent) || undefined,
    }))
    .sort((a, b) => (b.snaptime ?? 0) - (a.snaptime ?? 0));
}

export async function createSnapshot(
  integration: IntegrationRecord,
  node: string,
  type: 'qemu' | 'lxc',
  vmid: number,
  name: string,
  description?: string,
): Promise<DeployResult> {
  if (integration.kind !== 'proxmox') throw new Error('Cette intégration n’est pas un cluster Proxmox.');
  const snapname = token(name, 'Nom de la sauvegarde', SNAP_RE);
  const form: Record<string, string> = { snapname };
  const text = String(description ?? '').trim();
  if (text) form.description = text.slice(0, 240);
  await proxmoxForm(integration, `${guestPath(node, type, vmid)}/snapshot`, form);
  return { message: `Sauvegarde « ${snapname} » créée.`, detail: 'La sauvegarde est enregistrée sur le stockage de la ressource.' };
}

export async function deleteSnapshot(
  integration: IntegrationRecord,
  node: string,
  type: 'qemu' | 'lxc',
  vmid: number,
  name: string,
): Promise<DeployResult> {
  if (integration.kind !== 'proxmox') throw new Error('Cette intégration n’est pas un cluster Proxmox.');
  const snapname = token(name, 'Nom de la sauvegarde', SNAP_RE);
  await proxmoxRequest(integration, `${guestPath(node, type, vmid)}/snapshot/${encodeURIComponent(snapname)}`, 'DELETE');
  return { message: `Sauvegarde « ${snapname} » supprimée.` };
}

export async function rollbackSnapshot(
  integration: IntegrationRecord,
  node: string,
  type: 'qemu' | 'lxc',
  vmid: number,
  name: string,
): Promise<DeployResult> {
  if (integration.kind !== 'proxmox') throw new Error('Cette intégration n’est pas un cluster Proxmox.');
  const snapname = token(name, 'Nom de la sauvegarde', SNAP_RE);
  await proxmoxForm(integration, `${guestPath(node, type, vmid)}/snapshot/${encodeURIComponent(snapname)}/rollback`, {});
  return { message: `Restauration de « ${snapname} » demandée.`, detail: 'La ressource revient à l’état de la sauvegarde.' };
}
