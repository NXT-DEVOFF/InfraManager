import { useMemo } from 'react';
import { ArrowRight, CheckCircle2, Clock, ExternalLink, Gamepad2, Plus, Rocket, ShieldCheck, Sparkles } from 'lucide-react';
import type { ActivityEntry, DeployKind, IntegrationKind, IntegrationPublic } from '../../shared/types';
import { DEPLOY_TARGETS, isDeployActivity, type DeployTargetMeta } from '../lib/deploy';
import { kindStyle } from '../catalog';
import { formatRelative } from '../lib/format';
import { KindIcon, SectionHeader } from '../components/ui';

interface DeployPageProps {
  integrations: IntegrationPublic[];
  activity: ActivityEntry[];
  onDeploy: (kind: DeployKind, integrationId: string) => void;
  onNewDeploy: () => void;
  onAddIntegration: (kind: IntegrationKind) => void;
  onOpenIntegration: (id: string) => void;
}

function TargetCard({
  target,
  integrations,
  onDeploy,
  onAddIntegration,
  onOpenIntegration,
}: {
  target: DeployTargetMeta;
  integrations: IntegrationPublic[];
  onDeploy: (kind: DeployKind, integrationId: string) => void;
  onAddIntegration: (kind: IntegrationKind) => void;
  onOpenIntegration: (id: string) => void;
}) {
  const Icon = target.icon;
  return (
    <article className="deploy-target-card" style={kindStyle(target.color)}>
      <div className="deploy-target-head">
        <span className="deploy-target-icon">
          <Icon size={20} strokeWidth={1.9} />
        </span>
        <div className="grow">
          <h3>{target.label}</h3>
          <p>{target.description}</p>
        </div>
      </div>

      <div className="deploy-target-requirement">
        <ShieldCheck size={13} />
        <span>{target.requirement}</span>
      </div>

      {integrations.length === 0 ? (
        <div className="deploy-target-empty">
          <span>Aucune intégration {target.integrationKind === 'proxmox' ? 'Proxmox' : target.integrationKind === 'pterodactyl' ? 'Pterodactyl' : 'FeatherPanel'} connectée.</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onAddIntegration(target.integrationKind)}>
            <Plus size={14} /> Connecter
          </button>
        </div>
      ) : (
        <ul className="deploy-target-list">
          {integrations.map((integration) => (
            <li key={integration.id}>
              <button type="button" className="deploy-target-name" onClick={() => onOpenIntegration(integration.id)} title={`Ouvrir ${integration.name}`}>
                <KindIcon kind={integration.kind} size="sm" />
                <span>{integration.name}</span>
              </button>
              <button type="button" className="btn btn-primary btn-xs" onClick={() => onDeploy(target.kind, integration.id)}>
                Créer <ArrowRight size={13} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

function panelCreateUrl(integration: IntegrationPublic): string | null {
  const raw = typeof integration.config.url === 'string' ? integration.config.url.trim() : '';
  if (!raw) return null;
  const base = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
  return `${base.replace(/\/+$/, '')}/admin/servers/new`;
}

export function DeployPage({ integrations, activity, onDeploy, onNewDeploy, onAddIntegration, onOpenIntegration }: DeployPageProps) {
  const calagopusIntegrations = integrations.filter((entry) => entry.kind === 'calagopus');
  const deployments = useMemo(
    () => activity.filter((entry) => entry.level === 'success' && isDeployActivity(entry.message)).slice(0, 8),
    [activity],
  );

  return (
    <div className="page deploy-page">
      <div className="page-hero">
        <div className="page-hero-title">
          <span className="page-title-icon"><Rocket size={24} /></span>
          <div>
            <div className="page-eyebrow">Infrastructure · Déploiement</div>
            <h1>Déploiement</h1>
            <p>Créez une machine virtuelle, un conteneur ou un serveur de jeux directement depuis InfraManager.</p>
          </div>
        </div>
        <div className="hero-actions">
          <button type="button" className="btn btn-primary" onClick={onNewDeploy}>
            <Plus size={16} /> Nouveau déploiement
          </button>
        </div>
      </div>

      <div className="deploy-target-grid">
        {DEPLOY_TARGETS.map((target) => (
          <TargetCard
            key={target.kind}
            target={target}
            integrations={integrations.filter((integration) => integration.kind === target.integrationKind)}
            onDeploy={onDeploy}
            onAddIntegration={onAddIntegration}
            onOpenIntegration={onOpenIntegration}
          />
        ))}
        <article className="deploy-target-card deploy-target-wide" style={kindStyle('#A1A1AA')}>
          <div className="deploy-target-head">
            <span className="deploy-target-icon">
              <Gamepad2 size={20} strokeWidth={1.9} />
            </span>
            <div className="grow">
              <h3>Serveur de jeux Calagopus</h3>
              <p>L’API Calagopus ne permet pas encore de créer un serveur. Ouvrez le formulaire de création du panneau, puis pilotez le serveur depuis InfraManager.</p>
            </div>
          </div>

          {calagopusIntegrations.length === 0 ? (
            <div className="deploy-target-empty">
              <span>Aucune intégration Calagopus connectée.</span>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => onAddIntegration('calagopus')}>
                <Plus size={14} /> Connecter
              </button>
            </div>
          ) : (
            <ul className="deploy-target-list">
              {calagopusIntegrations.map((integration) => {
                const href = panelCreateUrl(integration);
                return (
                  <li key={integration.id}>
                    <button type="button" className="deploy-target-name" onClick={() => onOpenIntegration(integration.id)} title={`Ouvrir ${integration.name}`}>
                      <KindIcon kind={integration.kind} size="sm" />
                      <span>{integration.name}</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-xs"
                      disabled={!href}
                      onClick={() => {
                        if (href) void window.infra.openExternal(href).catch(() => undefined);
                      }}
                    >
                      Ouvrir le panneau <ExternalLink size={13} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </article>
      </div>

      <div className="deploy-bottom">
        <section className="card deploy-history">
          <SectionHeader
            title="Derniers déploiements"
            subtitle={deployments.length === 0 ? 'Aucune création enregistrée pour le moment' : 'Créations réussies, du plus récent au plus ancien'}
            icon={<Clock size={17} />}
          />
          {deployments.length === 0 ? (
            <div className="deploy-history-empty">
              <Sparkles size={18} />
              <div>
                <strong>Rien à afficher</strong>
                <span>Vos prochaines créations apparaîtront ici et dans le journal d’activité.</span>
              </div>
            </div>
          ) : (
            <ul className="deploy-history-list">
              {deployments.map((entry) => (
                <li key={entry.id}>
                  <span className="deploy-history-icon"><CheckCircle2 size={15} /></span>
                  <div className="grow">
                    <div className="deploy-history-message">{entry.message}</div>
                    {entry.detail ? <div className="deploy-history-detail">{entry.detail}</div> : null}
                  </div>
                  <span className="deploy-history-time">{formatRelative(entry.ts)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card deploy-tips">
          <SectionHeader title="Bon à savoir" subtitle="Trois points avant de lancer une création" icon={<ShieldCheck size={17} />} />
          <ul className="deploy-tip-list">
            <li>
              <strong>Proxmox</strong>
              <span>Le jeton doit avoir le rôle PVEAdmin sur le nœud et le stockage. Le VMID proposé vient de Proxmox.</span>
            </li>
            <li>
              <strong>Pterodactyl</strong>
              <span>La création passe par l’API application. Il faut une allocation libre sur le nœud choisi.</span>
            </li>
            <li>
              <strong>FeatherPanel</strong>
              <span>La clé API doit appartenir à un administrateur. Le royaume est déduit du sort sélectionné.</span>
            </li>
          </ul>
        </section>
      </div>
    </div>
  );
}
