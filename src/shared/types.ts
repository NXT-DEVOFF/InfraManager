export const INTEGRATION_KINDS = [
  'proxmox',
  'pterodactyl',
  'calagopus',
  'feather',
  'docker',
  'ssh',
  'discord_bot',
  'discord_webhook',
  'http_monitor',
] as const;

export type IntegrationKind = (typeof INTEGRATION_KINDS)[number];

export type ConfigBag = Record<string, string | number | boolean | undefined>;
export type SecretInput = Record<string, string | null | undefined>;
export type SecretBag = Record<string, string>;

/** Integration data sent to the renderer. Secrets never leave the main process. */
export interface IntegrationPublic {
  id: string;
  kind: IntegrationKind;
  name: string;
  description: string;
  config: ConfigBag;
  tags: string[];
  /** Names of secret fields that currently hold a value. */
  secretFields: string[];
  createdAt: string;
  updatedAt: string;
}

export interface IntegrationRecord extends IntegrationPublic {
  secrets: SecretBag;
}

export interface SaveIntegrationInput {
  id?: string;
  kind: IntegrationKind;
  name: string;
  description?: string;
  config: ConfigBag;
  secrets?: SecretInput;
  tags?: string[];
}

export interface TestIntegrationInput {
  id?: string;
  kind: IntegrationKind;
  name?: string;
  config: ConfigBag;
  secrets?: SecretInput;
}

export interface TestIntegrationResult {
  ok: boolean;
  message: string;
  latencyMs: number;
  details?: string[];
}

export type HealthStatus = 'online' | 'degraded' | 'offline';

export interface Snapshot {
  integrationId: string;
  ok: boolean;
  status: HealthStatus;
  checkedAt: string;
  latencyMs: number;
  error?: string;
  warning?: string;
  data?: OverviewData;
}

export interface ProxmoxNode {
  node: string;
  status: string;
  cpuRatio: number;
  maxcpu: number;
  mem: number;
  maxmem: number;
  uptime: number;
  level?: string;
}

export interface ProxmoxGuest {
  vmid: number;
  name: string;
  type: 'qemu' | 'lxc';
  node: string;
  status: string;
  cpuRatio?: number;
  maxcpu?: number;
  mem?: number;
  maxmem?: number;
  uptime?: number;
  tags?: string;
  template?: boolean;
}

export interface ProxmoxData {
  kind: 'proxmox';
  version?: string;
  clusterName?: string;
  nodes: ProxmoxNode[];
  guests: ProxmoxGuest[];
}

export type ServerState =
  | 'running'
  | 'offline'
  | 'starting'
  | 'stopping'
  | 'installing'
  | 'suspended'
  | 'unknown';

export interface PanelServer {
  /** Identifier used by this connector for power, console and logs. */
  id: string;
  uuid?: string;
  /** Short identifier shown to the user when available. */
  identifier: string;
  name: string;
  node?: string;
  state: ServerState;
  cpuPercent?: number | null;
  cpuLimitPercent?: number | null;
  memoryBytes?: number | null;
  memoryLimitBytes?: number | null;
  diskBytes?: number | null;
  diskLimitBytes?: number | null;
  suspended?: boolean;
  egg?: string;
  address?: string;
}

export interface PanelNode {
  id: string;
  name: string;
  fqdn?: string;
  maintenance?: boolean;
  online?: boolean | null;
}

export type PanelProvider = 'pterodactyl' | 'calagopus' | 'feather';

export interface PanelData {
  kind: 'panel';
  provider: PanelProvider;
  servers: PanelServer[];
  nodes: PanelNode[];
  account?: string;
  capabilities: {
    power: boolean;
    console: boolean;
    admin: boolean;
    resources: boolean;
  };
  note?: string;
}

export interface DockerContainer {
  id: string;
  name: string;
  image: string;
  state: string;
  statusText: string;
  ports: string[];
  created: string;
}

export interface DockerData {
  kind: 'docker';
  version?: string;
  hostName?: string;
  os?: string;
  architecture?: string;
  cpus?: number;
  memoryTotal?: number;
  containers: DockerContainer[];
  images?: number;
  volumes?: number;
  networks?: number;
}

export interface SshDisk {
  mount: string;
  filesystem: string;
  sizeBytes: number;
  usedBytes: number;
  availableBytes: number;
  usePercent: number;
}

