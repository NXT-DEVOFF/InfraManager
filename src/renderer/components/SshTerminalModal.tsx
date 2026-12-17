import { useEffect, useRef, useState } from 'react';
import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import { RotateCw, SquareTerminal } from 'lucide-react';
import type { IntegrationPublic, SshEvent } from '../../shared/types';
import { Modal, ModalCloseButton } from './Modal';

type TerminalStatus = 'connecting' | 'connected' | 'closed' | 'error';

interface SshTerminalModalProps {
  integration: IntegrationPublic;
  onClose: () => void;
}

function sanitizeMessage(message: string): string {
  return message.replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 400);
}

function targetLabel(integration: IntegrationPublic): string {
  const user = typeof integration.config.username === 'string' ? integration.config.username : 'utilisateur';
  const host = typeof integration.config.host === 'string' ? integration.config.host : 'hôte';
  const port = integration.config.port !== undefined ? String(integration.config.port) : '22';
  return `${user}@${host}:${port}`;
}

const STATUS_LABELS: Record<TerminalStatus, string> = {
  connecting: 'Connexion…',
  connected: 'Connectée',
  closed: 'Déconnectée',
  error: 'Erreur',
};

export function SshTerminalModal({ integration, onClose }: SshTerminalModalProps) {
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<TerminalStatus>('connecting');
  const [error, setError] = useState('');
  const target = targetLabel(integration);

  return (
    <Modal onClose={onClose} size="lg" className="console-modal ssh-modal" labelledBy="ssh-title" bodyClassName="console-modal-body">
      <div className="console-header">
        <span className="console-header-icon"><SquareTerminal size={20} /></span>
        <div className="grow">
          <div className="console-eyebrow">Accès SSH · Terminal interactif</div>
          <h2 id="ssh-title" className="console-title">Terminal — {integration.name}</h2>
          <div className="console-subline">
            <code>{target}</code>
          </div>
        </div>
        <div className={`console-status console-status-${status === 'connected' ? 'ready' : status === 'connecting' ? 'connecting' : status === 'closed' ? 'closed' : 'error'}`}>
          <span className="console-status-dot" />
          {STATUS_LABELS[status]}
        </div>
        <button
          type="button"
          className="icon-btn"
          onClick={() => setAttempt((value) => value + 1)}
          disabled={status === 'connecting'}
          title="Reconnecter le terminal"
          aria-label="Reconnecter le terminal"
        >
          <RotateCw size={16} className={status === 'connecting' ? 'spin' : ''} />
        </button>
        <ModalCloseButton onClose={onClose} />
      </div>

      {error ? (
        <div className="console-error-bar" role="alert">
          <span>{error}</span>
          {status !== 'connecting' ? (
            <button type="button" className="btn btn-secondary btn-xs" onClick={() => setAttempt((value) => value + 1)}>
              Réessayer
            </button>
          ) : null}
        </div>
      ) : null}

      <TerminalView
        key={attempt}
        integrationId={integration.id}
        target={target}
        onStatus={setStatus}
        onError={setError}
      />

      <div className="console-footnote">
        Session SSH chiffrée directement entre ce PC et le serveur. Tapez <code>exit</code> ou fermez cette fenêtre pour terminer la session.
      </div>
    </Modal>
  );
}

interface TerminalViewProps {
  integrationId: string;
  target: string;
  onStatus: (status: TerminalStatus) => void;
  onError: (message: string) => void;
}

