import { randomUUID } from 'node:crypto';
import type { Client, ClientChannel } from 'ssh2';
import type { IntegrationRecord, OpenSshResult, SshEvent } from '../shared/types';
import { connectSsh, describeSshError, sshTargetLabel } from './adapters/ssh';

interface TerminalSession {
  id: string;
  integration: IntegrationRecord;
  conn: Client;
  stream?: ClientChannel;
  closed: boolean;
}

function clampInt(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

export class SshTerminalManager {
  private sessions = new Map<string, TerminalSession>();

  constructor(
    private readonly getIntegration: (id: string) => IntegrationRecord | undefined,
    private readonly emit: (event: SshEvent) => void,
  ) {}

  async open(integrationId: string, colsRaw: number, rowsRaw: number): Promise<OpenSshResult> {
    const integration = this.getIntegration(integrationId);
    if (!integration || integration.kind !== 'ssh') throw new Error('Accès SSH introuvable.');
    const cols = clampInt(colsRaw, 20, 400, 100);
    const rows = clampInt(rowsRaw, 5, 200, 30);
    const conn = await connectSsh(integration);
    if (!this.getIntegration(integrationId)) {
      try {
        conn.end();
      } catch {
        // Ignore.
      }
      throw new Error('Intégration introuvable.');
    }
    const sessionId = randomUUID();
    const session: TerminalSession = { id: sessionId, integration, conn, closed: false };
    this.sessions.set(sessionId, session);

    const finish = (type: 'exit' | 'error', message?: string) => {
      if (session.closed) return;
      session.closed = true;
      this.sessions.delete(sessionId);
      try {
        session.stream?.close();
      } catch {
        // Ignore stream teardown errors.
      }
      try {
        conn.end();
      } catch {
        // Ignore connection teardown errors.
      }
      this.emit({ sessionId, type, message });
    };

    conn.on('error', (error: Error) => finish('error', describeSshError(error, sshTargetLabel(integration))));
    conn.on('end', () => finish('exit', 'Connexion fermée par le serveur.'));
    conn.on('close', () => finish('exit'));

    try {
      conn.shell({ term: 'xterm-256color', cols, rows }, (error, stream) => {
        if (error) {
          finish('error', describeSshError(error, sshTargetLabel(integration)));
          return;
        }
        if (session.closed) {
          stream.close();
          return;
        }
        session.stream = stream;
        stream.on('data', (chunk: Buffer) => {
          if (session.closed) return;
          this.emit({ sessionId, type: 'data', data: chunk.toString('utf8') });
        });
        stream.on('close', () => finish('exit', 'Session terminée.'));
        stream.on('error', (streamError: Error) => finish('error', `Terminal SSH : ${streamError.message}`));
      });
    } catch (error) {
      finish('error', describeSshError(error, sshTargetLabel(integration)));
    }

    return { sessionId };
  }

  write(sessionId: string, data: string): void {
    const session = this.sessions.get(sessionId);
    if (!session || session.closed || !session.stream) return;
    if (typeof data !== 'string' || data.length === 0 || data.length > 65536) return;
    try {
      session.stream.write(data);
    } catch {
      // Le flux a pu se fermer entre la vérification et l’écriture : la fin de session est déjà signalée.
    }
  }

  resize(sessionId: string, colsRaw: number, rowsRaw: number): void {
    const session = this.sessions.get(sessionId);
    if (!session || session.closed || !session.stream) return;
    const cols = clampInt(colsRaw, 20, 400, 100);
    const rows = clampInt(rowsRaw, 5, 200, 30);
    try {
      session.stream.setWindow(rows, cols, 0, 0);
    } catch {
      // The stream may have closed between the check and the resize.
    }
  }

  close(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    if (session.closed) {
      this.sessions.delete(sessionId);
      return;
    }
    session.closed = true;
    this.sessions.delete(sessionId);
    try {
      session.stream?.close();
    } catch {
      // Ignore.
    }
    try {
      session.conn.end();
    } catch {
      // Ignore.
    }
    this.emit({ sessionId, type: 'exit', message: 'Session fermée.' });
  }

  closeForIntegration(integrationId: string): void {
    for (const [sessionId, session] of this.sessions) {
      if (session.integration.id === integrationId) this.close(sessionId);
    }
  }

  closeAll(): void {
    for (const sessionId of Array.from(this.sessions.keys())) this.close(sessionId);
  }
}
