import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  INTEGRATION_KINDS,
  type ActivityEntry,
  type ActivityLevel,
  type AppSettings,
  type ConfigBag,
  type IntegrationKind,
  type IntegrationPublic,
  type IntegrationRecord,
  type SaveIntegrationInput,
  type SecretInput,
  type TestIntegrationInput,
} from '../shared/types';

export interface Cipher {
  label: string;
  secure: boolean;
  encrypt(plain: string): string;
  decrypt(payload: string): string;
}

interface StoredIntegration {
  id: string;
  kind: IntegrationKind;
  name: string;
  description: string;
  config: ConfigBag;
  tags: string[];
  secretsEnc: Record<string, string>;
  createdAt: string;
  updatedAt: string;
}

interface IntegrationsFile {
  version: 1;
  integrations: StoredIntegration[];
}

const DEFAULT_SETTINGS: AppSettings = { autoRefreshSeconds: 60 };
const ALLOWED_REFRESH = [0, 30, 60, 120, 300];
const MAX_ACTIVITY = 400;
const WRITE_RETRY_DELAYS = [30, 80, 160];

/** Attente très courte et bloquante : laisse passer un verrou passager (antivirus, indexeur Windows). */
function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function retryTransient<T>(action: () => T): T {
  let lastError: unknown;
  for (let attempt = 0; attempt <= WRITE_RETRY_DELAYS.length; attempt += 1) {
    try {
      return action();
    } catch (error) {
      lastError = error;
      const code = (error as NodeJS.ErrnoException | undefined)?.code ?? '';
      const transient = code === 'EPERM' || code === 'EBUSY' || code === 'EACCES' || code === 'ENOTEMPTY';
      if (!transient || attempt === WRITE_RETRY_DELAYS.length) break;
      sleepSync(WRITE_RETRY_DELAYS[attempt]);
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Écriture impossible.');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function cleanName(value: unknown): string {
  if (typeof value !== 'string') throw new Error('Le nom de l’intégration est requis.');
  const name = value.trim();
  if (!name) throw new Error('Le nom de l’intégration est requis.');
  if (name.length > 80) throw new Error('Le nom de l’intégration ne doit pas dépasser 80 caractères.');
  return name;
}

function cleanDescription(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw new Error('La description est invalide.');
  const description = value.trim();
  if (description.length > 240) throw new Error('La description ne doit pas dépasser 240 caractères.');
  return description;
}

function cleanTags(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new Error('Les étiquettes sont invalides.');
  const tags = value
    .filter((tag): tag is string => typeof tag === 'string')
    .map((tag) => tag.trim())
    .filter(Boolean)
    .slice(0, 8)
    .map((tag) => tag.slice(0, 24));
  return Array.from(new Set(tags));
}

function cleanConfig(value: unknown): ConfigBag {
  if (!isRecord(value)) throw new Error('La configuration est invalide.');
  const config: ConfigBag = {};
  for (const [key, raw] of Object.entries(value)) {
    if (!/^[a-zA-Z0-9_]{1,40}$/.test(key)) continue;
    if (raw === undefined || raw === null) continue;
    if (typeof raw === 'string') {
      if (raw.length > 4000) throw new Error('Une valeur de configuration est trop longue.');
      config[key] = raw;
    } else if (typeof raw === 'number' && Number.isFinite(raw)) {
      config[key] = raw;
    } else if (typeof raw === 'boolean') {
      config[key] = raw;
    } else {
      throw new Error('Une valeur de configuration est invalide.');
    }
  }
  return config;
}

function cleanSecretInput(value: unknown): SecretInput {
  if (value === undefined || value === null) return {};
  if (!isRecord(value)) throw new Error('Les identifiants sont invalides.');
  const secrets: SecretInput = {};
  for (const [key, raw] of Object.entries(value)) {
    if (!/^[a-zA-Z0-9_]{1,40}$/.test(key)) continue;
    if (raw === undefined) continue;
    if (raw === null) {
      secrets[key] = null;
      continue;
    }
    if (typeof raw !== 'string') throw new Error('Un identifiant saisi est invalide.');
    if (raw.length > 20000) throw new Error('Un identifiant saisi est trop long.');
    if (raw === '') continue; // Empty input on edit means "keep the current value".
    secrets[key] = raw;
  }
  return secrets;
}

function isIntegrationKind(value: unknown): value is IntegrationKind {
  return typeof value === 'string' && (INTEGRATION_KINDS as readonly string[]).includes(value);
}

export class JsonStore {
  private readonly integrationsFile: string;
  private readonly settingsFile: string;
  private readonly activityFile: string;
  private integrations: StoredIntegration[];
  private settings: AppSettings;
  private activity: ActivityEntry[];
  private activityTimer: NodeJS.Timeout | null = null;
  private activityDirty = false;

  constructor(dataDir: string, private readonly cipher: Cipher) {
    fs.mkdirSync(dataDir, { recursive: true });
    this.integrationsFile = path.join(dataDir, 'integrations.json');
    this.settingsFile = path.join(dataDir, 'settings.json');
    this.activityFile = path.join(dataDir, 'activity.json');
    this.integrations = this.readIntegrations();
    this.settings = this.readSettings();
    this.activity = this.readActivity();
  }

  private readJsonFile<T>(file: string, validate: (value: unknown) => T | null, fallback: T): T {
    const parseFile = (candidate: string): T | null => {
      try {
        if (!fs.existsSync(candidate)) return null;
        const parsed: unknown = JSON.parse(fs.readFileSync(candidate, 'utf8'));
        return validate(parsed);
      } catch {
        return null;
      }
    };

    const valid = parseFile(file);
    if (valid !== null) return valid;

    // Fichier principal absent ou illisible : on tente la dernière sauvegarde connue.
    const backup = parseFile(`${file}.bak`);
    if (fs.existsSync(file)) {
      try {
        fs.renameSync(file, `${file}.corrupt-${Date.now()}`);
      } catch {
        // Fichier illisible non déplaçable : la sauvegarde reste la référence.
      }
    }
    if (backup !== null) {
      try {
        fs.copyFileSync(`${file}.bak`, file);
      } catch {
        // La restauration sur disque est facultative : les données de la sauvegarde sont déjà chargées.
      }
      return backup;
    }
    return fallback;
  }

  private writeJson(file: string, value: unknown, pretty = true): void {
    const temp = `${file}.${process.pid}.tmp`;
    const backup = `${file}.bak`;
    // Le journal est écrit sans indentation : fichier plus léger et écriture plus rapide.
    const data = pretty ? JSON.stringify(value, null, 2) : JSON.stringify(value);
    try {
      retryTransient(() => fs.writeFileSync(temp, data, { encoding: 'utf8', mode: 0o600 }));
      // Conserve la dernière version saine avant de remplacer le fichier principal.
      // Seul un fichier principal lisible devient la sauvegarde : un fichier corrompu
      // ne doit jamais écraser une sauvegarde valide.
      if (fs.existsSync(file)) {
        try {
          JSON.parse(fs.readFileSync(file, 'utf8'));
          retryTransient(() => fs.copyFileSync(file, backup));
        } catch {
          // Fichier courant illisible ou copie impossible : la sauvegarde existante reste intacte.
        }
      }
      retryTransient(() => fs.renameSync(temp, file));
    } catch (error) {
      try {
        fs.rmSync(temp, { force: true });
      } catch {
        // Nettoyage facultatif du fichier temporaire.
      }
      throw error;
    }
  }

  private readIntegrations(): StoredIntegration[] {
    return this.readJsonFile<StoredIntegration[]>(
      this.integrationsFile,
      (value) => {
        if (!isRecord(value) || !Array.isArray(value.integrations)) return null;
        const list: StoredIntegration[] = [];
        for (const raw of value.integrations) {
          if (!isRecord(raw)) continue;
          if (typeof raw.id !== 'string' || !isIntegrationKind(raw.kind) || typeof raw.name !== 'string') continue;
          list.push({
            id: raw.id,
            kind: raw.kind,
            name: raw.name,
            description: typeof raw.description === 'string' ? raw.description : '',
            config: isRecord(raw.config) ? (raw.config as ConfigBag) : {},
            tags: Array.isArray(raw.tags) ? raw.tags.filter((tag): tag is string => typeof tag === 'string') : [],
            secretsEnc: isRecord(raw.secretsEnc)
              ? Object.fromEntries(Object.entries(raw.secretsEnc).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
              : {},
            createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
            updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
          });
        }
        return list;
      },
      [],
    );
  }

  private persistIntegrations(list: StoredIntegration[]): void {
    const payload: IntegrationsFile = { version: 1, integrations: list };
    this.writeJson(this.integrationsFile, payload);
  }

  private readSettings(): AppSettings {
    return this.readJsonFile<AppSettings>(
      this.settingsFile,
      (value) => {
        if (!isRecord(value)) return null;
        const seconds = typeof value.autoRefreshSeconds === 'number' ? value.autoRefreshSeconds : DEFAULT_SETTINGS.autoRefreshSeconds;
        return { autoRefreshSeconds: ALLOWED_REFRESH.includes(seconds) ? seconds : DEFAULT_SETTINGS.autoRefreshSeconds };
      },
      { ...DEFAULT_SETTINGS },
    );
  }

  private readActivity(): ActivityEntry[] {
    return this.readJsonFile<ActivityEntry[]>(
      this.activityFile,
      (value) => {
        if (!Array.isArray(value)) return null;
        const entries: ActivityEntry[] = [];
        for (const raw of value) {
          if (!isRecord(raw)) continue;
          const level = raw.level;
          if (typeof raw.id !== 'string' || typeof raw.ts !== 'string' || typeof raw.message !== 'string') continue;
          if (level !== 'info' && level !== 'success' && level !== 'warning' && level !== 'error') continue;
          entries.push({
            id: raw.id,
            ts: raw.ts,
            level,
            message: raw.message,
            detail: typeof raw.detail === 'string' ? raw.detail : undefined,
            integrationId: typeof raw.integrationId === 'string' ? raw.integrationId : undefined,
            integrationName: typeof raw.integrationName === 'string' ? raw.integrationName : undefined,
            kind: isIntegrationKind(raw.kind) ? raw.kind : undefined,
          });
        }
        return entries.slice(0, MAX_ACTIVITY);
      },
      [],
    );
  }

  private toPublic(entry: StoredIntegration): IntegrationPublic {
    return {
      id: entry.id,
      kind: entry.kind,
      name: entry.name,
      description: entry.description,
      config: { ...entry.config },
      tags: [...entry.tags],
      secretFields: Object.keys(entry.secretsEnc).filter((key) => Boolean(entry.secretsEnc[key])),
      createdAt: entry.createdAt,
      updatedAt: entry.updatedAt,
    };
  }

  private decryptSecrets(entry: StoredIntegration): Record<string, string> {
    const secrets: Record<string, string> = {};
    for (const [key, encrypted] of Object.entries(entry.secretsEnc)) {
      if (!encrypted) continue;
      try {
        secrets[key] = this.cipher.decrypt(encrypted);
      } catch {
        throw new Error(
          `Les identifiants chiffrés de « ${entry.name} » sont illisibles sur ce PC. Ils ont peut-être été copiés depuis un autre compte Windows. Modifiez l’intégration pour saisir de nouveaux identifiants.`,
        );
      }
    }
    return secrets;
  }

  listIntegrations(): IntegrationPublic[] {
    return this.integrations.map((entry) => this.toPublic(entry));
  }

  getIntegration(id: string): IntegrationRecord | undefined {
    const entry = this.integrations.find((item) => item.id === id);
    if (!entry) return undefined;
    return { ...this.toPublic(entry), secrets: this.decryptSecrets(entry) };
  }

  saveIntegration(rawInput: SaveIntegrationInput): IntegrationPublic {
    if (!isRecord(rawInput)) throw new Error('Données d’intégration invalides.');
    const input = rawInput;
    if (!isIntegrationKind(input.kind)) throw new Error('Type d’intégration inconnu.');
    const name = cleanName(input.name);
    const description = cleanDescription(input.description);
    const config = cleanConfig(input.config);
    const tags = cleanTags(input.tags);
    const secretInput = cleanSecretInput(input.secrets);
    const now = new Date().toISOString();

    if (input.id) {
      const index = this.integrations.findIndex((item) => item.id === input.id);
      if (index === -1) throw new Error('Intégration introuvable.');
      const existing = this.integrations[index];
      if (existing.kind !== input.kind) throw new Error('Le type d’une intégration ne peut pas être modifié.');
      const secretsEnc = { ...existing.secretsEnc };
      for (const [key, value] of Object.entries(secretInput)) {
        if (value === null) delete secretsEnc[key];
        else if (typeof value === 'string' && value !== '') secretsEnc[key] = this.cipher.encrypt(value);
      }
      const updated: StoredIntegration = {
        ...existing,
        name,
        description,
        config,
        tags,
        secretsEnc,
        updatedAt: now,
      };
      // L’état en mémoire n’est remplacé qu’après une écriture réussie sur le disque.
      const next = [...this.integrations];
      next[index] = updated;
      this.persistIntegrations(next);
      this.integrations = next;
      return this.toPublic(updated);
    }

    const secretsEnc: Record<string, string> = {};
    for (const [key, value] of Object.entries(secretInput)) {
      if (typeof value === 'string' && value !== '') secretsEnc[key] = this.cipher.encrypt(value);
    }
    const created: StoredIntegration = {
      id: crypto.randomUUID(),
      kind: input.kind,
      name,
      description,
      config,
      tags,
      secretsEnc,
      createdAt: now,
      updatedAt: now,
    };
    const next = [...this.integrations, created];
    this.persistIntegrations(next);
    this.integrations = next;
    return this.toPublic(created);
  }

  removeIntegration(id: string): void {
    const next = this.integrations.filter((item) => item.id !== id);
    if (next.length === this.integrations.length) throw new Error('Intégration introuvable.');
    this.persistIntegrations(next);
    this.integrations = next;
  }

  buildTestRecord(input: TestIntegrationInput): IntegrationRecord {
    if (!isRecord(input) || !isIntegrationKind(input.kind)) throw new Error('Type d’intégration inconnu.');
    const config = cleanConfig(input.config);
    const secretInput = cleanSecretInput(input.secrets);
    let secrets: Record<string, string> = {};
    let existingId: string | undefined;
    const existing = input.id ? this.integrations.find((item) => item.id === input.id) : undefined;
    if (existing) {
      existingId = existing.id;
      if (existing.kind !== input.kind) throw new Error('Le type d’une intégration ne peut pas être modifié.');
      try {
        secrets = this.decryptSecrets(existing);
      } catch {
        secrets = {};
      }
    }
    for (const [key, value] of Object.entries(secretInput)) {
      if (value === null) delete secrets[key];
      else if (typeof value === 'string' && value !== '') secrets[key] = value;
    }
    const now = new Date().toISOString();
    const record: IntegrationRecord = {
      id: existingId ?? `test-${crypto.randomUUID()}`,
      kind: input.kind,
      name: typeof input.name === 'string' && input.name.trim() ? input.name.trim() : `Test ${input.kind}`,
      description: '',
      config,
      tags: [],
      secretFields: Object.keys(secrets),
      secrets,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    return record;
  }

  getSettings(): AppSettings {
    return { ...this.settings };
  }

  saveSettings(raw: AppSettings): AppSettings {
    const seconds = typeof raw?.autoRefreshSeconds === 'number' ? raw.autoRefreshSeconds : DEFAULT_SETTINGS.autoRefreshSeconds;
    if (!ALLOWED_REFRESH.includes(seconds)) throw new Error('Intervalle d’actualisation invalide.');
    const next: AppSettings = { autoRefreshSeconds: seconds };
    this.writeJson(this.settingsFile, next);
    this.settings = next;
    return { ...this.settings };
  }

  listActivity(): ActivityEntry[] {
    return [...this.activity];
  }

  addActivity(entry: { level: ActivityLevel; message: string; detail?: string; integrationId?: string; integrationName?: string; kind?: IntegrationKind }): void {
    const record: ActivityEntry = {
      id: crypto.randomUUID(),
      ts: new Date().toISOString(),
      level: entry.level,
      message: entry.message.slice(0, 400),
      detail: entry.detail?.slice(0, 600),
      integrationId: entry.integrationId,
      integrationName: entry.integrationName,
      kind: entry.kind,
    };
    this.activity.unshift(record);
    if (this.activity.length > MAX_ACTIVITY) this.activity.length = MAX_ACTIVITY;
    this.scheduleActivityPersist();
  }

  /** Regroupe les écritures du journal pour éviter un accès disque à chaque entrée. */
  private scheduleActivityPersist(): void {
    this.activityDirty = true;
    if (this.activityTimer) return;
    this.activityTimer = setTimeout(() => {
      this.activityTimer = null;
      this.flush();
    }, 250);
  }

  /** Écrit immédiatement le journal en attente (appelé à la fermeture de l’application). */
  flush(): void {
    if (this.activityTimer) {
      clearTimeout(this.activityTimer);
      this.activityTimer = null;
    }
    if (!this.activityDirty) return;
    try {
      this.writeJson(this.activityFile, this.activity, false);
      this.activityDirty = false;
    } catch {
      // Un échec d’écriture du journal ne doit jamais bloquer une action d’infrastructure.
      // La marque « à écrire » reste posée : le prochain passage réessaiera.
    }
  }

  clearActivity(): void {
    if (this.activityTimer) {
      clearTimeout(this.activityTimer);
      this.activityTimer = null;
    }
    this.writeJson(this.activityFile, [], false);
    this.activityDirty = false;
    this.activity = [];
  }
}