export interface SshData {
  kind: 'ssh';
  hostname: string;
  os?: string;
  kernel?: string;
  uptimeSeconds?: number;
  load?: [number, number, number];
  cpuCount?: number;
  memory?: { totalBytes: number; usedBytes: number; availableBytes: number };
  disks: SshDisk[];
  ips: string[];
}

export interface DiscordGuild {
  id: string;
  name: string;
  iconUrl?: string;
  owner?: boolean;
  members?: number;
}

export interface DiscordBotData {
  kind: 'discord_bot';
  bot: {
    id: string;
    username: string;
    displayName?: string;
    avatarUrl?: string;
    verified?: boolean;
  };
  guilds: DiscordGuild[];
  inviteUrl: string;
}

export interface DiscordPermissionOverwrite {
  /** Identifiant du rôle ou du membre. */
  id: string;
  /** 0 = rôle, 1 = membre. */
  type: 0 | 1;
  /** Permissions autorisées (entier 64 bits en décimal, sous forme de texte). */
  allow: string;
  /** Permissions refusées (entier 64 bits en décimal, sous forme de texte). */
  deny: string;
}

export interface DiscordChannel {
  id: string;
  name: string;
  /** Type Discord : 0 texte, 2 vocal, 4 catégorie, 5 annonces, 13 conférence, 15 forum. */
  type: number;
  parentId?: string;
  position: number;
  /** Limite d’utilisateurs d’un salon vocal (0 = illimitée). */
  userLimit: number;
  /** Règles de permissions spéciales du salon pour des rôles ou des membres. */
  overwrites: DiscordPermissionOverwrite[];
}

export interface DiscordVoiceState {
  connected: boolean;
  channelId?: string;
  selfMute?: boolean;
  selfDeaf?: boolean;
  selfStream?: boolean;
  selfVideo?: boolean;
  suppress?: boolean;
  mute?: boolean;
  deaf?: boolean;
}

export interface DiscordRole {
  id: string;
  name: string;
  color: number;
  position: number;
  managed: boolean;
  hoist: boolean;
  mentionable: boolean;
  /** Champ permissions Discord (entier 64 bits en décimal, sous forme de texte). */
  permissions: string;
  /** Rôle @everyone ou géré par une intégration : ni suppression ni attribution manuelle. */
  locked: boolean;
}

export interface DiscordMember {
  id: string;
  username: string;
  displayName: string;
  avatarUrl?: string;
  nickname?: string;
  roleIds: string[];
  joinedAt?: string;
  bot?: boolean;
  timeoutUntil?: string;
}

export interface DiscordBan {
  userId: string;
  username: string;
  avatarUrl?: string;
  reason?: string;
}

export interface DiscordGuildDetail {
  guild: {
    id: string;
    name: string;
    iconUrl?: string;
    memberCount?: number;
  };
  channels: DiscordChannel[];
  roles: DiscordRole[];
  members: DiscordMember[];
  membersWarning?: string;
  bans: DiscordBan[];
  bansWarning?: string;
}

export interface DiscordDiagnosticCheck {
  key: string;
  label: string;
  granted: boolean;
  /** Vrai si une action d’InfraManager a besoin de cette permission. */
  required: boolean;
  /** Description ou actions d’InfraManager qui utilisent cette permission. */
  usage?: string;
}

export interface DiscordTokenDiagnostic {
  ok: boolean;
  latencyMs: number;
  /** Texte court affiché dans l’interface. Ne contient jamais le jeton. */
  message: string;
  formatLooksValid: boolean;
  botAccount?: boolean;
  verified?: boolean;
  username?: string;
  error?: string;
}

export interface DiscordAuthorizationDiagnostic {
  owner: boolean;
  administrator: boolean;
  highestRoleName: string;
  highestRolePosition: number;
  checks: DiscordDiagnosticCheck[];
  missingRequired: string[];
}

export interface DiscordBlockedRole {
  id: string;
  name: string;
  position: number;
  reason: string;
}

export interface DiscordBlockedMember {
  id: string;
  displayName: string;
  username: string;
  topRoleName: string;
  topRolePosition: number;
  reason: string;
}

export interface DiscordRoleHierarchyDiagnostic {
  botHighestRoleName: string;
  botHighestRolePosition: number;
  owner: boolean;
  manageableRoleCount: number;
  blockedRoles: DiscordBlockedRole[];
  blockedMemberCount: number;
  blockedMembers: DiscordBlockedMember[];
  membersUnavailable: boolean;
  warnings: string[];
}

