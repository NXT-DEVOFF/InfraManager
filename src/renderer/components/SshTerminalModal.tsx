import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import { Clipboard, Copy, RotateCw, SquareTerminal } from 'lucide-react';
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

const MENU_MARGIN = 8;
const MENU_WIDTH = 190;
const MENU_HEIGHT = 92;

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
  const [hint, setHint] = useState('');
  const hintTimer = useRef(0);
  const target = targetLabel(integration);

  const showHint = useCallback((message: string) => {
    window.clearTimeout(hintTimer.current);
    setHint(message);
    hintTimer.current = window.setTimeout(() => setHint(''), 3600);
  }, []);

  useEffect(() => () => window.clearTimeout(hintTimer.current), []);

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
        onHint={showHint}
      />

      <div className="console-footnote">
        {hint ? (
          <span role="status">{hint}</span>
        ) : (
          <>
            Session SSH chiffrée directement entre ce PC et le serveur. Collez vos commandes avec <code>Ctrl+V</code> ou un clic droit. Tapez <code>exit</code> ou fermez cette fenêtre pour terminer la session.
          </>
        )}
      </div>
    </Modal>
  );
}

interface TerminalViewProps {
  integrationId: string;
  target: string;
  onStatus: (status: TerminalStatus) => void;
  onError: (message: string) => void;
  onHint: (message: string) => void;
}

interface TerminalMenuState {
  x: number;
  y: number;
  canCopy: boolean;
}

