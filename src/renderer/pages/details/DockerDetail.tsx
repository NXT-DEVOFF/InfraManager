import { useMemo, useState } from 'react';
import {
  Container as ContainerIcon,
  Cpu,
  Package,
  Play,
  Power,
  RotateCw,
  Search,
  ScrollText,
  X,
} from 'lucide-react';
import type { DockerContainer, DockerData } from '../../../shared/types';
import { useConfirm } from '../../components/Confirm';
import { DockerLogsModal } from '../../components/DockerLogsModal';
import { Badge, EmptyBlock, SectionHeader, StatCard } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { formatBytes, pluralize, type Tone } from '../../lib/format';
import type { DetailProps } from './types';

type DockerFilter = 'all' | 'running' | 'stopped';

function containerStateMeta(state: string): { label: string; tone: Tone } {
  switch (state) {
    case 'running':
      return { label: 'En cours', tone: 'success' };
    case 'exited':
    case 'created':
    case 'dead':
      return { label: 'Arrêté', tone: 'neutral' };
    case 'restarting':
      return { label: 'Redémarrage…', tone: 'warning' };
    case 'paused':
      return { label: 'En pause', tone: 'warning' };
    case 'removing':
      return { label: 'Suppression…', tone: 'muted' };
    default:
      return { label: state || 'Inconnu', tone: 'muted' };
  }
}

