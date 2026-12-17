import { useMemo, useState } from 'react';
import {
  Boxes,
  Camera,
  Cpu,
  HardDrive,
  MemoryStick,
  Monitor,
  Package,
  Play,
  Power,
  RotateCw,
  Search,
  Server,
  Square,
  X,
} from 'lucide-react';
import type { ProxmoxData, ProxmoxGuest } from '../../../shared/types';
import { useConfirm } from '../../components/Confirm';
import { SnapshotsModal } from '../../components/SnapshotsModal';
import { Badge, EmptyBlock, Meter, SectionHeader, StatCard, StatusPill } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { formatBytes, formatPercent, formatUptime, pluralize, ratioPercent } from '../../lib/format';
import type { DetailProps } from './types';

type GuestFilter = 'all' | 'qemu' | 'lxc';
type PowerOperation = 'start' | 'shutdown' | 'stop' | 'reboot';

function guestStateBadge(guest: ProxmoxGuest) {
  if (guest.status === 'running') return <Badge tone="success">En ligne</Badge>;
  if (guest.status === 'stopped') return <Badge tone="neutral">Arrêté</Badge>;
  if (guest.status === 'paused') return <Badge tone="warning">En pause</Badge>;
  return <Badge tone="muted">{guest.status || 'Inconnu'}</Badge>;
}

