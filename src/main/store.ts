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
    if (!fs.existsSync(file)) return fallback;
    try {
      const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
      const valid = validate(parsed);
      if (valid !== null) return valid;
    } catch {
      // Fall through to quarantine the unreadable file.
    }
    try {
      const backup = `${file}.corrupt-${Date.now()}`;
      fs.renameSync(file, backup);
    } catch {
      // Ignore quarantine failures.
    }
    return fallback;
  }

  private writeJson(file: string, value: unknown): void {
    const temp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(value, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(temp, file);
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

  private persistIntegrations(): void {
    const payload: IntegrationsFile = { version: 1, integrations: this.integrations };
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
      this.integrations[index] = updated;
      this.persistIntegrations();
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
    this.integrations.push(created);
    this.persistIntegrations();
    return this.toPublic(created);
  }

  removeIntegration(id: string): void {
    const before = this.integrations.length;
    this.integrations = this.integrations.filter((item) => item.id !== id);
    if (this.integrations.length === before) throw new Error('Intégration introuvable.');
    this.persistIntegrations();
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
    this.settings = { autoRefreshSeconds: seconds };
    this.writeJson(this.settingsFile, this.settings);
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
    try {
      this.writeJson(this.activityFile, this.activity);
    } catch {
      // A journal write failure must never block an infrastructure action.
    }
  }

  clearActivity(): void {
    this.activity = [];
    this.writeJson(this.activityFile, this.activity);
  }
}
