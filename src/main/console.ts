import WebSocket, { type RawData } from 'ws';
import type { ConsoleEvent, IntegrationRecord, OpenConsoleResult, PanelProvider } from '../shared/types';
import { safeString } from './http';
import { calagopusSendCommand, calagopusServerLogs } from './adapters/calagopus';
import { featherSendCommand, featherServerLogs } from './adapters/feather';
import { normalizeServerState } from './adapters/panelShared';
import { pterodactylConsoleCredentials } from './adapters/pterodactyl';

const ANSI_PATTERN = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;

function cleanLine(line: string): string {
  return line.replace(ANSI_PATTERN, '').replace(/\r/g, '');
}

function cleanLogLines(rawLines: string[]): string[] {
  const lines: string[] = [];
  for (const raw of rawLines) {
    for (const part of String(raw).replace(/\r\n/g, '\n').split('\n')) {
      lines.push(cleanLine(part));
    }
  }
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  return lines.slice(-500);
}

interface ConsoleSession {
  key: string;
  integrationId: string;
  serverId: string;
  provider: PanelProvider;
  mode: 'stream' | 'poll';
  closed: boolean;
  close: () => void;
  send: (command: string) => void;
}

interface PendingStream {
  resolve: () => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

function sessionKey(integrationId: string, serverId: string): string {
  return `${integrationId}:${serverId}`;
}

export class ConsoleManager {
  private sessions = new Map<string, ConsoleSession>();

  constructor(private readonly emit: (event: ConsoleEvent) => void) {}

  private emitEvent(integrationId: string, serverId: string, partial: Omit<ConsoleEvent, 'integrationId' | 'serverId'>): void {
    this.emit({ integrationId, serverId, ...partial });
  }

  async open(integration: IntegrationRecord, serverId: string): Promise<OpenConsoleResult> {
    if (!serverId) throw new Error('Serveur invalide.');
    const provider = integration.kind;
    if (provider !== 'pterodactyl' && provider !== 'calagopus' && provider !== 'feather') {
      throw new Error('La console n’est disponible que pour les panneaux de jeux.');
    }
    const key = sessionKey(integration.id, serverId);
    this.closeSession(key, false);

    if (provider === 'pterodactyl') {
      await this.openPterodactyl(integration, serverId, key);
      return { mode: 'stream' };
    }

    const session: ConsoleSession = {
      key,
      integrationId: integration.id,
      serverId,
      provider,
      mode: 'poll',
      closed: false,
      close: () => undefined,
      send: () => undefined,
    };
    const fetchLogs = async (): Promise<string[]> => {
      const lines = provider === 'feather'
        ? await featherServerLogs(integration, serverId)
        : await calagopusServerLogs(integration, serverId);
      return cleanLogLines(lines);
    };

    let timer: NodeJS.Timeout | undefined;
    session.close = () => {
      if (session.closed) return;
      session.closed = true;
      if (timer) clearInterval(timer);
    };
    session.send = (command: string) => {
      if (session.closed) throw new Error('La console est fermée.');
      const pendingSend = provider === 'feather'
        ? featherSendCommand(integration, serverId, command)
        : calagopusSendCommand(integration, serverId, command);
      pendingSend.catch(() => undefined);
    };
    // Enregistrée avant la première lecture : une fermeture pendant cet appel est ainsi prise en compte.
    this.sessions.set(key, session);
    try {
      const initial = await fetchLogs();
      if (session.closed) throw new Error('La console a été fermée avant l’ouverture.');
      this.emitEvent(integration.id, serverId, { type: 'lines', lines: initial, replace: true });
    } catch (error) {
      session.close();
      if (this.sessions.get(key) === session) this.sessions.delete(key);
      throw error instanceof Error ? error : new Error('Impossible de lire les journaux du serveur.');
    }

    let lastErrorMessage = '';
    let polling = false;
    timer = setInterval(async () => {
      // Évite d’empiler les requêtes quand le panneau répond lentement.
      if (session.closed || polling) return;
      polling = true;
      try {
        const lines = await fetchLogs();
        if (session.closed) return;
        lastErrorMessage = '';
        this.emitEvent(integration.id, serverId, { type: 'lines', lines, replace: true });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Impossible de lire les journaux du serveur.';
        if (session.closed || message === lastErrorMessage) return;
        lastErrorMessage = message;
        this.emitEvent(integration.id, serverId, { type: 'error', message });
      } finally {
        polling = false;
      }
    }, 2500);

    return { mode: 'poll' };
  }