function TerminalView({ integrationId, target, onStatus, onError }: TerminalViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const callbacksRef = useRef({ onStatus, onError });
  callbacksRef.current = { onStatus, onError };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let disposed = false;
    let sessionId: string | null = null;
    const pending: SshEvent[] = [];

    const term = new Terminal({
      cursorBlink: true,
      cursorStyle: 'bar',
      fontFamily: '"JetBrains Mono Variable", "Cascadia Code", Consolas, monospace',
      fontSize: 13,
      lineHeight: 1.35,
      letterSpacing: 0,
      scrollback: 6000,
      theme: {
        background: '#08080A',
        foreground: '#D4D4D8',
        cursor: '#E5484D',
        cursorAccent: '#08080A',
        selectionBackground: 'rgba(229, 72, 77, 0.3)',
        black: '#111113',
        red: '#F87171',
        green: '#34D399',
        yellow: '#FBBF24',
        blue: '#60A5FA',
        magenta: '#C084FC',
        cyan: '#22D3EE',
        white: '#E4E4E7',
        brightBlack: '#71717A',
        brightRed: '#FCA5A5',
        brightGreen: '#6EE7B7',
        brightYellow: '#FDE68A',
        brightBlue: '#93C5FD',
        brightMagenta: '#D8B4FE',
        brightCyan: '#67E8F9',
        brightWhite: '#F8FAFC',
      },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(container);
    try {
      fit.fit();
    } catch {
      // The modal layout may not be measured yet; the ResizeObserver will retry.
    }
    callbacksRef.current.onStatus('connecting');
    callbacksRef.current.onError('');
    term.writeln(`\x1b[90mConnexion SSH vers ${target}…\x1b[0m`);

    const safeFit = () => {
      if (disposed) return;
      try {
        fit.fit();
      } catch {
        // Ignore fit errors while the modal is animating.
      }
    };

    const applyEvent = (event: SshEvent) => {
      if (event.type === 'data' && typeof event.data === 'string') {
        term.write(event.data);
        return;
      }
      if (event.type === 'error') {
        const message = sanitizeMessage(event.message ?? 'Erreur SSH.');
        callbacksRef.current.onError(message);
        callbacksRef.current.onStatus('error');
        term.writeln(`\r\n\x1b[31m${message}\x1b[0m`);
        return;
      }
      if (event.type === 'exit') {
        if (event.message) term.writeln(`\r\n\x1b[90m${sanitizeMessage(event.message)}\x1b[0m`);
        callbacksRef.current.onStatus('closed');
      }
    };

    const unsubscribe = window.infra.onSshEvent((event) => {
      if (disposed) return;
      if (!sessionId) {
        pending.push(event);
        return;
      }
      if (event.sessionId !== sessionId) return;
      applyEvent(event);
    });

    const dataDisposable = term.onData((data) => {
      if (sessionId) window.infra.writeSshTerminal(sessionId, data);
    });

    let resizeFrame = 0;
    const resizeObserver = new ResizeObserver(() => {
      cancelAnimationFrame(resizeFrame);
      resizeFrame = requestAnimationFrame(() => {
        if (disposed) return;
        safeFit();
        if (sessionId) window.infra.resizeSshTerminal(sessionId, term.cols, term.rows);
      });
    });
    resizeObserver.observe(container);

    void document.fonts?.ready.then(() => {
      if (disposed) return;
      safeFit();
      if (sessionId) window.infra.resizeSshTerminal(sessionId, term.cols, term.rows);
    });

    window.infra
      .openSshTerminal(integrationId, term.cols || 100, term.rows || 30)
      .then((result) => {
        if (disposed) {
          window.infra.closeSshTerminal(result.sessionId);
          return;
        }
        sessionId = result.sessionId;
        callbacksRef.current.onStatus('connected');
        window.infra.resizeSshTerminal(result.sessionId, term.cols, term.rows);
        const queued = pending.splice(0, pending.length);
        for (const event of queued) {
          if (event.sessionId === sessionId) applyEvent(event);
        }
        safeFit();
        term.focus();
      })
      .catch((openError: unknown) => {
        if (disposed) return;
        const message = sanitizeMessage(openError instanceof Error ? openError.message : 'Connexion SSH impossible.');
        callbacksRef.current.onError(message);
        callbacksRef.current.onStatus('error');
        term.writeln(`\r\n\x1b[31m${message}\x1b[0m`);
      });

    return () => {
      disposed = true;
      cancelAnimationFrame(resizeFrame);
      resizeObserver.disconnect();
      dataDisposable.dispose();
      unsubscribe();
      if (sessionId) window.infra.closeSshTerminal(sessionId);
      term.dispose();
    };
  }, [integrationId, target]);

  return <div className="ssh-terminal-host" ref={containerRef} aria-label="Terminal SSH interactif" />;
}
