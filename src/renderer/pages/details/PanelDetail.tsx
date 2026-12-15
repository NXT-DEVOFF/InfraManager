import { useMemo, useState } from 'react';
import {
  Activity,
  Boxes,
  Cpu,
  HardDrive,
  MemoryStick,
  Play,
  Power,
  RotateCw,
  Search,
  Server,
  Square,
  SquareTerminal,
  X,
} from 'lucide-react';
import type { PanelData, PanelServer, PanelProvider } from '../../../shared/types';
import { useConfirm } from '../../components/Confirm';
import { ServerConsoleModal } from '../../components/ServerConsoleModal';
import { Badge, EmptyBlock, InlineNotice, Meter, SectionHeader, StatCard } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { formatBytes, formatPercent, ratioPercent, serverStateMeta } from '../../lib/format';
import type { DetailProps } from './types';

const PROVIDER_LABELS: Record<PanelProvider, string> = {
  pterodactyl: 'Pterodactyl',
  calagopus: 'Calagopus',
  feather: 'FeatherPanel',
};

type StateFilter = 'all' | 'running' | 'offline' | 'other';
type PowerSignal = 'start' | 'stop' | 'restart' | 'kill';

function UsageCell({
  used,
  limit,
  format,
  extra,
}: {
  used: number | null | undefined;
  limit?: number | null;
  format: 'percent' | 'bytes';
  extra?: string | null;
}) {
  const hasValue = used !== null && used !== undefined;
  const percent = ratioPercent(used, limit);
  let value = '—';
  if (hasValue) {
    if (format === 'percent') {
      value = formatPercent(used, 1);
    } else {
      value = limit ? `${formatBytes(used)} / ${formatBytes(limit)}` : formatBytes(used);
    }
  }
  const meterPercent = format === 'percent' ? (hasValue ? used : null) : percent;
  return (
    <div className="usage-cell" title={extra ?? undefined}>
      <span className="usage-value">{value}</span>
      <Meter percent={meterPercent} thin className="meter-cell" />
    </div>
  );
}

