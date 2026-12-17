import { memo, type CSSProperties, type KeyboardEvent, type MouseEvent } from 'react';
import { ArrowRight, Pencil, Trash2 } from 'lucide-react';
import type { IntegrationPublic, Snapshot } from '../../shared/types';
import { KIND_META, kindStyle } from '../catalog';
import {
  displayHost,
  formatBytes,
  formatLatency,
  formatPercent,
  formatUptime,
  pluralize,
  ratioPercent,
} from '../lib/format';
import { KindIcon, Meter, Skeleton, Spinner, StatusPill } from './ui';

interface IntegrationCardProps {
  integration: IntegrationPublic;
  snapshot?: Snapshot;
  refreshing?: boolean;
  onOpen: (integrationId: string) => void;
  onEdit: (integration: IntegrationPublic) => void;
  onDelete: (integration: IntegrationPublic) => void;
}

const PROVIDER_LABELS: Record<string, string> = {
  pterodactyl: 'Pterodactyl',
  calagopus: 'Calagopus',
  feather: 'FeatherPanel',
};

function hostLine(integration: IntegrationPublic): string {
  const config = integration.config;
  if (integration.kind === 'ssh') {
    const user = typeof config.username === 'string' ? config.username : '';
    const host = typeof config.host === 'string' ? config.host : '';
    const port = config.port !== undefined ? String(config.port) : '22';
    return host ? `${user ? `${user}@` : ''}${host}:${port}` : 'Serveur SSH';
  }
  if (integration.kind === 'discord_bot') return 'api.discord.com';
  if (integration.kind === 'discord_webhook') return 'Webhook Discord';
  const url = typeof config.url === 'string' ? config.url : '';
  return displayHost(url) || KIND_META[integration.kind].shortLabel;
}

