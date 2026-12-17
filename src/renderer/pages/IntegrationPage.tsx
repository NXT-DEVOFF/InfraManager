import { Suspense } from 'react';
import { AlertTriangle, ArrowLeft, ExternalLink, Pencil, RefreshCw, Trash2, WifiOff } from 'lucide-react';
import type { IntegrationPublic, Snapshot } from '../../shared/types';
import { KIND_META, kindStyle } from '../catalog';
import { InlineNotice, KindIcon, Skeleton, Spinner, StatusPill } from '../components/ui';
import { useToast } from '../components/Toast';
import { displayHost, formatLatency, formatRelative } from '../lib/format';
import { lazyNamed } from '../lib/lazy';

// Chaque type de détail est chargé uniquement quand l’intégration est ouverte.
const ProxmoxDetail = lazyNamed(() => import('./details/ProxmoxDetail'), 'ProxmoxDetail');
const PanelDetail = lazyNamed(() => import('./details/PanelDetail'), 'PanelDetail');
const DockerDetail = lazyNamed(() => import('./details/DockerDetail'), 'DockerDetail');
const SshDetail = lazyNamed(() => import('./details/SshDetail'), 'SshDetail');
const DiscordBotDetail = lazyNamed(() => import('./details/DiscordBotDetail'), 'DiscordBotDetail');
const WebhookDetail = lazyNamed(() => import('./details/WebhookDetail'), 'WebhookDetail');
const HttpDetail = lazyNamed(() => import('./details/HttpDetail'), 'HttpDetail');

interface IntegrationPageProps {
  integration: IntegrationPublic;
  snapshot?: Snapshot;
  refreshing: boolean;
  onBack: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onRefresh: () => void;
  onRefreshLater: () => void;
}

function targetLine(integration: IntegrationPublic): string {
  const config = integration.config;
  if (integration.kind === 'ssh') {
    const user = typeof config.username === 'string' ? config.username : '';
    const host = typeof config.host === 'string' ? config.host : '';
    const port = config.port !== undefined ? String(config.port) : '22';
    return host ? `${user ? `${user}@` : ''}${host}:${port}` : 'Serveur SSH';
  }
  if (integration.kind === 'discord_bot') return 'api.discord.com';
  if (integration.kind === 'discord_webhook') return 'Discord · webhook entrant';
  const url = typeof config.url === 'string' ? config.url : '';
  return displayHost(url) || KIND_META[integration.kind].shortLabel;
}

function serviceUrl(integration: IntegrationPublic): string | null {
  if (!['proxmox', 'pterodactyl', 'calagopus', 'feather', 'http_monitor'].includes(integration.kind)) return null;
  const raw = typeof integration.config.url === 'string' ? integration.config.url.trim() : '';
  if (!raw) return null;
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
}

function externalLabel(integration: IntegrationPublic): string {
  if (integration.kind === 'proxmox') return 'Ouvrir Proxmox';
  if (integration.kind === 'http_monitor') return 'Ouvrir le site';
  return 'Ouvrir le panneau';
}

const TROUBLESHOOTING: Record<IntegrationPublic['kind'], string[]> = {
  proxmox: [
    'L’interface Proxmox est joignable depuis ce PC (réseau ou VPN, port 8006).',
    'Le jeton API existe toujours et possède les droits de lecture (PVEAuditor) et de pilotage (PVEAdmin).',
    'Activez « Accepter les certificats auto-signés » si Proxmox utilise un certificat interne.',
  ],
  pterodactyl: [
    'L’URL du panneau est accessible depuis ce PC, sans /api à la fin.',
    'La clé API client est valide et n’a pas été révoquée dans Account › API Credentials.',
    'Si vous utilisez uniquement une clé application, les actions et la console restent indisponibles.',
  ],
  calagopus: [
    'L’URL du panneau est accessible depuis ce PC.',
    'La clé API est active et possède les permissions servers.read et control.*.',
    'Activez « Accepter les certificats auto-signés » si le panneau utilise un certificat interne.',
  ],
  feather: [
    'L’URL du panneau est accessible depuis ce PC.',
    'Vous avez collé la clé privée (private key) et non la clé publique.',
    'Activez « Accepter les certificats auto-signés » si le panneau utilise un certificat interne.',
  ],
  ssh: [
    'L’hôte et le port SSH sont joignables depuis ce PC.',
    'Le nom d’utilisateur, le mot de passe ou la clé privée (avec sa phrase secrète) sont corrects.',
    'Le compte autorise l’ouverture d’un shell et la lecture des métriques système.',
  ],
  docker: [
    'Le démon Docker écoute sur le réseau (port 2375 en HTTP ou 2376 en TLS).',
    'L’URL complète est correcte, par exemple http://192.168.1.20:2375.',
    'Aucun pare-feu ni VPN ne bloque l’accès au port Docker depuis ce PC.',
  ],
  discord_bot: [
    'Le jeton du bot est complet et n’a pas été réinitialisé depuis sa copie.',
    'Ce PC peut joindre discord.com (pas de blocage réseau ou de proxy).',
    'Le bot existe toujours dans le Discord Developer Portal.',
  ],
  discord_webhook: [
    'L’URL complète du webhook a été copiée depuis Discord (Paramètres du salon › Intégrations › Webhooks).',
    'Le webhook n’a pas été supprimé et le salon existe toujours.',
    'Ce PC peut joindre discord.com.',
  ],
  http_monitor: [
    'L’URL répond depuis ce PC (DNS, port, pare-feu).',
    'Le code attendu correspond bien à la réponse du service, ou laissez-le vide pour accepter 2xx et 3xx.',
    'Le mot-clé recherché est bien présent dans la réponse et la méthode GET est utilisée.',
  ],
};