export function PanelDetail({ integration, data, onRefresh, onRefreshLater, refreshing }: DetailProps<PanelData>) {
  const confirm = useConfirm();
  const pushToast = useToast();
  const [filter, setFilter] = useState<StateFilter>('all');
  const [query, setQuery] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [consoleTarget, setConsoleTarget] = useState<PanelServer | null>(null);

  const summary = useMemo(() => {
    const running = data.servers.filter((server) => server.state === 'running').length;
    const offline = data.servers.filter((server) => server.state === 'offline').length;
    const other = data.servers.length - running - offline;
    const maintenance = data.nodes.filter((node) => node.maintenance).length;
    return { running, offline, other, maintenance };
  }, [data]);

  const filteredServers = useMemo(() => {
    const term = query.trim().toLowerCase();
    return data.servers.filter((server) => {
      if (filter === 'running' && server.state !== 'running') return false;
      if (filter === 'offline' && server.state !== 'offline') return false;
      if (filter === 'other' && (server.state === 'running' || server.state === 'offline')) return false;
      if (!term) return true;
      return `${server.name} ${server.identifier} ${server.uuid ?? ''} ${server.node ?? ''} ${server.egg ?? ''} ${server.address ?? ''}`.toLowerCase().includes(term);
    });
  }, [data.servers, filter, query]);

  const activeConsoleServer = consoleTarget ? data.servers.find((server) => server.id === consoleTarget.id) ?? consoleTarget : null;

  const runPower = async (server: PanelServer, signal: PowerSignal) => {
    if (busyKey) return;
    if (signal !== 'start') {
      const configs: Record<Exclude<PowerSignal, 'start'>, { title: string; message: string; confirmLabel: string; tone: 'warning' | 'danger' }> = {
        restart: {
          title: `Redémarrer « ${server.name} » ?`,
          message: 'Le serveur de jeu va redémarrer. Les joueurs connectés seront déconnectés quelques instants.',
          confirmLabel: 'Redémarrer',
          tone: 'warning',
        },
        stop: {
          title: `Arrêter « ${server.name} » ?`,
          message: 'Le panneau va demander un arrêt du serveur. Les joueurs connectés seront déconnectés.',
          confirmLabel: 'Arrêter',
          tone: 'warning',
        },
        kill: {
          title: `Forcer l’arrêt de « ${server.name} » ?`,
          message: 'Le processus du serveur sera tué immédiatement, sans arrêt propre. Des données peuvent être perdues.',
          confirmLabel: 'Arrêter de force',
          tone: 'danger',
        },
      };
      const accepted = await confirm(configs[signal]);
      if (!accepted) return;
    }
    setBusyKey(`${server.id}:${signal}`);
    try {
      const response = await window.infra.action({
        integrationId: integration.id,
        action: 'server.power',
        params: { serverId: server.id, signal, serverName: server.name },
      });
      pushToast('success', 'Action transmise au panneau', response.message);
      onRefreshLater();
    } catch (error) {
      pushToast('error', 'Action refusée par le panneau', error instanceof Error ? error.message : 'Le panneau n’a pas accepté la demande.');
    } finally {
      setBusyKey(null);
    }
  };

  const providerLabel = PROVIDER_LABELS[data.provider];

  return (
    <div className="detail-stack">
      <div className="stats-grid">
        <StatCard
          label="Serveurs accessibles"
          value={data.servers.length}
          sub={data.account ? `Compte ${data.account}` : `Panneau ${providerLabel}`}
          icon={<Boxes size={18} />}
          tone="info"
        />
        <StatCard
          label="Serveurs en ligne"
          value={`${summary.running}/${data.servers.length}`}
          sub={summary.running === data.servers.length && data.servers.length > 0 ? 'Tous les serveurs tournent' : `${summary.running} actif(s)`}
          icon={<Activity size={18} />}
          tone={summary.running === data.servers.length && data.servers.length > 0 ? 'success' : summary.running > 0 ? 'accent' : 'neutral'}
        />
        <StatCard
          label="Hors ligne"
          value={summary.offline}
          sub={summary.other > 0 ? `${summary.other} en transition ou suspendu(s)` : 'Aucun serveur en transition'}
          icon={<Power size={18} />}
          tone={summary.offline > 0 ? 'warning' : 'success'}
        />
        {data.capabilities.admin ? (
          <StatCard
            label="Nœuds du panneau"
            value={data.nodes.length}
            sub={data.nodes.length === 0 ? 'Aucun nœud remonté' : summary.maintenance > 0 ? `${summary.maintenance} en maintenance` : 'Aucun en maintenance'}
            icon={<Server size={18} />}
            tone={summary.maintenance > 0 ? 'warning' : 'accent'}
          />
        ) : (
          <StatCard
            label={data.capabilities.power ? 'Pilotage complet' : 'Mode lecture seule'}
            value={data.capabilities.power ? 'Actif' : 'Lecture'}
            sub={data.capabilities.power ? 'Alimentation, console et journaux' : 'Ajoutez une clé API client pour piloter'}
            icon={<SquareTerminal size={18} />}
            tone={data.capabilities.power ? 'success' : 'warning'}
          />
        )}
      </div>

      {!data.capabilities.power ? (
        <InlineNotice tone="info" title="Mode lecture seule">
          Cette intégration n’a pas de clé API client valide. Les serveurs sont visibles, mais le démarrage, l’arrêt et la console nécessitent une clé API client
          (ou une clé disposant des permissions de contrôle). Modifiez l’intégration pour l’ajouter.
        </InlineNotice>
      ) : null}

      {data.nodes.length > 0 ? (
        <section>
          <SectionHeader
            title="Nœuds du panneau"
            subtitle={data.nodes.length === 1 ? '1 nœud enregistré dans Pterodactyl' : `${data.nodes.length} nœuds enregistrés dans Pterodactyl`}
            icon={<Server size={17} />}
          />
          <div className="panel-node-grid">
            {data.nodes.map((node) => (
              <div key={node.id} className={`panel-node-card ${node.maintenance ? 'is-maintenance' : ''}`}>
                <span className="panel-node-icon"><Server size={16} /></span>
                <div className="grow">
                  <div className="panel-node-name">{node.name}</div>
                  <div className="panel-node-fqdn mono">{node.fqdn ?? `Nœud #${node.id}`}</div>
                </div>
                {node.maintenance ? <Badge tone="warning">Maintenance</Badge> : <Badge tone="success">Actif</Badge>}
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section className="card table-card">
        <div className="table-card-head">
          <SectionHeader
            title="Serveurs de jeux"
            subtitle={
              data.servers.length === 0
                ? 'Aucun serveur accessible avec cette clé'
                : `${data.servers.length === 1 ? '1 serveur' : `${data.servers.length} serveurs`} · ${summary.running} en ligne`
            }
            icon={<Boxes size={17} />}
          />
          {data.servers.length > 0 ? (
            <div className="table-tools">
              <div className="filter-pills" role="tablist" aria-label="Filtrer les serveurs par état">
                {([
                  { value: 'all', label: 'Tous' },
                  { value: 'running', label: 'En ligne' },
                  { value: 'offline', label: 'Hors ligne' },
                  { value: 'other', label: 'Autres' },
                ] as { value: StateFilter; label: string }[]).map((tab) => (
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
                  placeholder="Rechercher un serveur…"
                  aria-label="Rechercher un serveur"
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

        {data.servers.length === 0 ? (
          <EmptyBlock
            icon={<Boxes size={24} />}
            title="Aucun serveur accessible"
            text="Créez un serveur dans votre panneau, ou vérifiez que la clé API dispose des permissions de lecture des serveurs (servers.read)."
            action={
              <button type="button" className="btn btn-secondary btn-sm" onClick={onRefresh} disabled={refreshing}>
                <RotateCw size={14} className={refreshing ? 'spin' : ''} /> Actualiser
              </button>
            }
          />
        ) : filteredServers.length === 0 ? (
          <EmptyBlock
            icon={<Search size={22} />}
            title="Aucun serveur ne correspond"
            text="Modifiez le filtre d’état ou la recherche pour retrouver vos serveurs."
            action={
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setFilter('all'); setQuery(''); }}>
                Réinitialiser
              </button>
            }
          />
        ) : (
          <div className="table-scroll">
            <table className="data-table servers-table">
              <thead>
                <tr>
                  <th>Serveur</th>
                  <th>Nœud</th>
                  <th>État</th>
                  <th>CPU</th>
                  <th>Mémoire</th>
                  <th>Disque</th>
                  <th className="th-actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredServers.map((server) => {
                  const stateMeta = serverStateMeta(server.state);
                  const busySignal = (['start', 'stop', 'restart', 'kill'] as PowerSignal[]).find((signal) => busyKey === `${server.id}:${signal}`);
                  const busy = Boolean(busySignal);
                  const canPower = data.capabilities.power && !busy && server.state !== 'suspended' && server.state !== 'installing';
                  const cpuTitle = server.cpuLimitPercent ? `Limite : ${formatPercent(server.cpuLimitPercent)}` : undefined;
                  const memTitle = server.memoryLimitBytes ? `Limite : ${formatBytes(server.memoryLimitBytes)}` : 'Mémoire illimitée ou limite inconnue';
                  const diskTitle = server.diskLimitBytes ? `Limite : ${formatBytes(server.diskLimitBytes)}` : 'Disque illimité ou limite inconnue';
                  return (
                    <tr key={server.id} className={busy ? 'row-busy' : ''}>
                      <td>
                        <div className="resource-cell">
                          <span className="resource-icon resource-icon-game"><SquareTerminal size={16} /></span>
                          <div className="resource-info">
                            <div className="resource-name">{server.name}</div>
                            <div className="resource-meta">
                              <span className="mono">{server.identifier}</span>
                              {server.egg ? <span>{server.egg}</span> : null}
                              {server.address ? <span className="mono">{server.address}</span> : null}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td><span className="mono muted-text">{server.node || '—'}</span></td>
                      <td><Badge tone={stateMeta.tone}>{stateMeta.label}</Badge></td>
                      <td>
                        <UsageCell used={server.cpuPercent} format="percent" extra={cpuTitle} />
                      </td>
                      <td>
                        <UsageCell used={server.memoryBytes} limit={server.memoryLimitBytes} format="bytes" extra={memTitle} />
                      </td>
                      <td>
                        <UsageCell used={server.diskBytes} limit={server.diskLimitBytes} format="bytes" extra={diskTitle} />
                      </td>
                      <td>
                        <div className="row-actions">
                          {data.capabilities.console ? (
                            <button
                              type="button"
                              className="table-action-btn is-console"
                              title="Ouvrir la console"
                              aria-label={`Ouvrir la console de ${server.name}`}
                              onClick={() => setConsoleTarget(server)}
                            >
                              <SquareTerminal size={15} />
                            </button>
                          ) : null}
                          {busy ? (
                            <span className="row-working"><span className="mini-spinner" /> Envoi…</span>
                          ) : !data.capabilities.power ? (
                            <span className="row-working">Lecture seule</span>
                          ) : server.state === 'running' ? (
                            <>
                              <button type="button" className="table-action-btn is-restart" title="Redémarrer" aria-label={`Redémarrer ${server.name}`} disabled={!canPower} onClick={() => void runPower(server, 'restart')}>
                                <RotateCw size={15} />
                              </button>
                              <button type="button" className="table-action-btn is-stop" title="Arrêter" aria-label={`Arrêter ${server.name}`} disabled={!canPower} onClick={() => void runPower(server, 'stop')}>
                                <Power size={15} />
                              </button>
                              <button type="button" className="table-action-btn is-force" title="Arrêt forcé" aria-label={`Forcer l’arrêt de ${server.name}`} disabled={!canPower} onClick={() => void runPower(server, 'kill')}>
                                <Square size={14} />
                              </button>
                            </>
                          ) : server.state === 'offline' ? (
                            <button type="button" className="btn btn-start btn-xs" disabled={!canPower} onClick={() => void runPower(server, 'start')}>
                              <Play size={13} /> Démarrer
                            </button>
                          ) : server.state === 'suspended' ? (
                            <span className="row-working">Suspendu</span>
                          ) : server.state === 'installing' ? (
                            <span className="row-working">Installation…</span>
                          ) : (
                            <span className="row-working">État inconnu</span>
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
          <span><Cpu size={13} /> CPU exprimée en pourcentage d’un cœur (100 % = 1 cœur).</span>
          <span><MemoryStick size={13} /> Mémoire <HardDrive size={13} /> disque : utilisation en direct quand le panneau la fournit.</span>
        </div>
      </section>

      {activeConsoleServer ? (
        <ServerConsoleModal
          integration={integration}
          server={activeConsoleServer}
          provider={data.provider}
          onClose={() => setConsoleTarget(null)}
        />
      ) : null}
    </div>
  );
}
