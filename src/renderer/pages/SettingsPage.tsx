import { useState } from 'react';
import {
  Check,
  Clock,
  Database,
  ExternalLink,
  FolderOpen,
  KeyRound,
  Layers,
  Lock,
  RefreshCw,
  ScrollText,
  ShieldCheck,
} from 'lucide-react';
import type { AppInfo, AppSettings } from '../../shared/types';
import { KIND_LIST, kindStyle } from '../catalog';
import { useToast } from '../components/Toast';
import { BrandMark } from '../components/BrandMark';
import { KindIcon, Skeleton, Spinner } from '../components/ui';

interface SettingsPageProps {
  appInfo: AppInfo | null;
  settings: AppSettings | null;
  integrationCount: number;
  activityCount: number;
  onSaveSettings: (autoRefreshSeconds: number) => Promise<void>;
  onOpenDataDir: () => void;
}

const REFRESH_OPTIONS: { value: number; label: string }[] = [
  { value: 30, label: '30 s' },
  { value: 60, label: '60 s' },
  { value: 120, label: '2 min' },
  { value: 300, label: '5 min' },
  { value: 0, label: 'Désactivé' },
];

export function SettingsPage({ appInfo, settings, integrationCount, activityCount, onSaveSettings, onOpenDataDir }: SettingsPageProps) {
  const pushToast = useToast();
  const [savingInterval, setSavingInterval] = useState<number | null>(null);

  const changeInterval = async (seconds: number) => {
    if (!settings || settings.autoRefreshSeconds === seconds || savingInterval !== null) return;
    setSavingInterval(seconds);
    try {
      await onSaveSettings(seconds);
      pushToast('success', 'Actualisation automatique mise à jour', seconds === 0 ? 'Seule l’actualisation manuelle est active.' : `Les données seront rafraîchies toutes les ${seconds < 60 ? `${seconds} secondes` : `${seconds / 60} minutes`}.`);
    } catch (error) {
      pushToast('error', 'Réglage non enregistré', error instanceof Error ? error.message : 'Veuillez réessayer.');
    } finally {
      setSavingInterval(null);
    }
  };

  const openDoc = async (url: string | undefined) => {
    if (!url) return;
    try {
      await window.infra.openExternal(url);
    } catch (error) {
      pushToast('error', 'Ouverture impossible', error instanceof Error ? error.message : 'Le navigateur n’a pas pu être lancé.');
    }
  };

  return (
    <div className="page settings-page">
      <div className="page-hero">
        <div>
          <div className="page-eyebrow">Configuration</div>
          <h1>Paramètres</h1>
          <p>Réglez le rythme de surveillance et vérifiez la sécurité de vos identifiants.</p>
        </div>
      </div>

      <div className="settings-grid">
        <div className="settings-column">
          <section className="card settings-card">
            <div className="settings-card-head">
              <span className="settings-card-icon"><RefreshCw size={18} /></span>
              <div>
                <h2>Actualisation automatique</h2>
                <p>Fréquence à laquelle InfraManager interroge vos services pour mettre à jour le tableau de bord. La fenêtre doit être visible.</p>
              </div>
            </div>
            {settings ? (
              <>
                <div className="segmented-control" role="radiogroup" aria-label="Intervalle d’actualisation automatique">
                  {REFRESH_OPTIONS.map((option) => {
                    const active = settings.autoRefreshSeconds === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        className={`segment ${active ? 'active' : ''}`}
                        disabled={savingInterval !== null}
                        onClick={() => void changeInterval(option.value)}
                      >
                        {savingInterval === option.value ? <Spinner size={13} /> : active ? <Check size={14} /> : null}
                        {option.label}
                      </button>
                    );
                  })}
                </div>
                <div className="settings-hint">
                  <Clock size={15} />
                  <span>
                    {settings.autoRefreshSeconds === 0
                      ? 'L’actualisation automatique est désactivée. Utilisez le bouton Actualiser en haut à droite quand vous le souhaitez.'
                      : `Les services sont interrogés automatiquement toutes les ${settings.autoRefreshSeconds <= 60 ? `${settings.autoRefreshSeconds} secondes` : `${settings.autoRefreshSeconds / 60} minutes`}.`}
                  </span>
                </div>
              </>
            ) : (
              <Skeleton width="70%" height={38} />
            )}
          </section>

          <section className="card settings-card">
            <div className="settings-card-head">
              <span className="settings-card-icon"><ShieldCheck size={18} /></span>
              <div>
                <h2>Sécurité et données locales</h2>
                <p>InfraManager fonctionne sans compte en ligne et sans serveur intermédiaire.</p>
              </div>
            </div>

            {appInfo ? (
              <>
                <div className="settings-rows">
                  <div className="settings-row">
                    <div className="settings-row-icon"><Lock size={17} /></div>
                    <div className="grow">
                      <div className="settings-row-title">Chiffrement des identifiants</div>
                      <div className="settings-row-desc">
                        Clés API, jetons, mots de passe et clés SSH sont chiffrés au repos{appInfo.cipherSecure ? ' par le système d’exploitation' : ' par un coffre local'}.
                      </div>
                    </div>
                    <span className={`settings-value-badge ${appInfo.cipherSecure ? 'is-secure' : 'is-local'}`}>{appInfo.cipherLabel}</span>
                  </div>
                  <div className="settings-row">
                    <div className="settings-row-icon"><Database size={17} /></div>
                    <div className="grow">
                      <div className="settings-row-title">Dossier de données</div>
                      <div className="settings-row-path" title={appInfo.dataDir}>{appInfo.dataDir}</div>
                    </div>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenDataDir}>
                      <FolderOpen size={14} /> Ouvrir
                    </button>
                  </div>
                </div>

                <div className="settings-stats">
                  <div className="settings-stat">
                    <Layers size={16} />
                    <strong>{integrationCount}</strong>
                    <span>{integrationCount > 1 ? 'intégrations' : 'intégration'}</span>
                  </div>
                  <div className="settings-stat">
                    <ScrollText size={16} />
                    <strong>{activityCount}</strong>
                    <span>{activityCount > 1 ? 'événements journalisés' : 'événement journalisé'}</span>
                  </div>
                </div>

                <div className="settings-note">
                  <ShieldCheck size={15} />
                  <p>
                    Les identifiants ne quittent jamais ce PC en clair. InfraManager contacte uniquement les services que vous avez configurés
                    (Proxmox, panneaux, serveurs, Docker, Discord, sites surveillés). Les secrets sont déchiffrés uniquement au moment d’appeler l’API concernée.
                  </p>
                </div>
              </>
            ) : (
              <Skeleton width="100%" height={110} />
            )}
          </section>

          <section className="card settings-card">
            <div className="settings-card-head">
              <span className="settings-card-icon"><KeyRound size={18} /></span>
              <div>
                <h2>Où créer vos identifiants ?</h2>
                <p>Accédez rapidement aux guides officielles de chaque service.</p>
              </div>
            </div>
            <div className="settings-guide-grid">
              {KIND_LIST.map((meta) => (
                <div key={meta.kind} className="settings-guide-item" style={kindStyle(meta.color)}>
                  <KindIcon kind={meta.kind} size="md" />
                  <div className="grow">
                    <div className="settings-guide-title">{meta.label}</div>
                    <div className="settings-guide-desc">{meta.guideTitle}</div>
                  </div>
                  {meta.docUrl ? (
                    <button
                      type="button"
                      className="icon-btn icon-btn-sm"
                      title={meta.docLabel ?? 'Ouvrir la documentation'}
                      aria-label={`Ouvrir la documentation ${meta.label}`}
                      onClick={() => void openDoc(meta.docUrl)}
                    >
                      <ExternalLink size={15} />
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          </section>
        </div>

        <aside className="settings-column settings-side">
          <section className="card about-card">
            <div className="about-brand">
              <BrandMark size={52} />
              <div>
                <h2>InfraManager</h2>
                <span>Version {appInfo?.version ?? '…'}</span>
              </div>
            </div>
            <p className="about-text">
              La console de bureau qui rassemble votre infrastructure : Proxmox, panneaux de jeux, VPS, Docker, bots Discord et supervision HTTP.
            </p>
            <ul className="about-features">
              <li><Check size={15} /> Connexion directe aux API, sans serveur intermédiaire</li>
              <li><Check size={15} /> Secrets chiffrés localement</li>
              <li><Check size={15} /> Terminal SSH et consoles de jeux intégrés</li>
              <li><Check size={15} /> Fonctionne hors ligne pour vos équipements locaux</li>
            </ul>
            <div className="about-meta">
              <span>Plateforme</span>
              <strong>{appInfo ? (appInfo.platform === 'win32' ? 'Windows' : appInfo.platform === 'darwin' ? 'macOS' : 'Linux') : '—'}{appInfo?.platform === 'win32' ? ' · x64' : ''}</strong>
            </div>
            <div className="about-meta">
              <span>Stockage</span>
              <strong>100 % local</strong>
            </div>
            <div className="about-meta">
              <span>Copyright</span>
              <strong>© 2026 Dev by Nexou</strong>
            </div>
          </section>

          <section className="card tip-card">
            <h3>Bon à savoir</h3>
            <p>
              Une intégration en erreur reste visible dans le tableau de bord avec la cause exacte du problème. Corrigez ses paramètres via
              l’icône crayon, puis relancez un test de connexion.
            </p>
            <p>
              Les actions sensibles (arrêt, redémarrage, suppression) demandent toujours une confirmation avant d’être envoyées au service.
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}
