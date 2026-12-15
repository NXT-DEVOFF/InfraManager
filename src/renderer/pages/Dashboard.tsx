import { useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Boxes,
  CheckCircle2,
  Gauge,
  Info,
  Layers,
  Plus,
  Search,
  ScrollText,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { ActivityEntry, IntegrationKind, IntegrationPublic, Snapshot } from '../../shared/types';
import { CATEGORY_LIST, KIND_LIST, KIND_META, kindStyle, type CategoryId } from '../catalog';
import { formatLatency, formatRelative, pluralize } from '../lib/format';
import { IntegrationCard } from '../components/IntegrationCard';
import { EmptyBlock, KindIcon, SkeletonCard, StatCard } from '../components/ui';

interface DashboardProps {
  integrations: IntegrationPublic[];
  snapshots: Record<string, Snapshot>;
  loading: boolean;
  refreshing: boolean;
  activity: ActivityEntry[];
  onOpenIntegration: (id: string) => void;
  onOpenCategory: (categoryId: CategoryId) => void;
  onAdd: (kind?: IntegrationKind) => void;
  onEdit: (integration: IntegrationPublic) => void;
  onDelete: (integration: IntegrationPublic) => void;
  onOpenJournal: () => void;
}

function resourceCount(snapshot: Snapshot | undefined): number {
  if (!snapshot?.ok || !snapshot.data) return 0;
  const data = snapshot.data;
  if (data.kind === 'proxmox') return data.guests.length;
  if (data.kind === 'panel') return data.servers.length;
  if (data.kind === 'docker') return data.containers.length;
  return 0;
}

function formatActivityTime(ts: string): string {
  return formatRelative(ts);
}

function ActivityIcon({ level }: { level: ActivityEntry['level'] }) {
  if (level === 'success') return <CheckCircle2 size={16} />;
  if (level === 'error') return <AlertCircle size={16} />;
  if (level === 'warning') return <AlertTriangle size={16} />;
  return <Info size={16} />;
}

function Onboarding({ onAdd }: { onAdd: (kind?: IntegrationKind) => void }) {
  return (
    <div className="onboarding">
      <section className="onboarding-hero">
        <div className="onboarding-copy">
          <span className="eyebrow-chip"><span className="eyebrow-chip-dot" /> Prêt à connecter votre infrastructure</span>
          <h2>Toute votre infrastructure,<br /><span>un seul écran.</span></h2>
          <p>
            Proxmox, panneaux de jeux, VPS, Docker, bots Discord et sites web : ajoutez vos services,
            surveillez leur santé et pilotez-les sans jongler entre les onglets.
          </p>
          <div className="onboarding-actions">
            <button type="button" className="btn btn-primary btn-lg" onClick={() => onAdd()}>
              <Plus size={18} /> Ajouter une intégration
            </button>
            <span className="onboarding-trust"><ShieldCheck size={15} /> Clés chiffrées sur ce PC</span>
          </div>
        </div>
        <div className="onboarding-visual" aria-hidden="true">
          <div className="visual-grid" />
          <div className="visual-card visual-card-a" style={kindStyle('#E5484D')}>
            <span className="visual-card-icon"><KIND_META.proxmox.icon size={18} /></span>
            <div>
              <strong>Proxmox · Paris</strong>
              <span className="visual-lines"><i style={{ width: '78%' }} /><i style={{ width: '52%' }} /></span>
            </div>
            <span className="visual-dot ok" />
          </div>
          <div className="visual-card visual-card-b" style={kindStyle('#B4B4BC')}>
            <span className="visual-card-icon"><KIND_META.pterodactyl.icon size={18} /></span>
            <div>
              <strong>Panneau de jeux</strong>
              <span className="visual-lines"><i style={{ width: '64%' }} /><i style={{ width: '82%' }} /></span>
            </div>
            <span className="visual-dot ok" />
          </div>
          <div className="visual-card visual-card-c" style={kindStyle('#9A9AA4')}>
            <span className="visual-card-icon"><KIND_META.ssh.icon size={18} /></span>
            <div>
              <strong>VPS · Francfort</strong>
              <span className="visual-lines"><i style={{ width: '70%' }} /><i style={{ width: '44%' }} /></span>
            </div>
            <span className="visual-dot ok" />
          </div>
          <div className="visual-card visual-card-d" style={kindStyle('#A8A8B2')}>
            <span className="visual-card-icon"><KIND_META.docker.icon size={18} /></span>
            <div>
              <strong>Docker · 12 conteneurs</strong>
              <span className="visual-lines"><i style={{ width: '84%' }} /><i style={{ width: '60%' }} /></span>
            </div>
            <span className="visual-dot info" />
          </div>
        </div>
      </section>

      <section className="onboarding-section">
        <div className="section-header">
          <div className="section-header-left">
            <div>
              <h2 className="section-title">Démarrage rapide</h2>
              <p className="section-subtitle">Choisissez ce que vous voulez connecter en premier. Vous pourrez tout ajouter ensuite.</p>
            </div>
          </div>
        </div>
        <div className="quickstart-grid">
          {KIND_LIST.map((meta) => {
            return (
              <button key={meta.kind} type="button" className="quickstart-card" style={kindStyle(meta.color)} onClick={() => onAdd(meta.kind)}>
                <KindIcon kind={meta.kind} size="md" />
                <span className="quickstart-text">
                  <span className="quickstart-title">{meta.label}</span>
                  <span className="quickstart-desc">{meta.description}</span>
                </span>
                <Plus size={16} className="quickstart-plus" />
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}

export function Dashboard({
  integrations,
  snapshots,
  loading,
  refreshing,
  activity,
  onOpenIntegration,
  onOpenCategory,
  onAdd,
  onEdit,
  onDelete,
  onOpenJournal,
}: DashboardProps) {
  const [query, setQuery] = useState('');

  const stats = useMemo(() => {
    const snapshotList = integrations.map((integration) => snapshots[integration.id]).filter((item): item is Snapshot => Boolean(item));
    const online = snapshotList.filter((snapshot) => snapshot.ok && snapshot.status === 'online').length;
    const degraded = snapshotList.filter((snapshot) => snapshot.ok && snapshot.status === 'degraded').length;
    const offline = snapshotList.filter((snapshot) => !snapshot.ok || snapshot.status === 'offline').length;
    const resources = integrations.reduce((sum, integration) => sum + resourceCount(snapshots[integration.id]), 0);
    const latencies = snapshotList.filter((snapshot) => snapshot.ok).map((snapshot) => snapshot.latencyMs);
    const avgLatency = latencies.length > 0 ? latencies.reduce((sum, value) => sum + value, 0) / latencies.length : null;
    const checked = online + degraded + offline;
    return { online, degraded, offline, resources, avgLatency, checked };
  }, [integrations, snapshots]);

  const categoryCounts = useMemo(() => {
    const counts = Object.fromEntries(CATEGORY_LIST.map((category) => [category.id, 0])) as Record<CategoryId, number>;
    for (const integration of integrations) counts[KIND_META[integration.kind].categoryId] += 1;
    return counts;
  }, [integrations]);

  const sortedIntegrations = useMemo(() => {
    const order = new Map(KIND_LIST.map((meta, index) => [meta.kind, index]));
    return [...integrations].sort((a, b) => (order.get(a.kind) ?? 99) - (order.get(b.kind) ?? 99) || a.name.localeCompare(b.name, 'fr'));
  }, [integrations]);

  const filteredIntegrations = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return sortedIntegrations;
    return sortedIntegrations.filter((integration) => {
      const meta = KIND_META[integration.kind];
      const configText = Object.values(integration.config).map((value) => String(value)).join(' ');
      return `${integration.name} ${integration.description} ${meta.label} ${integration.tags.join(' ')} ${configText}`.toLowerCase().includes(term);
    });
  }, [sortedIntegrations, query]);

  const problems = useMemo(
    () => integrations.filter((integration) => snapshots[integration.id] && (!snapshots[integration.id].ok || snapshots[integration.id].status !== 'online')),
    [integrations, snapshots],
  );

  const recentActivity = activity.slice(0, 6);

  if (loading && integrations.length === 0) {
    return (
      <div className="page dashboard-page">
        <div className="page-hero">
          <div>
            <div className="page-eyebrow">Centre de contrôle</div>
            <h1>Vue d’ensemble</h1>
            <p>Pilotez vos serveurs, panneaux et services depuis un seul écran.</p>
          </div>
        </div>
        <div className="stats-grid">
          {[0, 1, 2, 3].map((item) => <SkeletonCard key={item} />)}
        </div>
        <div className="integration-grid">
          {[0, 1, 2].map((item) => <SkeletonCard key={item} />)}
        </div>
      </div>
    );
  }

  return (
    <div className="page dashboard-page">
      <div className="page-hero">
        <div>
          <div className="page-eyebrow">Centre de contrôle</div>
          <h1>Vue d’ensemble</h1>
          <p>Pilotez vos serveurs, panneaux et services depuis un seul écran.</p>
        </div>
        {integrations.length > 0 ? (
          <div className="hero-actions">
            <button type="button" className="btn btn-ghost" onClick={onOpenJournal}>
              <ScrollText size={16} /> Journal
            </button>
            <button type="button" className="btn btn-primary" onClick={() => onAdd()}>
              <Plus size={16} /> Ajouter une intégration
            </button>
          </div>
        ) : null}
      </div>

      {integrations.length === 0 ? (
        <Onboarding onAdd={onAdd} />
      ) : (
        <>
          <div className="stats-grid">
            <StatCard
              label="Intégrations"
              value={integrations.length}
              sub={`${stats.online} en ligne · ${stats.degraded + stats.offline} à vérifier`}
              icon={<Layers size={18} />}
              tone="info"
              loading={stats.checked === 0 && refreshing}
            />
            <StatCard
              label="Ressources pilotées"
              value={stats.resources}
              sub="VM, LXC, serveurs de jeux, conteneurs"
              icon={<Boxes size={18} />}
              tone="accent"
              loading={refreshing && Object.keys(snapshots).length === 0}
            />
            <StatCard
              label="Services en ligne"
              value={stats.checked > 0 ? `${stats.online}/${stats.checked}` : '—'}
              sub={stats.checked === 0 ? 'Vérification en cours…' : stats.degraded + stats.offline > 0 ? `${stats.degraded} dégradé(s) · ${stats.offline} hors ligne` : 'Tous les services répondent'}
              icon={<Activity size={18} />}
              tone={stats.offline > 0 ? 'danger' : stats.degraded > 0 ? 'warning' : 'success'}
              loading={stats.checked === 0 && refreshing}
            />
            <StatCard
              label="Latence moyenne"
              value={formatLatency(stats.avgLatency)}
              sub="Temps de réponse des API"
              icon={<Gauge size={18} />}
              tone="warning"
              loading={stats.checked === 0 && refreshing}
            />
          </div>

          {problems.length > 0 ? (
            <div className="incident-strip" role="status">
              <div className="incident-strip-lead">
                <span className="incident-icon"><AlertTriangle size={18} /></span>
                <div>
                  <strong>{pluralize(problems.length, 'intégration demande', 'intégrations demandent')} votre attention</strong>
                  <span>Ouvrez le détail pour voir la cause et corriger la connexion.</span>
                </div>
              </div>
              <div className="incident-chips">
                {problems.slice(0, 4).map((integration) => (
                  <button key={integration.id} type="button" className="incident-chip" onClick={() => onOpenIntegration(integration.id)}>
                    <span className={`incident-chip-dot ${snapshots[integration.id]?.status === 'degraded' ? 'is-warn' : ''}`} />
                    {integration.name}
                    <ArrowUpRight size={13} />
                  </button>
                ))}
                {problems.length > 4 ? <span className="incident-more">+{problems.length - 4}</span> : null}
              </div>
            </div>
          ) : null}

          <section>
            <div className="section-header">
              <div className="section-header-left">
                <div>
                  <h2 className="section-title">Votre infrastructure</h2>
                  <p className="section-subtitle">
                    {integrations.length === 1 ? '1 intégration connectée' : `${integrations.length} intégrations connectées`} · cliquez sur une carte pour piloter le service.
                  </p>
                </div>
              </div>
              {integrations.length > 3 ? (
                <div className="section-header-actions">
                  <div className="search-field">
                    <Search size={15} className="search-field-icon" />
                    <input
                      type="search"
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                      placeholder="Rechercher une intégration…"
                      aria-label="Rechercher une intégration"
                    />
                    {query ? (
                      <button type="button" className="search-clear" onClick={() => setQuery('')} aria-label="Effacer la recherche">
                        <X size={14} />
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>

            {filteredIntegrations.length === 0 ? (
              <EmptyBlock
                icon={<Search size={22} />}
                title="Aucun résultat"
                text={`Aucune intégration ne correspond à « ${query} ».`}
                action={<button type="button" className="btn btn-secondary btn-sm" onClick={() => setQuery('')}>Effacer la recherche</button>}
              />
            ) : (
              <div className="integration-grid">
                {filteredIntegrations.map((integration) => (
                  <IntegrationCard
                    key={integration.id}
                    integration={integration}
                    snapshot={snapshots[integration.id]}
                    refreshing={refreshing && !snapshots[integration.id]}
                    onOpen={() => onOpenIntegration(integration.id)}
                    onEdit={() => onEdit(integration)}
                    onDelete={() => onDelete(integration)}
                  />
                ))}
              </div>
            )}
          </section>

          <div className="dashboard-bottom">
            <section className="card activity-card">
              <div className="section-header compact">
                <div className="section-header-left">
                  <span className="section-header-icon"><ScrollText size={17} /></span>
                  <div>
                    <h2 className="section-title">Activité récente</h2>
                    <p className="section-subtitle">Vos dernières actions et alertes.</p>
                  </div>
                </div>
                <div className="section-header-actions">
                  <button type="button" className="link-btn" onClick={onOpenJournal}>
                    Tout le journal <ArrowRight size={14} />
                  </button>
                </div>
              </div>
              {recentActivity.length === 0 ? (
                <div className="activity-empty">
                  <ScrollText size={20} />
                  <div>
                    <strong>Aucune activité pour le moment</strong>
                    <span>Les actions de pilotage et les événements importants apparaîtront ici.</span>
                  </div>
                </div>
              ) : (
                <ul className="activity-list">
                  {recentActivity.map((entry) => (
                    <li key={entry.id} className="activity-row">
                      <span className={`activity-icon tone-${entry.level}`}><ActivityIcon level={entry.level} /></span>
                      <div className="activity-main">
                        <div className="activity-message">{entry.message}</div>
                        {entry.detail ? <div className="activity-detail">{entry.detail}</div> : null}
                      </div>
                      <div className="activity-meta">
                        {entry.integrationName ? <span className="activity-tag">{entry.integrationName}</span> : null}
                        <time dateTime={entry.ts} title={new Date(entry.ts).toLocaleString('fr-FR')}>{formatActivityTime(entry.ts)}</time>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="card category-card">
              <div className="section-header compact">
                <div className="section-header-left">
                  <div>
                    <h2 className="section-title">Par catégorie</h2>
                    <p className="section-subtitle">Répartition de vos intégrations.</p>
                  </div>
                </div>
              </div>
              <div className="category-breakdown">
                {CATEGORY_LIST.map((category) => {
                  const Icon = category.icon;
                  const count = categoryCounts[category.id] ?? 0;
                  const width = integrations.length > 0 ? Math.round((count / integrations.length) * 100) : 0;
                  return (
                    <button
                      key={category.id}
                      type="button"
                      className="category-row"
                      onClick={() => onOpenCategory(category.id)}
                      style={kindStyle(category.color)}
                    >
                      <span className="category-row-icon"><Icon size={16} /></span>
                      <span className="category-row-main">
                        <span className="category-row-top">
                          <span className="category-row-label">{category.label}</span>
                          <span className="category-row-count">{count}</span>
                        </span>
                        <span className="category-row-bar"><i style={{ width: `${width}%` }} /></span>
                      </span>
                      <ArrowRight size={14} className="category-row-arrow" />
                    </button>
                  );
                })}
              </div>
              <div className="category-card-footer">
                <button type="button" className="btn btn-secondary btn-sm btn-block" onClick={() => onAdd()}>
                  <Plus size={15} /> Ajouter un service
                </button>
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