export function ProxmoxDetail({ integration, data, onRefresh, onRefreshLater, refreshing }: DetailProps<ProxmoxData>) {
  const confirm = useConfirm();
  const pushToast = useToast();
  const [filter, setFilter] = useState<GuestFilter>('all');
  const [query, setQuery] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [snapshotTarget, setSnapshotTarget] = useState<ProxmoxGuest | null>(null);

  const summary = useMemo(() => {
    const nodesOnline = data.nodes.filter((node) => node.status === 'online').length;
    const vms = data.guests.filter((guest) => guest.type === 'qemu');
    const cts = data.guests.filter((guest) => guest.type === 'lxc');
    const running = data.guests.filter((guest) => guest.status === 'running').length;
    const totalMem = data.nodes.reduce((sum, node) => sum + node.maxmem, 0);
    const usedMem = data.nodes.reduce((sum, node) => sum + node.mem, 0);
    const totalCores = data.nodes.reduce((sum, node) => sum + (node.maxcpu || 1), 0);
    const cpuPercent = totalCores > 0 ? (data.nodes.reduce((sum, node) => sum + node.cpuRatio * (node.maxcpu || 1), 0) / totalCores) * 100 : 0;
    return {
      nodesOnline,
      vms,
      cts,
      running,
      totalMem,
      usedMem,
      memPercent: ratioPercent(usedMem, totalMem),
      cpuPercent,
    };
  }, [data]);

  const filteredGuests = useMemo(() => {
    const term = query.trim().toLowerCase();
    return data.guests.filter((guest) => {
      if (filter !== 'all' && guest.type !== filter) return false;
      if (!term) return true;
      return `${guest.name} ${guest.vmid} ${guest.node} ${guest.tags ?? ''}`.toLowerCase().includes(term);
    });
  }, [data.guests, filter, query]);

  const runPower = async (guest: ProxmoxGuest, operation: PowerOperation) => {
    if (busyKey) return;
    const key = `${guest.node}:${guest.vmid}`;
    const name = guest.name || `${guest.type === 'qemu' ? 'VM' : 'conteneur'} ${guest.vmid}`;
    const isVm = guest.type === 'qemu';
    const resourceLabel = isVm ? 'la machine virtuelle' : 'le conteneur';

    if (operation !== 'start') {
      const config: Record<PowerOperation, { title: string; message: string; confirmLabel: string; tone: 'warning' | 'danger' }> = {
        start: { title: '', message: '', confirmLabel: '', tone: 'warning' },
        shutdown: {
          title: `Arrêter proprement « ${name} » ?`,
          message: `Un signal d’arrêt sera envoyé à ${resourceLabel}. Le système aura le temps de fermer ses services avant l’extinction.`,
          confirmLabel: 'Arrêter proprement',
          tone: 'warning',
        },
        stop: {
          title: `Forcer l’arrêt de « ${name} » ?`,
          message: `L’arrêt forcé coupe immédiatement ${resourceLabel}, comme une coupure de courant. Des données non enregistrées peuvent être perdues.`,
          confirmLabel: 'Arrêter de force',
          tone: 'danger',
        },
        reboot: {
          title: `Redémarrer « ${name} » ?`,
          message: `${resourceLabel.charAt(0).toUpperCase() + resourceLabel.slice(1)} va redémarrer. Les services hébergés seront indisponibles quelques instants.`,
          confirmLabel: 'Redémarrer',
          tone: 'warning',
        },
      };
      const accepted = await confirm(config[operation]);
      if (!accepted) return;
    }

    setBusyKey(key);
    try {
      const response = await window.infra.action({
        integrationId: integration.id,
        action: 'guest.power',
        params: { node: guest.node, type: guest.type, vmid: guest.vmid, operation, guestName: guest.name },
      });
      pushToast('success', 'Action transmise à Proxmox', response.message);
      onRefreshLater();
    } catch (error) {
      pushToast('error', 'Action Proxmox refusée', error instanceof Error ? error.message : 'Proxmox n’a pas accepté la demande.');
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="detail-stack">
      <div className="stats-grid">
        <StatCard
          label="Nœuds en ligne"
          value={`${summary.nodesOnline}/${data.nodes.length}`}
          sub={data.version ? `Proxmox VE ${data.version}` : 'Cluster Proxmox'}
          icon={<Server size={18} />}
          tone={summary.nodesOnline === data.nodes.length ? 'success' : 'warning'}
          loading={refreshing && !data}
        />
        <StatCard
          label="Ressources actives"
          value={`${summary.running}/${data.guests.length}`}
          sub={`${summary.vms.length} VM · ${summary.cts.length} conteneur(s) LXC`}
          icon={<Boxes size={18} />}
          tone="info"
        />
        <StatCard
          label="Mémoire du cluster"
          value={formatBytes(summary.usedMem)}
          sub={summary.totalMem > 0 ? `sur ${formatBytes(summary.totalMem)} · ${formatPercent(summary.memPercent)}` : 'Mémoire non communiquée'}
          icon={<MemoryStick size={18} />}
          tone={(summary.memPercent ?? 0) >= 90 ? 'danger' : (summary.memPercent ?? 0) >= 75 ? 'warning' : 'success'}
        />
        <StatCard
          label="Charge CPU moyenne"
          value={formatPercent(summary.cpuPercent)}
          sub="Tous les nœuds du cluster"
          icon={<Cpu size={18} />}
          tone={summary.cpuPercent >= 90 ? 'danger' : summary.cpuPercent >= 75 ? 'warning' : 'accent'}
        />
      </div>

      <section>
        <SectionHeader
          title="Nœuds du cluster"
          subtitle={data.nodes.length === 1 ? '1 nœud supervisé' : `${data.nodes.length} nœuds supervisés`}
          icon={<Server size={17} />}
        />
        <div className="node-grid">
          {data.nodes.map((node) => {
            const memPercent = ratioPercent(node.mem, node.maxmem);
            const online = node.status === 'online';
            return (
              <article key={node.node} className={`node-card ${online ? '' : 'is-offline'}`}>
                <div className="node-card-head">
                  <div className="node-card-title">
                    <span className="node-card-icon"><Server size={17} /></span>
                    <div>
                      <h3>{node.node}</h3>
                      <span>{node.maxcpu ? `${node.maxcpu} cœurs` : 'Nœud Proxmox'}</span>
                    </div>
                  </div>
                  <StatusPill status={online ? 'online' : 'offline'} label={online ? 'En ligne' : node.status === 'unknown' ? 'Inconnu' : 'Hors ligne'} compact />
                </div>
                <div className="node-card-metrics">
                  <div className="metric-bar">
                    <div className="metric-bar-head">
                      <span className="metric-bar-label">CPU</span>
                      <span className="metric-bar-value">{online ? formatPercent(node.cpuRatio * 100, 1) : '—'}</span>
                    </div>
                    <Meter percent={online ? node.cpuRatio * 100 : 0} thin />
                  </div>
                  <div className="metric-bar">
                    <div className="metric-bar-head">
                      <span className="metric-bar-label">Mémoire</span>
                      <span className="metric-bar-value">{formatBytes(node.mem)} / {formatBytes(node.maxmem)}</span>
                    </div>
                    <Meter percent={memPercent} thin />
                  </div>
                </div>
                <div className="node-card-foot">
                  <span>Uptime : {online ? formatUptime(node.uptime) : '—'}</span>
                  {node.level ? <span>Niveau {node.level}</span> : null}
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <section className="card table-card">
        <div className="table-card-head">
          <SectionHeader
            title="Machines virtuelles et conteneurs"
            subtitle={data.guests.length === 0 ? 'Aucune ressource trouvée sur ce cluster' : `${pluralize(data.guests.length, 'ressource')} · ${summary.running} en ligne`}
            icon={<HardDrive size={17} />}
          />
          <div className="table-tools">
            <div className="filter-pills" role="tablist" aria-label="Filtrer par type de ressource">
              {([
                { value: 'all', label: 'Tout' },
                { value: 'qemu', label: `VM (${summary.vms.length})` },
                { value: 'lxc', label: `LXC (${summary.cts.length})` },
              ] as { value: GuestFilter; label: string }[]).map((tab) => (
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
                placeholder="Rechercher…"
                aria-label="Rechercher une machine ou un conteneur"
              />
              {query ? (
                <button type="button" className="search-clear" onClick={() => setQuery('')} aria-label="Effacer la recherche">
                  <X size={13} />
                </button>
              ) : null}
            </div>
          </div>
        </div>

        {filteredGuests.length === 0 ? (
          <EmptyBlock
            icon={<Server size={22} />}
            title={data.guests.length === 0 ? 'Aucune machine virtuelle ni conteneur' : 'Aucun résultat'}
            text={data.guests.length === 0 ? 'Créez une ressource dans Proxmox puis actualisez : elle apparaîtra ici avec ses commandes.' : 'Modifiez le filtre ou la recherche pour retrouver vos ressources.'}
            action={
              data.guests.length === 0 ? (
                <button type="button" className="btn btn-secondary btn-sm" onClick={onRefresh} disabled={refreshing}>
                  <RotateCw size={14} className={refreshing ? 'spin' : ''} /> Actualiser
                </button>
              ) : (
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setFilter('all'); setQuery(''); }}>
                  Réinitialiser
                </button>
              )
            }
          />
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Ressource</th>
                  <th>Nœud</th>
                  <th>État</th>
                  <th>CPU</th>
                  <th>Mémoire</th>
                  <th className="th-actions">Alimentation</th>
                </tr>
              </thead>
              <tbody>
                {filteredGuests.map((guest) => {
                  const key = `${guest.node}:${guest.vmid}`;
                  const running = guest.status === 'running';
                  const stopped = guest.status === 'stopped';
                  const busy = busyKey === key;
                  const memPercent = ratioPercent(guest.mem, guest.maxmem);
                  const cpuPercent = guest.cpuRatio !== undefined ? guest.cpuRatio * 100 : null;
                  return (
                    <tr key={key} className={busy ? 'row-busy' : ''}>
                      <td>
                        <div className="resource-cell">
                          <span className={`resource-icon resource-icon-${guest.type}`}>
                            {guest.type === 'qemu' ? <Monitor size={16} /> : <Package size={16} />}
                          </span>
                          <div className="resource-info">
                            <div className="resource-name">{guest.name || `Ressource ${guest.vmid}`}</div>
                            <div className="resource-meta">
                              <span className={`type-tag type-tag-${guest.type}`}>{guest.type === 'qemu' ? 'VM' : 'LXC'}</span>
                              <span className="mono">#{guest.vmid}</span>
                              {guest.tags ? <span className="resource-tags" title={guest.tags}>{guest.tags.split(/[;,]/).slice(0, 2).join(' · ')}</span> : null}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td><span className="mono muted-text">{guest.node}</span></td>
                      <td>{guestStateBadge(guest)}</td>
                      <td>
                        <div className="usage-cell">
                          <span className="usage-value">{cpuPercent === null ? '—' : formatPercent(cpuPercent, 1)}</span>
                          <Meter percent={cpuPercent} thin className="meter-cell" />
                        </div>
                      </td>
                      <td>
                        <div className="usage-cell">
                          <span className="usage-value">{guest.mem !== undefined && guest.maxmem !== undefined ? `${formatBytes(guest.mem)} / ${formatBytes(guest.maxmem)}` : '—'}</span>
                          <Meter percent={memPercent} thin className="meter-cell" />
                        </div>
                      </td>
                      <td>
                        <div className="row-actions">
                          <button
                            type="button"
                            className="table-action-btn is-snapshot"
                            title="Sauvegardes"
                            aria-label={`Sauvegardes de ${guest.name}`}
                            onClick={() => setSnapshotTarget(guest)}
                          >
                            <Camera size={15} />
                          </button>
                          {busy ? (
                            <span className="row-working"><span className="mini-spinner" /> Envoi…</span>
                          ) : running ? (
                            <>
                              <button type="button" className="table-action-btn is-restart" title="Redémarrer" aria-label={`Redémarrer ${guest.name}`} onClick={() => void runPower(guest, 'reboot')}>
                                <RotateCw size={15} />
                              </button>
                              <button type="button" className="table-action-btn is-stop" title="Arrêt propre" aria-label={`Arrêter proprement ${guest.name}`} onClick={() => void runPower(guest, 'shutdown')}>
                                <Power size={15} />
                              </button>
                              <button type="button" className="table-action-btn is-force" title="Arrêt forcé" aria-label={`Forcer l’arrêt de ${guest.name}`} onClick={() => void runPower(guest, 'stop')}>
                                <Square size={14} />
                              </button>
                            </>
                          ) : stopped ? (
                            <button type="button" className="btn btn-start btn-xs" onClick={() => void runPower(guest, 'start')}>
                              <Play size={13} /> Démarrer
                            </button>
                          ) : (
                            <span className="row-working">{guest.status === 'paused' ? 'En pause' : 'Transition…'}</span>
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
          <span>Arrêt propre : le système invité termine ses tâches avant de s’éteindre.</span>
          <span>Arrêt forcé : extinction immédiate, équivalente à une coupure d’alimentation.</span>
          <span><Camera size={13} /> Sauvegardes : créez et restaurez un instantané du disque.</span>
        </div>
      </section>

      {snapshotTarget ? (
        <SnapshotsModal
          integration={integration}
          guest={snapshotTarget}
          onClose={() => setSnapshotTarget(null)}
          onRefresh={onRefresh}
        />
      ) : null}
    </div>
  );
}
