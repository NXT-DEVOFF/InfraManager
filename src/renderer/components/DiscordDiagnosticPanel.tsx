import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Folder,
  Hash,
  Info,
  KeyRound,
  Lock,
  Radio,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Users,
  Volume2,
  X,
  XCircle,
} from 'lucide-react';
import type { DiscordDiagnostic, DiscordDiagnosticCheck } from '../../shared/types';
import { botAction, channelTypeLabel, discordError } from '../lib/discord';
import { formatDateTime, pluralize, type Tone } from '../lib/format';
import { Badge, InlineNotice, Spinner } from './ui';

interface DiscordDiagnosticPanelProps {
  integrationId: string;
  guildId: string;
  guildName: string;
}

function channelIcon(type: number) {
  if (type === 4) return <Folder size={14} />;
  if (type === 2) return <Volume2 size={14} />;
  if (type === 13) return <Radio size={14} />;
  return <Hash size={14} />;
}

function CheckCard({ check }: { check: DiscordDiagnosticCheck }) {
  const state = check.granted ? 'is-ok' : check.required ? 'is-missing' : 'is-off';
  return (
    <div className={`diag-check ${state}`}>
      <span className="diag-check-icon">{check.granted ? <Check size={13} /> : <X size={13} />}</span>
      <div className="diag-check-text">
        <strong>
          {check.label}
          {check.required ? <em className="diag-req">Requis</em> : null}
        </strong>
        {check.usage ? <span>{check.usage}</span> : null}
      </div>
    </div>
  );
}