  private openPterodactyl(integration: IntegrationRecord, serverId: string, key: string): Promise<void> {
    return new Promise<void>((resolvePromise, rejectPromise) => {
      let settled = false;
      let authed = false;
      let closedByUser = false;
      let flushTimer: NodeJS.Timeout | undefined;
      let buffer: string[] = [];
      let ws: WebSocket | undefined;

      const session: ConsoleSession = {
        key,
        integrationId: integration.id,
        serverId,
        provider: 'pterodactyl',
        mode: 'stream',
        closed: false,
        close: () => undefined,
        send: () => undefined,
      };

      const pending: PendingStream = {
        resolve: () => undefined,
        reject: () => undefined,
        timer: setTimeout(() => undefined, 1),
      };

      const flush = () => {
        flushTimer = undefined;
        if (buffer.length === 0 || session.closed) return;
        const lines = buffer;
        buffer = [];
        this.emitEvent(integration.id, serverId, { type: 'lines', lines, replace: false });
      };

      const pushLine = (line: string) => {
        buffer.push(cleanLine(line));
        if (!flushTimer) flushTimer = setTimeout(flush, 80);
      };

      const cleanup = () => {
        if (flushTimer) clearTimeout(flushTimer);
        flushTimer = undefined;
        clearTimeout(pending.timer);
        if (ws) {
          ws.removeAllListeners();
          // Un événement d’erreur peut encore arriver pendant la fermeture du socket : il doit rester écouté.
          ws.on('error', () => undefined);
          if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
            try {
              ws.terminate();
            } catch {
              // Ignore transport errors while cleaning up.
            }
          }
        }
        this.sessions.delete(key);
      };

      const fail = (error: Error, emitError = !settled) => {
        if (!settled) {
          settled = true;
          session.closed = true;
          cleanup();
          rejectPromise(error);
          return;
        }
        if (!session.closed) {
          if (emitError) this.emitEvent(integration.id, serverId, { type: 'error', message: error.message });
          finish(true);
        }
      };

      const finish = (emitClosed: boolean) => {
        if (session.closed) return;
        if (!settled) {
          // Fermeture demandée avant la fin de l’authentification : l’ouverture en attente doit se terminer.
          pending.reject(new Error('La console a été fermée avant la connexion.'));
          return;
        }
        session.closed = true;
        if (buffer.length > 0) {
          const lines = buffer;
          buffer = [];
          this.emitEvent(integration.id, serverId, { type: 'lines', lines, replace: false });
        }
        cleanup();
        if (emitClosed && !closedByUser) {
          this.emitEvent(integration.id, serverId, { type: 'closed' });
        }
      };

      pending.resolve = () => {
        if (settled) return;
        settled = true;
        clearTimeout(pending.timer);
        resolvePromise();
      };
      pending.reject = (error: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(pending.timer);
        session.closed = true;
        cleanup();
        rejectPromise(error);
      };

      session.close = () => {
        closedByUser = true;
        finish(false);
      };
      session.send = (command: string) => {
        if (!authed || !ws || ws.readyState !== WebSocket.OPEN) {
          throw new Error('La console n’est pas encore connectée. Réessayez dans un instant.');
        }
        try {
          ws.send(JSON.stringify({ event: 'send command', args: [command] }), (error) => {
            if (error && !session.closed) {
              this.emitEvent(integration.id, serverId, { type: 'error', message: `Envoi de commande impossible : ${error.message}` });
            }
          });
        } catch {
          throw new Error('La console s’est fermée. Rouvrez-la puis réessayez.');
        }
      };
      this.sessions.set(key, session);

      pending.timer = setTimeout(() => {
        pending.reject(new Error('La console Pterodactyl n’a pas répondu à temps. Vérifiez que le nœud est en ligne.'));
      }, 12000);

      void (async () => {
        let credentials;
        try {
          credentials = await pterodactylConsoleCredentials(integration, serverId);
        } catch (error) {
          pending.reject(error instanceof Error ? error : new Error('Identifiants de console indisponibles.'));
          return;
        }
        if (session.closed) return;
        if (!/^wss?:\/\//i.test(credentials.socketUrl)) {
          pending.reject(new Error('Adresse de console Pterodactyl invalide.'));
          return;
        }
        try {
          ws = new WebSocket(credentials.socketUrl, {
            headers: { Origin: credentials.origin },
            handshakeTimeout: 12000,
          });
        } catch (error) {
          pending.reject(error instanceof Error ? error : new Error('Connexion à la console impossible.'));
          return;
        }

        ws.on('open', () => {
          try {
            ws?.send(JSON.stringify({ event: 'auth', args: [credentials.token] }));
          } catch {
            const message = 'Impossible d’envoyer l’authentification de console.';
            if (!settled) pending.reject(new Error(message));
            else fail(new Error(message), true);
          }
        });

        ws.on('message', (raw: RawData) => {
          let payload: Record<string, unknown>;
          try {
            payload = JSON.parse(raw.toString()) as Record<string, unknown>;
          } catch {
            return;
          }
          const eventName = safeString(payload.event);
          const args = Array.isArray(payload.args) ? payload.args : [];
          if (eventName === 'auth success') {
            authed = true;
            pending.resolve();
            return;
          }
          if (eventName === 'console output') {
            const chunk = safeString(args[0]);
            const parts = chunk.replace(/\r\n/g, '\n').split('\n');
            // A chunk that ends with a newline produces a trailing empty part: drop it so the console does not show blank gaps.
            if (parts.length > 1 && parts[parts.length - 1] === '') parts.pop();
            for (const line of parts) pushLine(line);
            return;
          }
          if (eventName === 'status') {
            const state = normalizeServerState(args[0]);
            if (state !== 'unknown') this.emitEvent(integration.id, serverId, { type: 'status', state });
            return;
          }
          if (eventName === 'token expired') {
            fail(new Error('Session console expirée. Reconnectez la console.'), true);
          }
        });

        ws.on('error', (error: Error) => {
          const message = `Connexion à la console Pterodactyl impossible : ${error.message}`;
          if (!settled) pending.reject(new Error(message));
          else fail(new Error(message), true);
        });

        ws.on('close', () => {
          if (!settled) {
            pending.reject(new Error('Le nœud a fermé la console avant l’authentification.'));
            return;
          }
          finish(true);
        });
      })();
    });
  }

