import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { safeStorage } from 'electron';
import type { Cipher } from './store';

const SAFE_PREFIX = 'v1:safe:';

function createLocalCipher(dataDir: string): Cipher {
  const keyPath = path.join(dataDir, 'vault.key');
  let key: Buffer | null = null;
  if (fs.existsSync(keyPath)) {
    // Une erreur d’accès disque réelle remonte ; seul un contenu invalide est remplacé.
    const raw = fs.readFileSync(keyPath, 'utf8');
    const candidate = Buffer.from(raw.trim(), 'hex');
    if (candidate.length === 32) {
      key = candidate;
    } else {
      try {
        fs.renameSync(keyPath, `${keyPath}.corrupt-${Date.now()}`);
      } catch {
        // Si le fichier ne peut pas être déplacé, il sera remplacé plus bas.
      }
      console.warn('[InfraManager] Clé locale du coffre illisible : une nouvelle clé est créée. Les identifiants déjà enregistrés devront être saisis à nouveau.');
    }
  }
  if (!key) {
    key = crypto.randomBytes(32);
    const temp = `${keyPath}.${process.pid}.tmp`;
    fs.writeFileSync(temp, key.toString('hex'), { encoding: 'utf8', mode: 0o600 });
    try {
      fs.renameSync(temp, keyPath);
    } catch (error) {
      try {
        fs.rmSync(temp, { force: true });
      } catch {
        // Nettoyage facultatif.
      }
      throw error;
    }
  }
  const secretKey: Buffer = key;
  return {
    label: 'AES-256-GCM local',
    secure: false,
    encrypt(plain: string): string {
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv('aes-256-gcm', secretKey, iv);
      const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
      const tag = cipher.getAuthTag();
      return `v1:aes:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
    },
    decrypt(payload: string): string {
      const parts = payload.split(':');
      if (parts.length !== 5 || parts[0] !== 'v1' || parts[1] !== 'aes') throw new Error('Format de secret local inconnu.');
      const iv = Buffer.from(parts[2], 'base64');
      const tag = Buffer.from(parts[3], 'base64');
      const data = Buffer.from(parts[4], 'base64');
      const decipher = crypto.createDecipheriv('aes-256-gcm', secretKey, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
    },
  };
}

export function createAppCipher(dataDir: string): Cipher {
  let safeAvailable = false;
  try {
    safeAvailable = safeStorage.isEncryptionAvailable();
    if (safeAvailable && process.platform === 'linux' && typeof safeStorage.getSelectedStorageBackend === 'function') {
      // basic_text stores secrets in plain text under the hood; prefer our authenticated local cipher.
      const backend = safeStorage.getSelectedStorageBackend();
      if (backend === 'basic_text') safeAvailable = false;
    }
  } catch {
    safeAvailable = false;
  }

  if (safeAvailable) {
    return {
      label: process.platform === 'win32' ? 'Windows DPAPI' : process.platform === 'darwin' ? 'Trousseau macOS' : 'Trousseau du système',
      secure: true,
      encrypt(plain: string): string {
        return `${SAFE_PREFIX}${safeStorage.encryptString(plain).toString('base64')}`;
      },
      decrypt(payload: string): string {
        if (!payload.startsWith(SAFE_PREFIX)) throw new Error('Format de secret système inconnu.');
        return safeStorage.decryptString(Buffer.from(payload.slice(SAFE_PREFIX.length), 'base64'));
      },
    };
  }

  return createLocalCipher(dataDir);
}

/** Used by local tests outside Electron where safeStorage is not available. */
export function createLocalTestCipher(dataDir: string): Cipher {
  return createLocalCipher(dataDir);
}