export function DockerDetail({ integration, data, onRefresh, onRefreshLater, refreshing }: DetailProps<DockerData>) {
  const confirm = useConfirm();
  const pushToast = useToast();
  const [filter, setFilter] = useState<DockerFilter>('all');
  const [query, setQuery] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [logsTarget, setLogsTarget] = useState<DockerContainer | null>(null);

  const summary = useMemo(() => {
    const running = data.containers.filter((container) => container.state === 'running').length;
    return { running, stopped: data.containers.length - running };
  }, [data.containers]);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return data.containers.filter((container) => {
      if (filter === 'running' && container.state !== 'running') return false;
      if (filter === 'stopped' && container.state === 'running') return false;
      if (!term) return true;
      return `${container.name} ${container.image} ${container.id} ${container.ports.join(' ')} ${container.statusText}`.toLowerCase().includes(term);
    });
  }, [data.containers, filter, query]);

  const activeLogsContainer = logsTarget ? data.containers.find((container) => container.id === logsTarget.id) ?? logsTarget : null;

  const runAction = async (container: DockerContainer, verb: 'start' | 'stop' | 'restart') => {
    if (busyKey) return;
    if (verb !== 'start') {
      const accepted = await confirm(
        verb === 'stop'
          ? {
              title: `Arrêter « ${container.name} » ?`,
              message: 'Le conteneur va être arrêté. Les services qu’il expose seront indisponibles jusqu’à son prochain démarrage.',
              confirmLabel: 'Arrêter le conteneur',
              tone: 'warning',
            }
          : {
              title: `Redémarrer « ${container.name} » ?`,
              message: 'Le conteneur va redémarrer. Les services qu’il expose seront brièvement indisponibles.',
              confirmLabel: 'Redémarrer',
              tone: 'warning',
            },
      );
      if (!accepted) return;
    }
    setBusyKey(`${container.id}:${verb}`);
    try {
      const response = await window.infra.action({
        integrationId: integration.id,
        action: `container.${verb}`,
        params: { containerId: container.id, containerName: container.name },
      });
      pushToast('success', 'Action transmise à Docker', response.message);
      onRefreshLater();
    } catch (error) {
      pushToast('error', 'Action Docker refusée', error instanceof Error ? error.message : 'Docker n’a pas accepté la demande.');
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="detail-stack">
      <div className="stats-grid">
        <StatCard
          label="Conteneurs actifs"
          value={`${summary.running}/${data.containers.length}`}
          sub={data.containers.length === 0 ? 'Aucun conteneur sur cet hôte' : summary.stopped > 0 ? `${summary.stopped} arrêté(s) ou en pause` : 'Tous les conteneurs tournent'}
          icon={<ContainerIcon size={18} />}
          tone={summary.stopped > 0 ? 'warning' : 'success'}
        />
        <StatCard
          label="Images locales"
          value={data.images ?? '—'}
          sub="Images téléchargées sur l’hôte"
          icon={<Package size={18} />}
          tone="info"
        />
        <StatCard
          label="Moteur Docker"
          value={data.version ? `v${data.version}` : '—'}
          sub={data.hostName ? `Hôte ${data.hostName}` : 'Docker Engine'}
          icon={<ContainerIcon size={18} />}
          tone="accent"
        />
        <StatCard
          label="Ressources de l’hôte"
          value={data.cpus ? `${data.cpus} vCPU` : '—'}
          sub={`${data.memoryTotal ? formatBytes(data.memoryTotal) + ' de RAM' : 'Mémoire inconnue'}${data.os ? ` · ${data.os}` : ''}`}
          icon={<Cpu size={18} />}
          tone="warning"
        />
      </div>

      <section className="card table-card">
        <div className="table-card-head">
          <SectionHeader
            title="Conteneurs"
            subtitle={
              data.containers.length === 0
                ? 'Aucun conteneur détecté'
                : `${pluralize(data.containers.length, 'conteneur')} · ${summary.running} en cours d’exécution`
            }
            icon={<ContainerIcon size={17} />}
          />
          {data.containers.length > 0 ? (
            <div className="table-tools">
              <div className="filter-pills" role="tablist" aria-label="Filtrer les conteneurs par état">
                {([
                  { value: 'all', label: 'Tous' },
                  { value: 'running', label: 'Actifs' },
                  { value: 'stopped', label: 'Inactifs' },
                ] as { value: DockerFilter; label: string }[]).map((tab) => (
                  <button
                    key={tab.value}
                    type="button"
                    role="tab"
                    aria-selected={filter === tab.value}
                    className={`filter-pill ${filter === tab.value ? 'active' : ''}`}
                    onClick={() => setFilter(tab.value)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <div className="search-field search-field-sm">
                <Search size={14} className="search-field-icon" />
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Rechercher un conteneur…"
                  aria-label="Rechercher un conteneur"
                />
                {query ? (
                  <button type="button" className="search-clear" onClick={() => setQuery('')} aria-label="Effacer la recherche">
                    <X size={13} />
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>

        {data.containers.length === 0 ? (
          <EmptyBlock
            icon={<ContainerIcon size={24} />}
            title="Aucun conteneur sur cet hôte"
            text="Démarrez un conteneur avec docker run ou docker compose, puis actualisez pour le voir apparaître ici."
            action={
              <button type="button" className="btn btn-secondary btn-sm" onClick={onRefresh} disabled={refreshing}>
                <RotateCw size={14} className={refreshing ? 'spin' : ''} /> Actualiser
              </button>
            }
          />
        ) : filtered.length === 0 ? (
          <EmptyBlock
            icon={<Search size={22} />}
            title="Aucun conteneur ne correspond"
            text="Modifiez le filtre ou la recherche pour retrouver vos conteneurs."
            action={
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setFilter('all'); setQuery(''); }}>
                Réinitialiser
              </button>
            }
          />
        ) : (
          <div className="table-scroll">
            <table className="data-table docker-table">
              <thead>
                <tr>
                  <th>Conteneur</th>
                  <th>Image</th>
                  <th>État</th>
                  <th>Ports exposés</th>
                  <th className="th-actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((container) => {
                  const stateMeta = containerStateMeta(container.state);
                  const busyVerb = (['start', 'stop', 'restart'] as const).find((verb) => busyKey === `${container.id}:${verb}`);
                  const busy = Boolean(busyVerb);
                  const isRunning = container.state === 'running';
                  const isStopped = ['exited', 'created', 'dead'].includes(container.state);
                  return (
                    <tr key={container.id} className={busy ? 'row-busy' : ''}>
                      <td>
                        <div className="resource-cell">
                          <span className={`resource-icon resource-icon-docker ${isRunning ? 'is-running' : ''}`}>
                            <ContainerIcon size={16} />
                          </span>
                          <div className="resource-info">
                            <div className="resource-name">{container.name}</div>
                            <div className="resource-meta"><span className="mono">{container.id.slice(0, 12)}</span></div>
                          </div>
                        </div>
                      </td>
                      <td><span className="mono muted-text cell-ellipsis" title={container.image}>{container.image}</span></td>
                      <td>
                        <div className="state-cell">
                          <Badge tone={stateMeta.tone}>{stateMeta.label}</Badge>
                          <span className="cell-sub" title={container.statusText}>{container.statusText}</span>
                        </div>
                      </td>
                      <td>
                        {container.ports.length === 0 ? (
                          <span className="muted-text">—</span>
                        ) : (
                          <div className="port-list">
                            {container.ports.slice(0, 2).map((port) => <span key={port} className="port-chip mono">{port}</span>)}
                            {container.ports.length > 2 ? <span className="port-more" title={container.ports.slice(2).join(', ')}>+{container.ports.length - 2}</span> : null}
                          </div>
                        )}
                      </td>
                      <td>
                        <div className="row-actions">
                          <button
                            type="button"
                            className="table-action-btn is-console"
                            title="Voir les journaux"
                            aria-label={`Voir les journaux de ${container.name}`}
                            onClick={() => setLogsTarget(container)}
                          >
                            <ScrollText size={15} />
                          </button>
                          {busy ? (
                            <span className="row-working"><span className="mini-spinner" /> Envoi…</span>
                          ) : isRunning ? (
                            <>
                              <button type="button" className="table-action-btn is-restart" title="Redémarrer" aria-label={`Redémarrer ${container.name}`} onClick={() => void runAction(container, 'restart')}>
                                <RotateCw size={15} />
                              </button>
                              <button type="button" className="table-action-btn is-stop" title="Arrêter" aria-label={`Arrêter ${container.name}`} onClick={() => void runAction(container, 'stop')}>
                                <Power size={15} />
                              </button>
                            </>
                          ) : isStopped ? (
                            <button type="button" className="btn btn-start btn-xs" onClick={() => void runAction(container, 'start')}>
                              <Play size={13} /> Démarrer
                            </button>
                          ) : (
                            <span className="row-working">Indisponible</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="table-footnote">
          <span>Les actions sont envoyées directement à l’API Docker Engine de l’hôte configuré.</span>
          <span>{data.architecture ? `Architecture ${data.architecture}` : ''}</span>
        </div>
      </section>

      {activeLogsContainer ? (
        <DockerLogsModal
          integration={integration}
          container={activeLogsContainer}
          onClose={() => setLogsTarget(null)}
        />
      ) : null}
    </div>
  );
}