export function DiscordDiagnosticPanel({ integrationId, guildId, guildName }: DiscordDiagnosticPanelProps) {
  const [data, setData] = useState<DiscordDiagnostic | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [problemsOnly, setProblemsOnly] = useState(false);
  const [query, setQuery] = useState('');
  const loadSeq = useRef(0);

  const load = useCallback(
    async (quiet = false) => {
      const seq = loadSeq.current + 1;
      loadSeq.current = seq;
      if (quiet) setRefreshing(true);
      else setLoading(true);
      setError('');
      try {
        const response = await botAction<DiscordDiagnostic>(integrationId, 'bot.guild.diagnose', { guildId });
        if (seq !== loadSeq.current) return;
        if (!response.data) throw new Error('Réponse inattendue de Discord.');
        setData(response.data);
      } catch (caught) {
        if (seq !== loadSeq.current) return;
        setError(discordError(caught, 'Impossible de lancer le diagnostic.'));
      } finally {
        if (seq === loadSeq.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [integrationId, guildId],
  );

  useEffect(() => {
    void load();
    return () => {
      loadSeq.current += 1;
    };
  }, [load]);

  const channels = data?.channels ?? [];
  const filteredChannels = useMemo(() => {
    const clean = query.trim().toLowerCase();
    return channels.filter((channel) => {
      if (problemsOnly && channel.status === 'ok') return false;
      if (!clean) return true;
      return `${channel.name} ${channelTypeLabel(channel.type)} ${channel.missingRequired.join(' ')}`.toLowerCase().includes(clean);
    });
  }, [channels, problemsOnly, query]);

  if (loading && !data) {
    return (
      <div className="dg-loading">
        <Spinner size={18} />
        <span>Vérification du jeton, des autorisations et des salons…</span>
      </div>
    );
  }
  if (error && !data) {
    return (
      <InlineNotice
        tone="danger"
        title="Diagnostic impossible"
        action={<button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>Réessayer</button>}
      >
        {error}
      </InlineNotice>
    );
  }
  if (!data) return null;

  const token = data.token;
  const auth = data.authorization;
  const hierarchy = data.hierarchy;
  const isAdmin = auth?.administrator === true;
  const tokenTone = !token.ok ? 'is-error' : token.botAccount === false ? 'is-warning' : 'is-ok';
  const realChannels = channels.filter((channel) => channel.type !== 4);
  const errorCount = realChannels.filter((channel) => channel.status === 'error').length;
  const warnCount = realChannels.filter((channel) => channel.status === 'warning').length;
  const requiredChecks = auth ? auth.checks.filter((check) => check.required) : [];
  const optionalChecks = auth ? auth.checks.filter((check) => !check.required) : [];
  const hierarchyBlocked = hierarchy ? hierarchy.blockedRoles.length + hierarchy.blockedMemberCount : 0;
  const canManageRoles = auth ? auth.checks.find((check) => check.key === 'manageRoles')?.granted === true : false;

  return (
    <div className="diag">
      <div className="diag-head">
        <div>
          <div className="diag-title">Diagnostic des permissions</div>
          <div className="diag-sub">Vérifié le {formatDateTime(data.checkedAt)} · serveur {guildName}</div>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load(true)} disabled={loading || refreshing}>
          <RefreshCw size={14} className={refreshing ? 'spin' : ''} /> Actualiser
        </button>
      </div>

      {error ? (
        <InlineNotice
          tone="warning"
          title="Actualisation incomplète"
          action={<button type="button" className="btn btn-secondary btn-sm" onClick={() => void load(true)}>Réessayer</button>}
        >
          {error}
        </InlineNotice>
      ) : null}

      {data.warnings.length > 0 ? (
        <InlineNotice tone="warning" title="Points à vérifier">
          <ul className="diag-notice-list">
            {data.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </InlineNotice>
      ) : null}

      <div className="diag-summary">
        <div className={`diag-stat ${tokenTone}`}>
          <span>Jeton</span>
          <strong>{token.ok ? `${token.latencyMs} ms` : 'Refusé'}</strong>
          <small>{token.ok ? (token.botAccount === false ? 'Compte utilisateur' : token.verified ? 'Bot vérifié' : 'Bot valide') : 'Jeton invalide'}</small>
        </div>
        <div className={`diag-stat ${!auth ? '' : auth.missingRequired.length > 0 ? 'is-warning' : 'is-ok'}`}>
          <span>Autorisations</span>
          <strong>{!auth ? '—' : auth.missingRequired.length === 0 ? 'Complètes' : `${auth.missingRequired.length} manquante${auth.missingRequired.length > 1 ? 's' : ''}`}</strong>
          <small>{!auth ? 'Serveur illisible' : auth.owner ? 'Propriétaire du serveur' : isAdmin ? 'Administrateur' : `Rôle le plus haut : ${auth.highestRoleName}`}</small>
        </div>
        <div className={`diag-stat ${!hierarchy ? '' : hierarchy.membersUnavailable || hierarchyBlocked > 0 ? 'is-warning' : 'is-ok'}`}>
          <span>Hiérarchie</span>
          <strong>
            {!hierarchy
              ? '—'
              : hierarchy.membersUnavailable
                ? 'Membres non vérifiés'
                : hierarchyBlocked === 0
                  ? 'Aucun blocage'
                  : `${hierarchyBlocked} blocage${hierarchyBlocked > 1 ? 's' : ''}`}
          </strong>
          <small>
            {!hierarchy
              ? 'Serveur illisible'
              : `${hierarchy.blockedRoles.length} rôle${hierarchy.blockedRoles.length > 1 ? 's' : ''}${hierarchy.membersUnavailable ? ' · membres non vérifiés' : ` · ${hierarchy.blockedMemberCount} membre${hierarchy.blockedMemberCount > 1 ? 's' : ''}`}`}
          </small>
        </div>
        <div className={`diag-stat ${!data.channels ? '' : errorCount > 0 ? 'is-error' : warnCount > 0 ? 'is-warning' : 'is-ok'}`}>
          <span>Salons</span>
          <strong>
            {!data.channels
              ? '—'
              : errorCount > 0
                ? `${errorCount} inaccessible${errorCount > 1 ? 's' : ''}`
                : warnCount > 0
                  ? `${warnCount} à vérifier`
                  : 'Tous accessibles'}
          </strong>
          <small>{!data.channels ? 'Serveur illisible' : `${realChannels.length} salon${realChannels.length > 1 ? 's' : ''} analysé${realChannels.length > 1 ? 's' : ''}`}</small>
        </div>
      </div>

      <section className="diag-section">
        <div className="diag-section-head">
          <h3><KeyRound size={15} /> Jeton du bot</h3>
          <Badge
            tone={!token.ok ? 'danger' : token.botAccount === false ? 'warning' : 'success'}
            icon={token.ok ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
          >
            {!token.ok ? 'Jeton refusé' : token.botAccount === false ? 'Compte utilisateur' : 'Jeton valide'}
          </Badge>
        </div>
        <p className="diag-section-sub">{token.message}</p>
        <div className="diag-kv-grid">
          <div><span>Compte</span><strong>{token.username ? `@${token.username}` : '—'}</strong></div>
          <div><span>Type de compte</span><strong>{token.ok ? (token.botAccount ? 'Bot Discord' : 'Utilisateur') : '—'}</strong></div>
          <div><span>Vérifié par Discord</span><strong>{token.ok ? (token.verified ? 'Oui' : 'Non') : '—'}</strong></div>
          <div><span>Latence API</span><strong>{token.latencyMs} ms</strong></div>
          <div><span>Format du jeton</span><strong>{token.formatLooksValid ? 'Habituel (3 segments)' : 'Inhabituel'}</strong></div>
        </div>
        <p className="dg-footnote">Le jeton n’est jamais affiché ni renvoyé par le diagnostic. Seul son état auprès de l’API Discord est vérifié.</p>
      </section>

      {!auth || !hierarchy || !data.channels ? (
        <InlineNotice tone="danger" title="Analyse du serveur impossible">
          {data.error ?? 'Discord n’a pas renvoyé les informations du serveur.'}
        </InlineNotice>
      ) : (
        <>
          <section className="diag-section">
            <div className="diag-section-head">
              <h3><ShieldCheck size={15} /> Autorisations du serveur</h3>
              <div className="diag-badges">
                {auth.owner ? <Badge tone="info">Propriétaire du serveur</Badge> : null}
                {isAdmin ? <Badge tone="accent">Administrateur</Badge> : null}
                <Badge tone="neutral">Rôle le plus haut : {auth.highestRoleName}</Badge>
              </div>
            </div>
            {isAdmin ? (
              <p className="diag-note"><Info size={13} /> Le bot a tous les droits sur ce serveur, sans tenir compte des règles spéciales des salons.</p>
            ) : null}
            {auth.missingRequired.length > 0 ? (
              <InlineNotice tone="warning" title="Droits manquants">
                {auth.missingRequired.join(', ')}. Certaines actions seront refusées par Discord.
              </InlineNotice>
            ) : (
              <p className="diag-ok-line"><CheckCircle2 size={14} /> Tous les droits requis pour les actions d’InfraManager sont accordés.</p>
            )}
            <div className="diag-check-grid">
              {requiredChecks.map((check) => <CheckCard key={check.key} check={check} />)}
            </div>
            {optionalChecks.length > 0 ? (
              <details className="diag-details">
                <summary>Autres permissions du serveur ({optionalChecks.length})</summary>
                <div className="diag-check-grid">
                  {optionalChecks.map((check) => <CheckCard key={check.key} check={check} />)}
                </div>
              </details>
            ) : null}
            <p className="dg-footnote">
              Ces droits sont calculés à partir des rôles du bot sur le serveur. Les règles spéciales d’un salon peuvent accorder ou retirer certains droits dans ce salon.
            </p>
          </section>

          <section className="diag-section">
            <div className="diag-section-head">
              <h3><Users size={15} /> Hiérarchie des rôles</h3>
              <Badge tone="neutral">Rôle du bot : {hierarchy.botHighestRoleName} (position {hierarchy.botHighestRolePosition})</Badge>
            </div>
            {hierarchy.warnings.length > 0 ? (
              <ul className="diag-warning-list">
                {hierarchy.warnings.map((warning) => (
                  <li key={warning}><AlertTriangle size={13} /><span>{warning}</span></li>
                ))}
              </ul>
            ) : (
              <p className="diag-ok-line"><CheckCircle2 size={14} /> Le bot est assez haut dans la hiérarchie pour gérer les rôles et modérer les membres.</p>
            )}
            <div className="diag-hierarchy-grid">
              <div className="diag-subcard">
                <div className="diag-subcard-head">
                  <strong><ShieldAlert size={14} /> Rôles non modifiables</strong>
                  <Badge tone={hierarchy.blockedRoles.length > 0 ? 'warning' : 'success'}>{hierarchy.blockedRoles.length}</Badge>
                </div>
                {hierarchy.blockedRoles.length === 0 ? (
                  <p className="diag-muted">
                    Aucun rôle bloqué par la hiérarchie. Rôles gérables selon la hiérarchie : {hierarchy.manageableRoleCount}.
                  </p>
                ) : (
                  <>
                    <p className="diag-muted">
                      Rôles gérables selon la hiérarchie : {hierarchy.manageableRoleCount} (hors rôles gérés par une intégration).
                    </p>
                    <ul className="diag-mini-list">
                      {hierarchy.blockedRoles.map((role) => (
                        <li key={role.id}>
                          <Lock size={12} className="diag-mini-icon" />
                          <div>
                            <strong>{role.name}</strong>
                            <span>Position {role.position} · {role.reason}</span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {!canManageRoles ? (
                  <p className="diag-inline-warn"><AlertTriangle size={12} /> La permission « Gérer les rôles » manque : toute modification de rôle sera refusée par Discord.</p>
                ) : null}
              </div>
              <div className="diag-subcard">
                <div className="diag-subcard-head">
                  <strong><Users size={14} /> Membres hors de portée</strong>
                  <Badge tone={hierarchy.blockedMemberCount > 0 ? 'warning' : 'success'}>{hierarchy.blockedMemberCount}</Badge>
                </div>
                {hierarchy.membersUnavailable ? (
                  <p className="diag-muted">La liste des membres n’a pas pu être lue : la hiérarchie des membres n’a pas été vérifiée.</p>
                ) : hierarchy.blockedMemberCount === 0 ? (
                  <p className="diag-muted">Aucun membre bloqué par la hiérarchie.</p>
                ) : (
                  <>
                    <p className="diag-muted">Ces membres ont un rôle au même niveau ou au-dessus du rôle le plus haut du bot, ou sont propriétaires du serveur.</p>
                    <ul className="diag-mini-list">
                      {hierarchy.blockedMembers.map((member) => (
                        <li key={member.id}>
                          <div>
                            <strong>{member.displayName} <span className="diag-handle">@{member.username}</span></strong>
                            <span>{member.topRoleName} (position {member.topRolePosition}) · {member.reason}</span>
                          </div>
                        </li>
                      ))}
                      {hierarchy.blockedMemberCount > hierarchy.blockedMembers.length ? (
                        <li className="diag-muted">
                          Et {hierarchy.blockedMemberCount - hierarchy.blockedMembers.length} autre{hierarchy.blockedMemberCount - hierarchy.blockedMembers.length > 1 ? 's' : ''} membre{hierarchy.blockedMemberCount - hierarchy.blockedMembers.length > 1 ? 's' : ''}.
                        </li>
                      ) : null}
                    </ul>
                  </>
                )}
              </div>
            </div>
            <p className="dg-footnote">
              Un bot ne peut modifier ou attribuer qu’un rôle placé strictement en dessous de son rôle le plus haut. Il ne peut pas non plus agir sur le propriétaire du
              serveur. La liste des membres est limitée aux 500 premiers membres renvoyés par Discord.
            </p>
          </section>

          <section className="diag-section">
            <div className="diag-section-head">
              <h3><Hash size={15} /> Permissions par salon</h3>
              <div className="diag-badges">
                {errorCount > 0 ? <Badge tone="danger">{pluralize(errorCount, 'salon')} inaccessible{errorCount > 1 ? 's' : ''}</Badge> : null}
                {warnCount > 0 ? <Badge tone="warning">{pluralize(warnCount, 'salon')} à vérifier</Badge> : null}
                {errorCount === 0 && warnCount === 0 ? <Badge tone="success">Tous les salons sont accessibles</Badge> : null}
              </div>
            </div>
            {isAdmin ? <p className="diag-note"><Info size={13} /> Administrateur : les règles spéciales des salons sont ignorées pour le bot.</p> : null}
            <div className="dg-toolbar">
              <input
                className="input"
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Rechercher un salon"
                aria-label="Rechercher un salon"
              />
              <label className="dg-check">
                <input type="checkbox" checked={problemsOnly} onChange={(event) => setProblemsOnly(event.target.checked)} />
                Afficher uniquement les salons avec un problème
              </label>
              <span className="dg-toolbar-info">Éléments affichés : {filteredChannels.length} sur {channels.length}</span>
            </div>
            {channels.length === 0 ? (
              <div className="dg-empty">Aucun salon dans ce serveur.</div>
            ) : filteredChannels.length === 0 ? (
              <div className="dg-empty">Aucun salon ne correspond au filtre.</div>
            ) : (
              <div className="diag-channel-list">
                {filteredChannels.map((channel) => {
                  const tone: Tone = channel.status === 'ok' ? 'success' : channel.status === 'warning' ? 'warning' : 'danger';
                  const statusLabel = channel.status === 'ok' ? 'OK' : channel.status === 'warning' ? 'À vérifier' : 'Inaccessible';
                  return (
                    <details key={channel.id} className={`diag-channel is-${channel.status}`}>
                      <summary>
                        <span className="dg-row-icon">{channelIcon(channel.type)}</span>
                        <span className="diag-channel-name">
                          {channel.type === 4 || channel.type === 2 || channel.type === 13 ? channel.name : `#${channel.name}`}
                        </span>
                        <span className="diag-channel-type">{channelTypeLabel(channel.type)}</span>
                        {channel.missingRequired.length > 0 ? (
                          <span className="diag-channel-missing">Manque : {channel.missingRequired.join(', ')}</span>
                        ) : null}
                        <Badge tone={tone}>{statusLabel}</Badge>
                      </summary>
                      <div className="diag-channel-body">
                        {channel.warning ? <p className="diag-channel-warning"><AlertTriangle size={13} /> {channel.warning}</p> : null}
                        <div className="diag-check-grid">
                          {channel.checks.map((check) => <CheckCard key={check.key} check={check} />)}
                        </div>
                        <div className="diag-overwrites">
                          <strong className="diag-overwrites-title">Règles spéciales qui visent le bot</strong>
                          {channel.overwrites.length === 0 ? (
                            <p className="diag-muted">Aucune règle spéciale ne vise le bot dans ce salon : il suit les permissions du serveur.</p>
                          ) : (
                            <ul className="diag-overwrite-list">
                              {channel.overwrites.map((overwrite) => (
                                <li key={`${overwrite.targetType}:${overwrite.targetId}`}>
                                  <div className="diag-overwrite-head">
                                    <Badge tone={overwrite.targetType === 0 ? 'info' : 'neutral'}>{overwrite.targetType === 0 ? 'Rôle' : 'Membre'}</Badge>
                                    <strong>{overwrite.targetName}</strong>
                                  </div>
                                  <div className="diag-overwrite-labels">
                                    {overwrite.allowLabels.map((label) => (
                                      <span key={`allow:${label}`} className="diag-ow-pill is-allow"><Check size={11} /> {label}</span>
                                    ))}
                                    {overwrite.denyLabels.map((label) => (
                                      <span key={`deny:${label}`} className="diag-ow-pill is-deny"><X size={11} /> {label}</span>
                                    ))}
                                    {overwrite.allowLabels.length === 0 && overwrite.denyLabels.length === 0 ? (
                                      <span className="diag-muted">Aucune permission nommée.</span>
                                    ) : null}
                                  </div>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </div>
                    </details>
                  );
                })}
              </div>
            )}
            <p className="dg-footnote">
              Les permissions effectives combinent les droits du serveur, les règles « @everyone », celles des rôles du bot et sa règle personnelle. Les catégories sont
              incluses dans la liste.
            </p>
          </section>
        </>
      )}
    </div>
  );
}