  async sendCommand(integration: IntegrationRecord, serverId: string, command: string): Promise<void> {
    const trimmed = String(command ?? '').replace(/[\r\n]+/g, ' ').trim();
    if (!trimmed) throw new Error('La commande est vide.');
    if (trimmed.length > 1024) throw new Error('La commande est trop longue (1 024 caractères maximum).');
    const key = sessionKey(integration.id, serverId);
    const session = this.sessions.get(key);
    if (!session) throw new Error('La console n’est pas ouverte. Rouvrez-la puis réessayez.');
    if (session.provider !== 'pterodactyl') {
      // REST-based panels: send through the adapter, which surfaces API errors directly.
      if (session.provider === 'feather') {
        await featherSendCommand(integration, serverId, trimmed);
      } else {
        await calagopusSendCommand(integration, serverId, trimmed);
      }
      return;
    }
    session.send(trimmed);
  }

  private closeSession(key: string, emitClosed: boolean): void {
    const session = this.sessions.get(key);
    if (!session) return;
    session.close();
    this.sessions.delete(key);
    if (emitClosed) {
      this.emitEvent(session.integrationId, session.serverId, { type: 'closed' });
    }
  }

  close(integrationId: string, serverId: string): void {
    this.closeSession(sessionKey(integrationId, serverId), false);
  }

  closeIntegration(integrationId: string): void {
    for (const [key, session] of this.sessions) {
      if (session.integrationId === integrationId) {
        session.close();
        this.sessions.delete(key);
      }
    }
  }

  closeAll(): void {
    for (const session of this.sessions.values()) session.close();
    this.sessions.clear();
  }
}

// Exported for potential reuse by the integration registry.
export function isPanelKind(kind: string): kind is PanelProvider {
  return kind === 'pterodactyl' || kind === 'calagopus' || kind === 'feather';
}