export interface DiscordChannelOverwriteDiagnostic {
  targetId: string;
  targetName: string;
  targetType: 0 | 1;
  allowLabels: string[];
  denyLabels: string[];
}

export interface DiscordChannelDiagnostic {
  id: string;
  name: string;
  type: number;
  status: 'ok' | 'warning' | 'error';
  checks: DiscordDiagnosticCheck[];
  missingRequired: string[];
  warning?: string;
  overwrites: DiscordChannelOverwriteDiagnostic[];
}

export interface DiscordDiagnostic {
  guildId: string;
  checkedAt: string;
  token: DiscordTokenDiagnostic;
  /** Absents si le jeton ou le serveur n’a pas pu être lu. */
  authorization?: DiscordAuthorizationDiagnostic;
  hierarchy?: DiscordRoleHierarchyDiagnostic;
  channels?: DiscordChannelDiagnostic[];
  error?: string;
  warnings: string[];
}

export interface DiscordMessage {
  id: string;
  authorName: string;
  authorAvatarUrl?: string;
  bot: boolean;
  content: string;
  timestamp: string;
  edited: boolean;
  pinned: boolean;
  attachments: number;
  embeds: number;
}

export interface DiscordInvite {
  code: string;
  url: string;
  inviterName?: string;
  uses?: number;
  maxUses?: number;
  temporary?: boolean;
  expiresAt?: string;
}

export interface DiscordCommand {
  id: string;
  name: string;
  description: string;
  optionsCount: number;
}

export interface DiscordWebhookData {
  kind: 'discord_webhook';
  id: string;
  name: string;
  channelId?: string;
  guildId?: string;
  avatarUrl?: string;
}

export interface HttpMonitorData {
  kind: 'http_monitor';
  url: string;
  finalUrl?: string;
  statusCode?: number;
  statusText?: string;
  responseMs: number;
  keywordFound?: boolean | null;
  contentType?: string;
}

export type OverviewData =
  | ProxmoxData
  | PanelData
  | DockerData
  | SshData
  | DiscordBotData
  | DiscordWebhookData
  | HttpMonitorData;

export interface ActionRequest {
  integrationId: string;
  action: string;
  params?: Record<string, unknown>;
}

export interface ActionResponse {
  ok: boolean;
  message: string;
  data?: unknown;
}

export interface OpenConsoleResult {
  mode: 'stream' | 'poll';
}

export interface ConsoleEvent {
  integrationId: string;
  serverId: string;
  type: 'lines' | 'status' | 'error' | 'closed';
  lines?: string[];
  replace?: boolean;
  state?: ServerState;
  message?: string;
}

export interface ContainerLogsResult {
  logs: string;
}

export interface OpenSshResult {
  sessionId: string;
}

export interface SshEvent {
  sessionId: string;
  type: 'data' | 'exit' | 'error';
  data?: string;
  message?: string;
}

export type ActivityLevel = 'info' | 'success' | 'warning' | 'error';

export interface ActivityEntry {
  id: string;
  ts: string;
  level: ActivityLevel;
  message: string;
  detail?: string;
  integrationId?: string;
  integrationName?: string;
  kind?: IntegrationKind;
}

export interface AppSettings {
  autoRefreshSeconds: number;
}

export interface AppInfo {
  version: string;
  dataDir: string;
  cipherLabel: string;
  cipherSecure: boolean;
  platform: string;
}

/* ---------- Déploiement ---------- */

export type DeployKind = 'proxmox_vm' | 'proxmox_lxc' | 'pterodactyl_server' | 'feather_server';

export interface DeployChoice {
  value: string;
  label: string;
  hint?: string;
}

export interface DeployEggVariable {
  env: string;
  label: string;
  defaultValue: string;
  required: boolean;
}

export interface DeployEgg {
  id: string;
  name: string;
  /** Nid (Pterodactyl) ou royaume (FeatherPanel) auquel appartient ce modèle. */
  group: string;
  /** Identifiant du royaume FeatherPanel, requis à la création. */
  realmId?: string;
  image: string;
  startup: string;
  variables: DeployEggVariable[];
}

