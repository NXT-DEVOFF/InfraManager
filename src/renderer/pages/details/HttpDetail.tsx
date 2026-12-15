import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  Globe,
  Link2,
  RotateCw,
  Search,
} from 'lucide-react';
import type { HttpMonitorData } from '../../../shared/types';
import { SectionHeader, StatCard, Spinner } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { displayHost, formatDateTime, formatLatency, formatNumber } from '../../lib/format';
import type { DetailProps } from './types';

export function HttpDetail({ integration, data, snapshot, refreshing, onRefresh }: DetailProps<HttpMonitorData>) {
  const pushToast = useToast();
  const degraded = snapshot.status !== 'online';
  const expectedStatus = typeof integration.config.expectedStatus === 'number' && integration.config.expectedStatus > 0 ? String(integration.config.expectedStatus) : '';
  const keyword = typeof integration.config.keyword === 'string' ? integration.config.keyword : '';
  const method = typeof integration.config.method === 'string' ? integration.config.method : 'GET';
  const watchedUrl = data.url;
  const finalUrl = data.finalUrl;

  const openUrl = async () => {
    try {
      await window.infra.openExternal(watchedUrl);
    } catch (error) {
      pushToast('error', 'Ouverture impossible', error instanceof Error ? error.message : 'Le navigateur n’a pas pu être lancé.');
    }
  };

  return (
    <div className="detail-stack">
      <section className={`http-hero ${degraded ? 'is-degraded' : 'is-healthy'}`}>
        <div className="http-hero-main">
          <span className="http-hero-icon">
            {degraded ? <AlertTriangle size={26} /> : <CheckCircle2 size={26} />}
          </span>
          <div className="http-hero-text">
            <div className="http-hero-eyebrow">{degraded ? 'Contrôle à vérifier' : 'Service disponible'}</div>
            <h2>
              HTTP {data.statusCode ?? '—'}
              {data.statusText ? <span className="http-reason">{data.statusText}</span> : null}
            </h2>
            <p>{degraded ? snapshot.warning ?? 'Le contrôle HTTP n’a pas rempli les conditions attendues.' : `Le service a répondu correctement en ${formatLatency(data.responseMs)}.`}</p>
          </div>
        </div>
        <div className="http-hero-side">
          <div className="http-latency-block">
            <span className="http-latency-value">{formatLatency(data.responseMs)}</span>
            <span className="http-latency-label">Temps de réponse</span>
          </div>
          <div className="http-hero-actions">
            <button type="button" className="btn btn-secondary" onClick={onRefresh} disabled={refreshing}>
              {refreshing ? <Spinner size={15} /> : <RotateCw size={15} />}
              {refreshing ? 'Contrôle…' : 'Relancer le contrôle'}
            </button>
            <button type="button" className="btn btn-primary" onClick={() => void openUrl()}>
              <ExternalLink size={15} /> Ouvrir le site
            </button>
          </div>
        </div>
      </section>

      <div className="stats-grid">
        <StatCard
          label="Code HTTP"
          value={data.statusCode ?? '—'}
          sub={expectedStatus ? `Code attendu : ${expectedStatus}` : 'Plage acceptée : 2xx ou 3xx'}
          icon={<Activity size={18} />}
          tone={degraded ? 'warning' : 'success'}
        />
        <StatCard
          label="Latence"
          value={formatLatency(data.responseMs)}
          sub="Mesurée depuis ce poste"
          icon={<Clock size={18} />}
          tone={data.responseMs > 2000 ? 'warning' : 'info'}
        />
        <StatCard
          label="Mot-clé attendu"
          value={keyword ? (data.keywordFound === true ? 'Trouvé' : data.keywordFound === false ? 'Absent' : 'Non vérifié') : 'Aucun'}
          sub={keyword ? `Recherche de « ${keyword} »` : 'Aucun mot-clé configuré pour ce contrôle'}
          icon={<Search size={18} />}
          tone={keyword ? (data.keywordFound === true ? 'success' : data.keywordFound === false ? 'warning' : 'info') : 'neutral'}
        />
        <StatCard
          label="Redirection"
          value={finalUrl ? 'Oui' : 'Non'}
          sub={finalUrl ? displayHost(finalUrl) : 'La réponse finale est servie par l’URL initiale'}
          icon={<Link2 size={18} />}
          tone={finalUrl ? 'info' : 'neutral'}
        />
      </div>

      <div className="http-grid">
        <section className="card http-info-card">
          <SectionHeader title="Détails de la vérification" subtitle="Paramètres utilisés et réponse du service." icon={<FileText size={17} />} />
          <dl className="info-list">
            <div className="info-row">
              <dt>URL surveillée</dt>
              <dd className="info-dd-actions">
                <span className="mono info-url" title={watchedUrl}>{watchedUrl}</span>
                <button type="button" className="icon-btn icon-btn-sm" onClick={() => void openUrl()} aria-label="Ouvrir le site dans le navigateur" title="Ouvrir dans le navigateur">
                  <ExternalLink size={14} />
                </button>
              </dd>
            </div>
            {finalUrl ? (
              <div className="info-row">
                <dt>URL finale</dt>
                <dd><span className="mono info-url" title={finalUrl}>{finalUrl}</span></dd>
              </div>
            ) : null}
            <div className="info-row">
              <dt>Méthode HTTP</dt>
              <dd><span className="badge tone-neutral mono">{method}</span></dd>
            </div>
            <div className="info-row">
              <dt>Code attendu</dt>
              <dd>{expectedStatus ? <span className="mono">{expectedStatus}</span> : 'Toute réponse 2xx ou 3xx'}</dd>
            </div>
            <div className="info-row">
              <dt>Mot-clé attendu</dt>
              <dd>{keyword ? <span className="mono">{keyword}</span> : <span className="muted-text">Aucun</span>}{method === 'HEAD' && keyword ? ' (non vérifié en HEAD)' : ''}</dd>
            </div>
            <div className="info-row">
              <dt>Type de contenu</dt>
              <dd><span className="mono">{data.contentType ?? 'Non communiqué'}</span></dd>
            </div>
            <div className="info-row">
              <dt>Dernier contrôle</dt>
              <dd>{formatDateTime(snapshot.checkedAt)}</dd>
            </div>
            <div className="info-row">
              <dt>Certificats auto-signés</dt>
              <dd>{integration.config.ignoreTls === true ? 'Acceptés pour ce contrôle' : 'Refusés (vérification TLS stricte)'}</dd>
            </div>
          </dl>
        </section>

        <aside className="http-side">
          <section className="card http-summary-card">
            <div className="http-summary-icon"><Globe size={22} /></div>
            <h3>Disponibilité du service</h3>
            <p>
              {degraded
                ? 'Le service répond ou tente de répondre, mais le contrôle n’est pas conforme. Vérifiez l’URL, le code attendu ou le mot-clé configuré.'
                : 'Le service répond dans les conditions attendues. La surveillance se répète à chaque actualisation automatique ou manuelle.'}
            </p>
            <div className="http-summary-metrics">
              <div>
                <span>Réponse</span>
                <strong>{formatNumber(data.responseMs)} ms</strong>
              </div>
              <div>
                <span>Statut</span>
                <strong>{degraded ? 'À vérifier' : 'Conforme'}</strong>
              </div>
            </div>
          </section>

          <section className="card tip-card">
            <h3>Conseil de surveillance</h3>
            <p>
              Pour une API, utilisez une URL dédiée comme <code>/health</code> et un code attendu précis (par exemple 200). Pour un site, laissez le code vide
              pour accepter les redirections 2xx et 3xx.
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}
