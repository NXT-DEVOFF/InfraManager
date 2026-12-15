import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowDown, RotateCw, Send, SquareTerminal } from 'lucide-react';
import type { IntegrationPublic, PanelProvider, PanelServer, ServerState } from '../../shared/types';
import { KIND_META } from '../catalog';
import { serverStateMeta } from '../lib/format';
import { Modal, ModalCloseButton } from './Modal';
import { Badge, Spinner } from './ui';
import { useToast } from './Toast';

const PROVIDER_LABELS: Record<PanelProvider, string> = {
  pterodactyl: 'Pterodactyl',
  calagopus: 'Calagopus',
  feather: 'FeatherPanel',
};

interface ServerConsoleModalProps {
  integration: IntegrationPublic;
  server: PanelServer;
  provider: PanelProvider;
  onClose: () => void;
}

type ConsoleStatus = 'connecting' | 'ready' | 'error' | 'closed';

const MAX_LINES = 1200;

export function ServerConsoleModal({ integration, server, provider, onClose }: ServerConsoleModalProps) {
  const pushToast = useToast();
  const [lines, setLines] = useState<string[]>([]);
  const [status, setStatus] = useState<ConsoleStatus>('connecting');
  const [error, setError] = useState('');
  const [mode, setMode] = useState<'stream' | 'poll' | null>(null);
  const [serverState, setServerState] = useState<ServerState>(server.state);
  const [command, setCommand] = useState('');
  const [sending, setSending] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [atBottom, setAtBottom] = useState(true);
  const logRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const atBottomRef = useRef(true);

  useEffect(() => {
    let disposed = false;
    setLines([]);
    setError('');
    setStatus('connecting');
    setMode(null);
    setServerState(server.state);
    atBottomRef.current = true;
    setAtBottom(true);

    const unsubscribe = window.infra.onConsoleEvent((event) => {
      if (disposed || event.integrationId !== integration.id || event.serverId !== server.id) return;
      if (event.type === 'lines' && event.lines) {
        const nextLines = event.lines;
        if (event.replace) setError('');
        setLines((previous) => {
          if (event.replace) return nextLines.slice(-MAX_LINES);
          return [...previous, ...nextLines].slice(-MAX_LINES);
        });
      } else if (event.type === 'status' && event.state) {
        setServerState(event.state);
      } else if (event.type === 'error') {
        setError(event.message ?? 'Erreur de console.');
        setStatus((current) => (current === 'connecting' ? 'error' : current));
      } else if (event.type === 'closed') {
        setStatus((current) => (current === 'error' ? current : 'closed'));
      }
    });

    void window.infra
      .openServerConsole(integration.id, server.id)
      .then((result) => {
        if (disposed) return;
        setMode(result.mode);
        setStatus('ready');
        inputRef.current?.focus();
      })
      .catch((openError: unknown) => {
        if (disposed) return;
        setStatus('error');
        setError(openError instanceof Error ? openError.message : 'Impossible d’ouvrir la console.');
      });

    return () => {
      disposed = true;
      unsubscribe();
      void window.infra.closeServerConsole(integration.id, server.id).catch(() => undefined);
    };
  }, [integration.id, server.id, attempt]);

  useEffect(() => {
    const element = logRef.current;
    if (element && atBottomRef.current) element.scrollTop = element.scrollHeight;
  }, [lines]);

  const handleScroll = () => {
    const element = logRef.current;
    if (!element) return;
    const nearBottom = element.scrollHeight - element.scrollTop - element.clientHeight < 48;
    atBottomRef.current = nearBottom;
    setAtBottom(nearBottom);
  };

  const scrollToBottom = () => {
    const element = logRef.current;
    if (!element) return;
    element.scrollTop = element.scrollHeight;
    atBottomRef.current = true;
    setAtBottom(true);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = command.trim();
    if (!trimmed || sending || status !== 'ready') return;
    setSending(true);
    try {
      await window.infra.sendServerCommand(integration.id, server.id, trimmed);
      setCommand('');
      window.setTimeout(() => inputRef.current?.focus(), 0);
    } catch (sendError) {
      pushToast('error', 'Commande refusée', sendError instanceof Error ? sendError.message : 'Envoi impossible.');
    } finally {
      setSending(false);
    }
  };

  const kindMeta = KIND_META[integration.kind];
  const stateMeta = serverStateMeta(serverState);
  const ready = status === 'ready';
  const statusLabel =
    status === 'connecting' ? 'Connexion…' : status === 'ready' ? (mode === 'poll' ? 'Synchronisation active' : 'Flux en direct') : status === 'error' ? 'Erreur' : 'Déconnectée';

  return (
    <Modal onClose={onClose} size="lg" className="console-modal" labelledBy="console-title" bodyClassName="console-modal-body">
      <div className="console-header">
        <span className="console-header-icon"><SquareTerminal size={20} /></span>
        <div className="grow">
          <div className="console-eyebrow">Console de jeu · {kindMeta.label}</div>
          <h2 id="console-title" className="console-title">Console — {server.name}</h2>
          <div className="console-subline">
            <code>{server.identifier}</code>
            <span>·</span>
            <Badge tone={stateMeta.tone}>{stateMeta.label}</Badge>
            {mode === 'poll' ? <span className="console-mode-note">Actualisation toutes les 2,5 s</span> : null}
          </div>
        </div>
        <div className={`console-status console-status-${status}`}>
          <span className="console-status-dot" />
          {statusLabel}
        </div>
        <button
          type="button"
          className="icon-btn"
          onClick={() => setAttempt((value) => value + 1)}
          disabled={status === 'connecting'}
          title="Reconnecter la console"
          aria-label="Reconnecter la console"
        >
          <RotateCw size={16} className={status === 'connecting' ? 'spin' : ''} />
        </button>
        <ModalCloseButton onClose={onClose} />
      </div>

      {error || status === 'closed' ? (
        <div className="console-error-bar" role="alert">
          <span>{error || 'La console a été déconnectée.'}</span>
          {status !== 'connecting' ? (
            <button type="button" className="btn btn-secondary btn-xs" onClick={() => setAttempt((value) => value + 1)}>
              Réessayer
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="console-stage">
        <div className="console-log" ref={logRef} onScroll={handleScroll} role="log" aria-label="Sortie de la console">
          {lines.length === 0 ? (
            <div className="console-empty">
              {status === 'connecting' ? (
                <>
                  <Spinner size={16} /> Connexion à la console…
                </>
              ) : status === 'error' ? (
                'Aucune sortie reçue.'
              ) : status === 'closed' ? (
                'Console déconnectée. Utilisez « Réessayer » pour vous reconnecter.'
              ) : mode === 'poll' ? (
                'Aucun journal disponible pour le moment. Les nouvelles lignes apparaîtront automatiquement.'
              ) : (
                'Console connectée. La sortie du serveur s’affichera ici.'
              )}
            </div>
          ) : (
            lines.map((line, index) => (
              <div className="console-line" key={index}>
                {line || '\u00a0'}
              </div>
            ))
          )}
        </div>
        {!atBottom && lines.length > 0 ? (
          <button type="button" className="console-scroll-btn" onClick={scrollToBottom}>
            <ArrowDown size={14} /> Nouveaux messages
          </button>
        ) : null}
      </div>

      <form className="console-input-row" onSubmit={handleSubmit}>
        <span className="console-prompt" aria-hidden="true">›</span>
        <input
          ref={inputRef}
          className="console-input"
          type="text"
          value={command}
          onChange={(event) => setCommand(event.target.value)}
          placeholder={ready ? 'Écrire une commande serveur, puis Entrée…' : status === 'connecting' ? 'Connexion en cours…' : 'Console indisponible'}
          disabled={!ready}
          maxLength={1024}
          autoComplete="off"
          spellCheck={false}
          aria-label="Commande à envoyer au serveur"
        />
        <button type="submit" className="btn btn-primary btn-sm console-send-btn" disabled={!ready || sending || !command.trim()}>
          {sending ? <Spinner size={14} /> : <Send size={14} />}
          Envoyer
        </button>
      </form>
      <div className="console-footnote">
        {mode === 'poll'
          ? `Les journaux sont lus via l’API ${PROVIDER_LABELS[provider]} toutes les 2,5 secondes.`
          : 'Les commandes sont envoyées au serveur via la connexion temps réel du panneau.'}
        {server.uuid ? ` · UUID ${server.uuid}` : ''}
      </div>
    </Modal>
  );
}