export interface DeployOptions {
  kind: DeployKind;
  integrationId: string;
  integrationName: string;
  nodes: DeployChoice[];
  storages: DeployChoice[];
  isos: DeployChoice[];
  templates: DeployChoice[];
  bridges: DeployChoice[];
  eggs: DeployEgg[];
  users: DeployChoice[];
  allocations: DeployChoice[];
  defaults: {
    vmid?: number;
    memoryMb?: number;
    cores?: number;
    diskGb?: number;
    bridge?: string;
  };
  notes: string[];
}

export interface DeploySelection {
  node?: string;
  eggId?: string;
}

export interface DeployRequest {
  integrationId: string;
  kind: DeployKind;
  name: string;
  node?: string;
  vmid?: number;
  cores?: number;
  memoryMb?: number;
  diskGb?: number;
  storage?: string;
  iso?: string;
  template?: string;
  bridge?: string;
  vlan?: number;
  ostype?: string;
  password?: string;
  start?: boolean;
  userId?: string;
  eggId?: string;
  realmId?: string;
  allocationId?: string;
  cpuPercent?: number;
  databases?: number;
  backups?: number;
  dockerImage?: string;
  startup?: string;
  environment?: Record<string, string>;
}

export interface DeployResult {
  message: string;
  detail?: string;
}

export interface ProxmoxSnapshot {
  name: string;
  description?: string;
  snaptime?: number;
  parent?: string;
}

export interface DnsRecord {
  value: string;
  hint?: string;
}

export interface DnsLookupResult {
  host: string;
  addresses: DnsRecord[];
  cname?: string;
  mail: DnsRecord[];
  nameServers: string[];
  durationMs: number;
}

export interface PortCheckResult {
  host: string;
  port: number;
  open: boolean;
  latencyMs: number;
  message: string;
}

export interface HttpCheckResult {
  url: string;
  finalUrl: string;
  status: number;
  statusText: string;
  latencyMs: number;
  server?: string;
  contentType?: string;
  redirect?: string;
}

export interface InfraBridge {
  getAppInfo(): Promise<AppInfo>;
  listIntegrations(): Promise<IntegrationPublic[]>;
  saveIntegration(input: SaveIntegrationInput): Promise<IntegrationPublic>;
  removeIntegration(id: string): Promise<void>;
  testIntegration(input: TestIntegrationInput): Promise<TestIntegrationResult>;
  overviewAll(): Promise<Snapshot[]>;
  overview(integrationId: string): Promise<Snapshot>;
  action(request: ActionRequest): Promise<ActionResponse>;
  getActivity(): Promise<ActivityEntry[]>;
  clearActivity(): Promise<void>;
  getSettings(): Promise<AppSettings>;
  saveSettings(settings: AppSettings): Promise<AppSettings>;
  openExternal(url: string): Promise<void>;
  openDataDir(): Promise<void>;
  copyText(text: string): Promise<void>;
  readClipboardText(): Promise<string>;
  openServerConsole(integrationId: string, serverId: string): Promise<OpenConsoleResult>;
  closeServerConsole(integrationId: string, serverId: string): Promise<void>;
  sendServerCommand(integrationId: string, serverId: string, command: string): Promise<ActionResponse>;
  onConsoleEvent(listener: (event: ConsoleEvent) => void): () => void;
  openSshTerminal(integrationId: string, cols: number, rows: number): Promise<OpenSshResult>;
  writeSshTerminal(sessionId: string, data: string): void;
  resizeSshTerminal(sessionId: string, cols: number, rows: number): void;
  closeSshTerminal(sessionId: string): void;
  onSshEvent(listener: (event: SshEvent) => void): () => void;

  deployOptions(integrationId: string, kind: DeployKind, selection?: DeploySelection): Promise<DeployOptions>;
  deployCreate(request: DeployRequest): Promise<DeployResult>;
  listSnapshots(integrationId: string, node: string, type: 'qemu' | 'lxc', vmid: number): Promise<ProxmoxSnapshot[]>;
  createSnapshot(integrationId: string, node: string, type: 'qemu' | 'lxc', vmid: number, name: string, description?: string): Promise<DeployResult>;
  deleteSnapshot(integrationId: string, node: string, type: 'qemu' | 'lxc', vmid: number, name: string): Promise<DeployResult>;
  rollbackSnapshot(integrationId: string, node: string, type: 'qemu' | 'lxc', vmid: number, name: string): Promise<DeployResult>;
  networkDns(host: string): Promise<DnsLookupResult>;
  networkPort(host: string, port: number): Promise<PortCheckResult>;
  networkHttp(url: string): Promise<HttpCheckResult>;
}