function CardSummary({ snapshot, integration }: { snapshot?: Snapshot; integration: IntegrationPublic }) {
  if (!snapshot) {
    return (
      <div className="card-summary">
        <Skeleton width={92} height={30} />
        <div style={{ height: 10 }} />
        <Skeleton width="64%" height={12} />
        <div style={{ height: 16 }} />
        <Skeleton width="100%" height={6} />
      </div>
    );
  }
  if (!snapshot.ok || !snapshot.data) {
    return (
      <div className="card-summary">
        <div className="card-error-text">{snapshot.error ?? 'Connexion impossible.'}</div>
        <div className="card-error-hint">Vérifiez l’adresse et les identifiants, puis actualisez.</div>
      </div>
    );
  }
  const data = snapshot.data;

  if (data.kind === 'proxmox') {
    const running = data.guests.filter((guest) => guest.status === 'running').length;
    const vms = data.guests.filter((guest) => guest.type === 'qemu');
    const cts = data.guests.filter((guest) => guest.type === 'lxc');
    const vmsRunning = vms.filter((guest) => guest.status === 'running').length;
    const ctsRunning = cts.filter((guest) => guest.status === 'running').length;
    const nodesOnline = data.nodes.filter((node) => node.status === 'online').length;
    const totalMem = data.nodes.reduce((sum, node) => sum + node.maxmem, 0);
    const usedMem = data.nodes.reduce((sum, node) => sum + node.mem, 0);
    const totalCores = data.nodes.reduce((sum, node) => sum + (node.maxcpu || 1), 0);
    const cpuPercent = totalCores > 0 ? (data.nodes.reduce((sum, node) => sum + node.cpuRatio * (node.maxcpu || 1), 0) / totalCores) * 100 : 0;
    const memPercent = ratioPercent(usedMem, totalMem);
    return (
      <div className="card-summary">
        <div className="card-hero">
          <span className="card-hero-number">{running}</span>
          <span className="card-hero-denom">/ {data.guests.length}</span>
          <span className="card-hero-caption">ressources actives</span>
        </div>
        <div className="card-meta-line">
          {nodesOnline}/{pluralize(data.nodes.length, 'nœud')} · {vmsRunning}/{vms.length} VM · {ctsRunning}/{cts.length} LXC
        </div>
        <div className="card-meter-row">
          <div className="card-meter">
            <div className="card-meter-head"><span>CPU</span><span>{formatPercent(cpuPercent)}</span></div>
            <Meter percent={cpuPercent} thin />
          </div>
          <div className="card-meter">
            <div className="card-meter-head"><span>RAM</span><span>{formatPercent(memPercent)}</span></div>
            <Meter percent={memPercent} thin />
          </div>
        </div>
      </div>
    );
  }

  if (data.kind === 'panel') {
    const running = data.servers.filter((server) => server.state === 'running').length;
    const offline = data.servers.filter((server) => server.state === 'offline').length;
    const ratio = data.servers.length > 0 ? (running / data.servers.length) * 100 : 0;
    return (
      <div className="card-summary">
        <div className="card-hero">
          <span className="card-hero-number">{running}</span>
          <span className="card-hero-denom">/ {data.servers.length}</span>
          <span className="card-hero-caption">serveurs en ligne</span>
        </div>
        <div className="card-meta-line">
          {PROVIDER_LABELS[data.provider] ?? 'Panneau'}
          {data.account ? ` · ${data.account}` : ''}
          {data.nodes.length > 0 ? ` · ${pluralize(data.nodes.length, 'nœud')}` : ''}
        </div>
        <div className="card-meter-row single">
          <div className="card-meter">
            <div className="card-meter-head">
              <span>{offline > 0 ? `${offline} hors ligne` : data.servers.length === 0 ? 'Aucun serveur' : 'Tous opérationnels'}</span>
              <span>{formatPercent(ratio)}</span>
            </div>
            <Meter percent={ratio} tone={offline > 0 ? 'warning' : 'success'} thin />
          </div>
        </div>
      </div>
    );
  }

  if (data.kind === 'docker') {
    const running = data.containers.filter((container) => container.state === 'running').length;
    const ratio = data.containers.length > 0 ? (running / data.containers.length) * 100 : 0;
    return (
      <div className="card-summary">
        <div className="card-hero">
          <span className="card-hero-number">{running}</span>
          <span className="card-hero-denom">/ {data.containers.length}</span>
          <span className="card-hero-caption">conteneurs actifs</span>
        </div>
        <div className="card-meta-line">
          {data.hostName ? `${data.hostName} · ` : ''}Docker {data.version ?? ''}
        </div>
        <div className="card-meter-row single">
          <div className="card-meter">
            <div className="card-meter-head">
              <span>{data.cpus ? `${data.cpus} vCPU` : 'Hôte Docker'}{data.memoryTotal ? ` · ${formatBytes(data.memoryTotal)}` : ''}</span>
              <span>{formatPercent(ratio)}</span>
            </div>
            <Meter percent={ratio} tone={running === data.containers.length && running > 0 ? 'success' : 'auto'} thin />
          </div>
        </div>
      </div>
    );
  }

  if (data.kind === 'ssh') {
    const memPercent = data.memory ? ratioPercent(data.memory.usedBytes, data.memory.totalBytes) : null;
    const rootDisk = data.disks.reduce<(typeof data.disks)[number] | undefined>((best, disk) => (!best || disk.sizeBytes > best.sizeBytes ? disk : best), undefined);
    return (
      <div className="card-summary">
        <div className="card-hero card-hero-host">
          <span className="card-host-name">{data.hostname || hostLine(integration)}</span>
        </div>
        <div className="card-meta-line">
          {data.os ?? 'Serveur Linux'}
          {data.uptimeSeconds !== undefined ? ` · en ligne depuis ${formatUptime(data.uptimeSeconds)}` : ''}
        </div>
        <div className="card-meter-row">
          <div className="card-meter">
            <div className="card-meter-head"><span>RAM</span><span>{memPercent === null ? '—' : formatPercent(memPercent)}</span></div>
            <Meter percent={memPercent} thin />
          </div>
          <div className="card-meter">
            <div className="card-meter-head"><span>Disque {rootDisk?.mount ?? ''}</span><span>{rootDisk ? formatPercent(rootDisk.usePercent) : '—'}</span></div>
            <Meter percent={rootDisk?.usePercent ?? null} thin />
          </div>
        </div>
      </div>
    );
  }

  if (data.kind === 'discord_bot') {
    return (
      <div className="card-summary">
        <div className="card-hero card-hero-host">
          <span className="card-host-name">@{data.bot.username}</span>
          {data.bot.verified ? <span className="verified-mark" title="Bot vérifié par Discord">Vérifié</span> : null}
        </div>
        <div className="card-meta-line">
          {data.guilds.length === 0 ? 'Aucun serveur rejoint' : pluralize(data.guilds.length, 'serveur') + ' Discord'}
          {data.guilds[0] ? ` · ${data.guilds[0].name}` : ''}
        </div>
        <div className="card-meter-row single">
          <div className="card-meter">
            <div className="card-meter-head">
              <span>Identifiant {data.bot.id}</span>
              <span>Connecté</span>
            </div>
            <Meter percent={100} tone="success" thin />
          </div>
        </div>
      </div>
    );
  }

  if (data.kind === 'discord_webhook') {
    return (
      <div className="card-summary">
        <div className="card-hero card-hero-host">
          <span className="card-host-name">{data.name}</span>
        </div>
        <div className="card-meta-line">{data.channelId ? `Salon ${data.channelId}` : 'Canal de notification Discord'}</div>
        <div className="card-meter-row single">
          <div className="card-meter">
            <div className="card-meter-head">
              <span>Webhook prêt pour les notifications</span>
              <span>Validé</span>
            </div>
            <Meter percent={100} tone="success" thin />
          </div>
        </div>
      </div>
    );
  }

  const monitor = data;
  const degraded = snapshot.status !== 'online';
  return (
    <div className="card-summary">
      <div className={`card-hero card-hero-http ${degraded ? 'is-degraded' : ''}`}>
        <span className="card-hero-http-code">HTTP {monitor.statusCode ?? '—'}</span>
        <span className="card-http-latency">{formatLatency(monitor.responseMs)}</span>
      </div>
      <div className="card-meta-line">
        {displayHost(monitor.finalUrl ?? monitor.url) || monitor.url}
        {monitor.keywordFound === true ? ' · mot-clé trouvé' : monitor.keywordFound === false ? ' · mot-clé absent' : ''}
      </div>
      <div className="card-meter-row single">
        <div className="card-meter">
          <div className={`card-meter-head ${degraded ? 'text-warning' : ''}`}>
            <span>{degraded ? snapshot.warning ?? 'Contrôle à vérifier' : 'Service disponible'}</span>
            <span>{monitor.contentType ?? 'HTTP'}</span>
          </div>
          <Meter percent={100} tone={degraded ? 'warning' : 'success'} thin />
        </div>
      </div>
    </div>
  );
}

