import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy, RotateCw } from 'lucide-react';
import type { DockerContainer, IntegrationPublic } from '../../shared/types';
import { Modal, ModalCloseButton } from './Modal';
import { Spinner } from './ui';
import { useToast } from './Toast';

interface DockerLogsModalProps {
  integration: IntegrationPublic;
  container: DockerContainer;
  onClose: () => void;
}

export function DockerLogsModal({ integration, container, onClose }: DockerLogsModalProps) {
  const pushToast = useToast();
  const [logs, setLogs] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const logRef = useRef<HTMLPreElement | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await window.infra.action({
        integrationId: integration.id,
        action: 'container.logs',
        params: { containerId: container.id, containerName: container.name },
      });
      const data = (response.data ?? {}) as { logs?: string };
      setLogs(data.logs ?? '');
      window.setTimeout(() => {
        if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
      }, 0);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Impossible de lire les journaux.');
    } finally {
      setLoading(false);
    }
  }, [integration.id, container.id, container.name]);

  useEffect(() => {
    void load();
  }, [load]);

  const copyLogs = async () => {
    if (!logs) return;
    try {
      await window.infra.copyText(logs);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch (copyError) {
      pushToast('error', 'Copie impossible', copyError instanceof Error ? copyError.message : 'Le presse-papiers n’a pas pu être mis à jour.');
    }
  };

  const lineCount = logs ? logs.split('\n').length : 0;

  return (
    <Modal onClose={onClose} size="lg" className="console-modal logs-modal" labelledBy="logs-title" bodyClassName="console-modal-body">
      <div className="console-header">
        <span className="console-header-icon log-icon"><span className="log-icon-glyph">$_</span></span>
        <div className="grow">
          <div className="console-eyebrow">Journaux du conteneur · {lineCount} ligne(s)</div>
          <h2 id="logs-title" className="console-title">{container.name}</h2>
          <div className="console-subline">
            <code>{container.image}</code>
            <span>·</span>
            <code>{container.id.slice(0, 12)}</code>
            <span>·</span>
            <span>{container.statusText}</span>
          </div>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void copyLogs()} disabled={!logs}>
          {copied ? <Check size={14} /> : <Copy size={14} />}
          {copied ? 'Copié' : 'Copier'}
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={() => void load()}
          disabled={loading}
          title="Recharger les journaux"
          aria-label="Recharger les journaux"
        >
          <RotateCw size={16} className={loading ? 'spin' : ''} />
        </button>
        <ModalCloseButton onClose={onClose} />
      </div>

      {error ? (
        <div className="console-error-bar" role="alert">
          <span>{error}</span>
          <button type="button" className="btn btn-secondary btn-xs" onClick={() => void load()}>Réessayer</button>
        </div>
      ) : null}

      <div className="console-stage">
        <pre className="console-log docker-log" ref={logRef}>
          {loading ? (
            <span className="console-empty"><Spinner size={16} /> Chargement des 300 dernières lignes…</span>
          ) : logs ? (
            logs
          ) : (
            <span className="console-empty">Aucun journal disponible pour ce conteneur.</span>
          )}
        </pre>
      </div>
      <div className="console-footnote">
        Les 300 dernières lignes stdout et stderr sont affichées. Les séquences de couleur ANSI sont retirées pour rester lisibles.
      </div>
    </Modal>
  );
}