function TerminalView({ integrationId, target, onStatus, onError, onHint }: TerminalViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const readyRef = useRef(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [menu, setMenu] = useState<TerminalMenuState | null>(null);
  const callbacksRef = useRef({ onStatus, onError, onHint });
  callbacksRef.current = { onStatus, onError, onHint };

  const pasteFromClipboard = useCallback(async () => {
    const term = termRef.current;
    if (!term) return;
    if (!readyRef.current) {
      callbacksRef.current.onHint('Le terminal n’est pas connecté : collage impossible.');
      term.focus();
      return;
    }
    try {
      const text = await window.infra.readClipboardText();
      if (termRef.current !== term) return;
      if (!text) {
        callbacksRef.current.onHint('Le presse-papiers ne contient aucun texte.');
        return;
      }
      term.paste(text);
    } catch (pasteError) {
      if (termRef.current !== term) return;
      const message = pasteError instanceof Error ? pasteError.message : 'Lecture du presse-papiers impossible.';
      callbacksRef.current.onHint(`Collage impossible : ${sanitizeMessage(message)}`);
    } finally {
      if (termRef.current === term) term.focus();
    }
  }, []);

  const copySelection = useCallback(async () => {
    const term = termRef.current;
    if (!term) return;
    const selection = term.getSelection();
    if (!selection) {
      term.focus();
      return;
    }
    try {
      await window.infra.copyText(selection);
      if (termRef.current !== term) return;
      callbacksRef.current.onHint('Sélection copiée dans le presse-papiers.');
    } catch (copyError) {
      if (termRef.current !== term) return;
      const message = copyError instanceof Error ? copyError.message : 'Écriture dans le presse-papiers impossible.';
      callbacksRef.current.onHint(`Copie impossible : ${sanitizeMessage(message)}`);
    } finally {
      if (termRef.current === term) term.focus();
    }
  }, []);

  useEffect(() => {
    if (!menu) return;
    const menuElement = menuRef.current;
    menuElement?.querySelector<HTMLButtonElement>('button')?.focus();
    const closeOnPointer = (event: MouseEvent) => {
      if (menuElement && event.target instanceof Node && menuElement.contains(event.target)) return;
      setMenu(null);
    };
    const handleMenuKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        setMenu(null);
        termRef.current?.focus();
        return;
      }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      if (!menuElement) return;
      const items = Array.from(menuElement.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
      if (items.length === 0) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement);
      const nextIndex = currentIndex === -1 ? (event.key === 'ArrowDown' ? 0 : items.length - 1) : (currentIndex + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items[nextIndex].focus();
    };
    const closeMenu = () => setMenu(null);
    window.addEventListener('mousedown', closeOnPointer, true);
    window.addEventListener('keydown', handleMenuKey, true);
    window.addEventListener('blur', closeMenu);
    window.addEventListener('resize', closeMenu);
    return () => {
      window.removeEventListener('mousedown', closeOnPointer, true);
      window.removeEventListener('keydown', handleMenuKey, true);
      window.removeEventListener('blur', closeMenu);
      window.removeEventListener('resize', closeMenu);
    };
  }, [menu]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let disposed = false;
    let sessionId: string | null = null;
    readyRef.current = false;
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
    termRef.current = term;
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
        readyRef.current = false;
        const message = sanitizeMessage(event.message ?? 'Erreur SSH.');
        callbacksRef.current.onError(message);
        callbacksRef.current.onStatus('error');
        term.writeln(`\r\n\x1b[31m${message}\x1b[0m`);
        return;
      }
      if (event.type === 'exit') {
        readyRef.current = false;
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
      if (!sessionId || data.length === 0) return;
      // Un collage peut dépasser la taille acceptée par un message IPC : on découpe sans perdre l’ordre.
      const CHUNK_SIZE = 32_768;
      for (let offset = 0; offset < data.length; offset += CHUNK_SIZE) {
        window.infra.writeSshTerminal(sessionId, data.slice(offset, offset + CHUNK_SIZE));
      }
    });

    // Collage clavier : xterm.js ne reçoit pas le collage natif sans menu Electron, on lit le presse-papiers nous-mêmes.
    const handlePasteKey = (event: KeyboardEvent) => {
      const ctrlPaste = event.ctrlKey && !event.altKey && !event.metaKey && (event.code === 'KeyV' || event.key.toLowerCase() === 'v');
      const insertPaste = event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey && event.key === 'Insert';
      if (!ctrlPaste && !insertPaste) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.repeat) return;
      void pasteFromClipboard();
    };
    container.addEventListener('keydown', handlePasteKey, true);

    const handleContextMenu = (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      const x = Math.max(MENU_MARGIN, Math.min(event.clientX, window.innerWidth - MENU_WIDTH - MENU_MARGIN));
      const y = Math.max(MENU_MARGIN, Math.min(event.clientY, window.innerHeight - MENU_HEIGHT - MENU_MARGIN));
      setMenu({ x, y, canCopy: term.hasSelection() });
    };
    container.addEventListener('contextmenu', handleContextMenu, true);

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
        readyRef.current = true;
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
      readyRef.current = false;
      cancelAnimationFrame(resizeFrame);
      resizeObserver.disconnect();
      container.removeEventListener('keydown', handlePasteKey, true);
      container.removeEventListener('contextmenu', handleContextMenu, true);
      dataDisposable.dispose();
      unsubscribe();
      if (sessionId) window.infra.closeSshTerminal(sessionId);
      if (termRef.current === term) termRef.current = null;
      term.dispose();
    };
  }, [integrationId, target, pasteFromClipboard]);

  return (
    <>
      <div className="ssh-terminal-host" ref={containerRef} aria-label="Terminal SSH interactif" />
      {menu
        ? createPortal(
            <div
              ref={menuRef}
              className="terminal-menu"
              role="menu"
              aria-label="Actions du terminal"
              style={{ left: menu.x, top: menu.y }}
              onContextMenu={(event) => event.preventDefault()}
            >
              <button
                type="button"
                role="menuitem"
                className="terminal-menu-item"
                onClick={() => {
                  setMenu(null);
                  void pasteFromClipboard();
                }}
              >
                <Clipboard size={14} />
                Coller
                <span className="terminal-menu-shortcut">Ctrl+V</span>
              </button>
              {menu.canCopy ? (
                <button
                  type="button"
                  role="menuitem"
                  className="terminal-menu-item"
                  onClick={() => {
                    setMenu(null);
                    void copySelection();
                  }}
                >
                  <Copy size={14} />
                  Copier
                </button>
              ) : null}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