function DetailSkeleton() {
  return (
    <div className="detail-stack">
      <div className="stats-grid">
        {[0, 1, 2, 3].map((item) => (
          <div className="stat-card" key={item}>
            <Skeleton width="45%" height={12} />
            <div style={{ height: 14 }} />
            <Skeleton width="55%" height={28} />
            <div style={{ height: 10 }} />
            <Skeleton width="70%" height={11} />
          </div>
        ))}
      </div>
      <div className="card table-card" style={{ padding: 24 }}>
        <div className="row gap-12">
          <Spinner size={18} />
          <span className="muted-text">Lecture des données du service…</span>
        </div>
        <div style={{ height: 22 }} />
        <Skeleton width="100%" height={44} />
        <div style={{ height: 10 }} />
        <Skeleton width="94%" height={44} />
        <div style={{ height: 10 }} />
        <Skeleton width="88%" height={44} />
        <div style={{ height: 10 }} />
        <Skeleton width="92%" height={44} />
      </div>
    </div>
  );
}

export function IntegrationPage({
  integration,
  snapshot,
  refreshing,
  onBack,
  onEdit,
  onDelete,
  onRefresh,
  onRefreshLater,
}: IntegrationPageProps) {
  const pushToast = useToast();
  const meta = KIND_META[integration.kind];
  const external = serviceUrl(integration);
  const offline = Boolean(snapshot && (!snapshot.ok || !snapshot.data));
  const pending = !snapshot;
  const showWarning = Boolean(snapshot?.ok && snapshot.status === 'degraded' && snapshot.warning && snapshot.data?.kind !== 'http_monitor');

  const openExternal = async () => {
    if (!external) return;
    try {
      await window.infra.openExternal(external);
    } catch (error) {
      pushToast('error', 'Ouverture impossible', error instanceof Error ? error.message : 'Le navigateur n’a pas pu être lancé.');
    }
  };

  return (
    <div className="page integration-page" style={kindStyle(meta.color)}>
      <button type="button" className="back-link" onClick={onBack}>
        <ArrowLeft size={15} /> Retour
      </button>

      <section className="detail-hero card">
        <div className="detail-hero-main">
          <KindIcon kind={integration.kind} size="xl" />
          <div className="detail-hero-text">
            <div className="detail-eyebrow">
              <span>{meta.label}</span>
              <span className="dot-sep">·</span>
              <span className="mono-ellipsis">{targetLine(integration)}</span>
            </div>
            <h1>{integration.name}</h1>
            {integration.description ? <p className="detail-description">{integration.description}</p> : null}
            <div className="detail-meta-row">
              {snapshot ? <StatusPill status={snapshot.status} /> : <StatusPill status="pending" />}
              <span className="detail-check-info">
                {snapshot ? `Dernier contrôle ${formatRelative(snapshot.checkedAt)} · ${formatLatency(snapshot.latencyMs)}` : 'Premier contrôle en cours…'}
              </span>
              {integration.tags.map((tag) => <span key={tag} className="tag-chip">{tag}</span>)}
            </div>
          </div>
        </div>

        <div className="detail-hero-actions">
          <button type="button" className="btn btn-secondary" onClick={onRefresh} disabled={refreshing}>
            <RefreshCw size={15} className={refreshing ? 'spin' : ''} />
            {refreshing ? 'Actualisation…' : 'Actualiser'}
          </button>
          <button type="button" className="btn btn-secondary" onClick={onEdit}>
            <Pencil size={15} /> Modifier
          </button>
          {external ? (
            <button type="button" className="btn btn-primary" onClick={() => void openExternal()}>
              <ExternalLink size={15} /> {externalLabel(integration)}
            </button>
          ) : null}
          <button type="button" className="icon-btn icon-btn-danger detail-delete-btn" onClick={onDelete} title="Supprimer l’intégration" aria-label={`Supprimer ${integration.name}`}>
            <Trash2 size={16} />
          </button>
        </div>
      </section>

      {pending ? (
        <DetailSkeleton />
      ) : offline ? (
        <section className="offline-panel card">
          <div className="offline-head">
            <span className="offline-icon"><WifiOff size={26} /></span>
            <div>
              <h2>Connexion impossible</h2>
              <p>InfraManager n’a pas pu joindre ce service. Voici la cause signalée :</p>
            </div>
          </div>
          <div className="offline-error" role="alert">{snapshot?.error ?? 'Erreur inconnue.'}</div>
          <div className="offline-columns">
            <div>
              <h3>Que vérifier ?</h3>
              <ul className="check-list">
                {TROUBLESHOOTING[integration.kind].map((item) => (
                  <li key={item}><AlertTriangle size={15} /> <span>{item}</span></li>
                ))}
              </ul>
            </div>
            <div className="offline-actions">
              <button type="button" className="btn btn-primary" onClick={onRefresh} disabled={refreshing}>
                {refreshing ? <Spinner size={15} /> : <RefreshCw size={15} />}
                {refreshing ? 'Nouvel essai…' : 'Réessayer'}
              </button>
              <button type="button" className="btn btn-secondary" onClick={onEdit}>
                <Pencil size={15} /> Modifier les paramètres
              </button>
            </div>
          </div>
        </section>
      ) : snapshot?.data ? (
        <>
          {showWarning ? (
            <InlineNotice tone="warning" title="Information">
              {snapshot.warning}
            </InlineNotice>
          ) : null}
          <Suspense fallback={<DetailSkeleton />}>
            {snapshot.data.kind === 'proxmox' ? (
              <ProxmoxDetail integration={integration} data={snapshot.data} snapshot={snapshot} refreshing={refreshing} onRefresh={onRefresh} onRefreshLater={onRefreshLater} />
            ) : snapshot.data.kind === 'panel' ? (
              <PanelDetail integration={integration} data={snapshot.data} snapshot={snapshot} refreshing={refreshing} onRefresh={onRefresh} onRefreshLater={onRefreshLater} />
            ) : snapshot.data.kind === 'docker' ? (
              <DockerDetail integration={integration} data={snapshot.data} snapshot={snapshot} refreshing={refreshing} onRefresh={onRefresh} onRefreshLater={onRefreshLater} />
            ) : snapshot.data.kind === 'ssh' ? (
              <SshDetail integration={integration} data={snapshot.data} snapshot={snapshot} refreshing={refreshing} onRefresh={onRefresh} onRefreshLater={onRefreshLater} />
            ) : snapshot.data.kind === 'discord_bot' ? (
              <DiscordBotDetail integration={integration} data={snapshot.data} snapshot={snapshot} refreshing={refreshing} onRefresh={onRefresh} onRefreshLater={onRefreshLater} />
            ) : snapshot.data.kind === 'discord_webhook' ? (
              <WebhookDetail integration={integration} data={snapshot.data} snapshot={snapshot} refreshing={refreshing} onRefresh={onRefresh} onRefreshLater={onRefreshLater} />
            ) : (
              <HttpDetail integration={integration} data={snapshot.data} snapshot={snapshot} refreshing={refreshing} onRefresh={onRefresh} onRefreshLater={onRefreshLater} />
            )}
          </Suspense>
        </>
      ) : (
        <div className="card">
          <div className="empty-block">
            <h3>Aucune donnée disponible</h3>
            <p>Actualisez pour relancer la lecture de cette intégration.</p>
          </div>
        </div>
      )}
    </div>
  );
}