export const IntegrationCard = memo(function IntegrationCard({ integration, snapshot, refreshing = false, onOpen, onEdit, onDelete }: IntegrationCardProps) {
  const meta = KIND_META[integration.kind];
  const style = kindStyle(meta.color) as CSSProperties;
  const open = () => onOpen(integration.id);

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      open();
    }
  };
  const stop = (event: MouseEvent) => event.stopPropagation();

  return (
    <article
      className={`integration-card ${snapshot?.status === 'offline' ? 'is-offline' : ''}`}
      style={style}
      onClick={open}
      onKeyDown={handleKeyDown}
      tabIndex={0}
      aria-label={`${integration.name} — ${meta.label}`}
    >
      <div className="integration-card-top">
        <KindIcon kind={integration.kind} size="lg" />
        <div className="integration-card-identity">
          <button
            type="button"
            className="integration-card-name"
            onClick={(event) => {
              event.stopPropagation();
              open();
            }}
          >
            {integration.name}
          </button>
          <div className="integration-card-sub">
            <span>{meta.label}</span>
            <span className="dot-sep">·</span>
            <span className="mono-ellipsis">{hostLine(integration)}</span>
          </div>
        </div>
        <div className="integration-card-status">
          {refreshing ? (
            <span className="status-pill tone-muted"><Spinner size={12} /> Mise à jour</span>
          ) : (
            <StatusPill status={snapshot ? snapshot.status : 'pending'} compact />
          )}
        </div>
      </div>

      <CardSummary snapshot={snapshot} integration={integration} />

      {snapshot && snapshot.ok ? (
        <div className="integration-card-footnote">
          {snapshot.warning ? <span className="footnote-warning">{snapshot.warning}</span> : <span>Dernier contrôle {formatLatency(snapshot.latencyMs)}</span>}
        </div>
      ) : (
        <div className="integration-card-footnote" />
      )}

      <div className="integration-card-footer">
        <span className="card-open-hint">
          Voir le détail <ArrowRight size={14} />
        </span>
        <div className="card-actions" onClick={stop}>
          <button type="button" className="icon-btn icon-btn-sm" onClick={() => onEdit(integration)} aria-label={`Modifier ${integration.name}`} title="Modifier">
            <Pencil size={15} />
          </button>
          <button type="button" className="icon-btn icon-btn-sm icon-btn-danger" onClick={() => onDelete(integration)} aria-label={`Supprimer ${integration.name}`} title="Supprimer">
            <Trash2 size={15} />
          </button>
        </div>
      </div>
    </article>
  );
});
