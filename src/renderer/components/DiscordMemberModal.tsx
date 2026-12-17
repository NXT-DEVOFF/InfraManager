import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ban, Clock, MoveRight, Save, ShieldCheck, UserMinus } from 'lucide-react';
import type { DiscordChannel, DiscordMember, DiscordRole, DiscordVoiceState } from '../../shared/types';
import { botAction, discordError, roleColorHex } from '../lib/discord';
import { formatDateTime } from '../lib/format';
import { useConfirm } from './Confirm';
import { DiscordAvatar } from './DiscordAvatar';
import { Modal, ModalCloseButton } from './Modal';
import { useToast } from './Toast';
import { Badge, InlineNotice, Spinner } from './ui';

interface DiscordMemberModalProps {
  integrationId: string;
  guildId: string;
  guildName: string;
  roles: DiscordRole[];
  channels: DiscordChannel[];
  member: DiscordMember;
  isSelf: boolean;
  onClose: () => void;
  onChanged: () => void;
}

export function DiscordMemberModal({
  integrationId,
  guildId,
  guildName,
  roles,
  channels,
  member,
  isSelf,
  onClose,
  onChanged,
}: DiscordMemberModalProps) {
  const confirm = useConfirm();
  const pushToast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [nick, setNick] = useState(member.nickname ?? '');
  const [minutes, setMinutes] = useState('');
  const [reason, setReason] = useState('');
  const [banDelete, setBanDelete] = useState('0');
  const [voiceState, setVoiceState] = useState<DiscordVoiceState | null>(null);
  const [voiceLoaded, setVoiceLoaded] = useState(false);
  const [voiceError, setVoiceError] = useState('');
  const [voiceTarget, setVoiceTarget] = useState('');
  const [voiceBusy, setVoiceBusy] = useState(false);

  const voiceChannels = useMemo(
    () =>
      channels
        .filter((channel) => channel.type === 2 || channel.type === 13)
        .sort((a, b) => a.position - b.position || a.name.localeCompare(b.name, 'fr')),
    [channels],
  );

  const voiceChannelsRef = useRef(voiceChannels);
  voiceChannelsRef.current = voiceChannels;
  const voiceRequestRef = useRef(0);

  const loadVoice = useCallback(async () => {
    const requestId = voiceRequestRef.current + 1;
    voiceRequestRef.current = requestId;
    setVoiceError('');
    try {
      const response = await botAction<DiscordVoiceState>(integrationId, 'bot.member.voiceState', { guildId, userId: member.id });
      if (voiceRequestRef.current !== requestId) return;
      const state = response.data ?? { connected: false };
      setVoiceState(state);
      setVoiceTarget((previous) => {
        const options = voiceChannelsRef.current.filter((channel) => channel.id !== state.channelId);
        if (previous && options.some((channel) => channel.id === previous)) return previous;
        return options[0]?.id ?? '';
      });
    } catch (error) {
      if (voiceRequestRef.current !== requestId) return;
      setVoiceState(null);
      setVoiceError(discordError(error, 'Discord n’a pas renvoyé l’état vocal du membre.'));
    } finally {
      if (voiceRequestRef.current === requestId) setVoiceLoaded(true);
    }
  }, [integrationId, guildId, member.id]);

  useEffect(() => {
    if (isSelf || voiceChannels.length === 0) return;
    setVoiceLoaded(false);
    void loadVoice();
  }, [isSelf, loadVoice, voiceChannels.length]);

  const moveMember = async () => {
    if (voiceBusy) return;
    const target = voiceChannels.find((channel) => channel.id === voiceTarget);
    if (!target) {
      pushToast('error', 'Salon manquant', 'Choisissez un salon vocal de destination.');
      return;
    }
    setVoiceBusy(true);
    try {
      const response = await botAction(integrationId, 'bot.member.move', { guildId, userId: member.id, channelId: target.id });
      pushToast('success', 'Membre déplacé', response.message);
      await loadVoice();
    } catch (error) {
      pushToast('error', 'Déplacement impossible', discordError(error, 'Discord a refusé le déplacement.'));
    } finally {
      setVoiceBusy(false);
    }
  };

  const assignableRoles = roles.filter((role) => !role.locked);
  const memberRoles = new Set(member.roleIds);
  const activeTimeout = member.timeoutUntil && new Date(member.timeoutUntil).getTime() > Date.now() ? member.timeoutUntil : null;

  const run = async (key: string, action: string, params: Record<string, unknown>, title: string): Promise<boolean> => {
    if (busy) return false;
    setBusy(key);
    try {
      const response = await botAction(integrationId, action, params);
      pushToast('success', title, response.message);
      return true;
    } catch (error) {
      pushToast('error', 'Action impossible', discordError(error, 'Discord a refusé l’action.'));
      return false;
    } finally {
      setBusy(null);
    }
  };

  const toggleRole = async (role: DiscordRole) => {
    const adding = !memberRoles.has(role.id);
    const ok = await run(
      `role:${role.id}`,
      'bot.member.role',
      { guildId, userId: member.id, roleId: role.id, mode: adding ? 'add' : 'remove' },
      adding ? 'Rôle ajouté' : 'Rôle retiré',
    );
    if (ok) onChanged();
  };

  const saveNick = async () => {
    const value = nick.trim();
    if (value.length > 32) {
      pushToast('error', 'Pseudo trop long', 'Le pseudo ne doit pas dépasser 32 caractères.');
      return;
    }
    const ok = await run('nick', 'bot.member.nick', { guildId, userId: member.id, nick: value }, 'Pseudo enregistré');
    if (ok) onChanged();
  };

  const resetNick = async () => {
    const ok = await run('nick', 'bot.member.nick', { guildId, userId: member.id, nick: '' }, 'Pseudo réinitialisé');
    if (ok) {
      setNick('');
      onChanged();
    }
  };

  const applyTimeout = async () => {
    const value = minutes.trim() === '' ? 0 : Number(minutes);
    if (!Number.isInteger(value) || value < 0 || value > 40320) {
      pushToast('error', 'Durée invalide', 'Indiquez un nombre de minutes entre 0 et 40320 (28 jours).');
      return;
    }
    const ok = await run(
      'timeout',
      'bot.member.timeout',
      { guildId, userId: member.id, minutes: value, reason: reason.trim() || undefined },
      value > 0 ? 'Exclusion temporaire appliquée' : 'Exclusion temporaire retirée',
    );
    if (ok) {
      setMinutes('');
      onChanged();
    }
  };

  const clearTimeout = async () => {
    const ok = await run(
      'timeout',
      'bot.member.timeout',
      { guildId, userId: member.id, minutes: 0, reason: reason.trim() || undefined },
      'Exclusion temporaire retirée',
    );
    if (ok) onChanged();
  };

  const kick = async () => {
    const accepted = await confirm({
      title: `Expulser ${member.displayName} ?`,
      message: 'Le membre sera retiré du serveur. Il pourra revenir avec une nouvelle invitation. Son compte Discord n’est pas supprimé.',
      confirmLabel: 'Expulser le membre',
      tone: 'danger',
    });
    if (!accepted) return;
    const ok = await run('kick', 'bot.member.kick', { guildId, userId: member.id, reason: reason.trim() || undefined }, 'Membre expulsé');
    if (ok) {
      onChanged();
      onClose();
    }
  };

  const ban = async () => {
    const accepted = await confirm({
      title: `Bannir ${member.displayName} ?`,
      message: `Le membre sera banni de « ${guildName} ». Il ne pourra plus revenir tant que le bannissement n’est pas levé depuis l’onglet Bannissements.`,
      confirmLabel: 'Bannir le membre',
      tone: 'danger',
    });
    if (!accepted) return;
    const ok = await run(
      'ban',
      'bot.member.ban',
      { guildId, userId: member.id, reason: reason.trim() || undefined, deleteMessageSeconds: Number(banDelete) },
      'Membre banni',
    );
    if (ok) {
      onChanged();
      onClose();
    }
  };

  return (
    <Modal onClose={onClose} size="md" labelledBy="dm-title" dismissible={!busy}>
      <div className="modal-header dm-header">
        <DiscordAvatar url={member.avatarUrl} name={member.displayName} size={44} />
        <div className="grow">
          <div className="modal-eyebrow">Membre · {guildName}</div>
          <h2 id="dm-title" className="modal-title">{member.displayName}</h2>
          <div className="dm-subtitle">@{member.username} · ID {member.id}</div>
        </div>
        <ModalCloseButton onClose={onClose} />
      </div>

      <div className="modal-scroll">
        {isSelf ? (
          <InlineNotice tone="info" title="Compte du bot">
            C’est le compte de ce bot. Les actions de modération sont masquées pour lui-même.
          </InlineNotice>
        ) : null}

        <section className="dm-section">
          <h3>Rôles</h3>
          <p className="dm-help">Cliquez sur un rôle pour l’ajouter ou le retirer. Les rôles gérés par une intégration ou le rôle @everyone ne sont pas modifiables ici.</p>
          {assignableRoles.length === 0 ? (
            <div className="dg-empty">Aucun rôle attribuable. Créez un rôle dans l’onglet Rôles du serveur.</div>
          ) : (
            <div className="dm-role-grid">
              {assignableRoles.map((role) => {
                const active = memberRoles.has(role.id);
                const rowBusy = busy === `role:${role.id}`;
                return (
                  <button
                    key={role.id}
                    type="button"
                    className={`dm-role-toggle ${active ? 'is-on' : ''}`.trim()}
                    disabled={Boolean(busy)}
                    aria-pressed={active}
                    aria-label={`${active ? 'Retirer' : 'Ajouter'} le rôle ${role.name}`}
                    onClick={() => void toggleRole(role)}
                  >
                    {rowBusy ? <Spinner size={12} /> : <span className="dg-role-dot" style={{ background: roleColorHex(role.color) }} />}
                    {role.name}
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <section className="dm-section">
          <h3>Pseudo sur le serveur</h3>
          <p className="dm-help">32 caractères maximum. Cliquez sur « Réinitialiser » pour retirer le pseudo et revenir au nom Discord.</p>
          <div className="dm-inline">
            <div className="form-field">
              <input
                className="input"
                type="text"
                maxLength={32}
                value={nick}
                placeholder={member.username}
                onChange={(event) => setNick(event.target.value)}
                aria-label="Pseudo sur le serveur"
                autoComplete="off"
              />
            </div>
            <button type="button" className="btn btn-primary btn-sm dm-btn" disabled={Boolean(busy)} onClick={() => void saveNick()}>
              {busy === 'nick' ? <Spinner size={14} /> : <Save size={14} />} Enregistrer
            </button>
            <button type="button" className="btn btn-secondary btn-sm dm-btn" disabled={Boolean(busy) || !member.nickname} onClick={() => void resetNick()}>
              Réinitialiser
            </button>
          </div>
        </section>

        {isSelf ? null : (
          <>
            {voiceChannels.length > 0 ? (
              <section className="dm-section">
                <h3>Salon vocal</h3>
                <p className="dm-help">
                  {voiceError
                    ? `L’état vocal n’a pas pu être lu : ${voiceError}`
                    : !voiceLoaded
                      ? 'Lecture de l’état vocal…'
                      : voiceState?.channelId
                        ? `Connecté au salon vocal « ${voiceChannels.find((channel) => channel.id === voiceState.channelId)?.name ?? 'inconnu'} ». Choisissez un autre salon vocal puis cliquez sur « Déplacer ».`
                        : 'Ce membre n’est pas connecté à un salon vocal. Il doit d’abord rejoindre un salon vocal pour pouvoir être déplacé.'}
                </p>
                {voiceState?.channelId &&
                (voiceState.mute || voiceState.selfMute || voiceState.deaf || voiceState.selfDeaf || voiceState.selfStream || voiceState.selfVideo || voiceState.suppress) ? (
                  <div className="dm-voice-flags">
                    {voiceState.mute ? (
                      <Badge tone="warning">Micro coupé par le serveur</Badge>
                    ) : voiceState.selfMute ? (
                      <Badge tone="neutral">Micro coupé</Badge>
                    ) : null}
                    {voiceState.deaf ? (
                      <Badge tone="warning">Son coupé par le serveur</Badge>
                    ) : voiceState.selfDeaf ? (
                      <Badge tone="neutral">Casque coupé</Badge>
                    ) : null}
                    {voiceState.selfStream ? <Badge tone="info">Partage d’écran</Badge> : null}
                    {voiceState.selfVideo ? <Badge tone="info">Caméra activée</Badge> : null}
                    {voiceState.suppress ? <Badge tone="muted">Sans droit de parler</Badge> : null}
                  </div>
                ) : null}
                {voiceChannels.length < 2 ? (
                  <div className="dg-empty">Aucun autre salon vocal n’est disponible sur ce serveur. Créez un autre salon vocal dans l’onglet Salons.</div>
                ) : (
                  <div className="dm-inline">
                    <div className="form-field">
                      <div className="field-label">Salon vocal de destination</div>
                      <select
                        className="input select"
                        value={voiceTarget}
                        onChange={(event) => setVoiceTarget(event.target.value)}
                        aria-label="Salon vocal de destination"
                        disabled={voiceBusy}
                      >
                        {voiceChannels.map((channel) => (
                          <option key={channel.id} value={channel.id} disabled={channel.id === voiceState?.channelId}>
                            {channel.name}
                            {channel.userLimit > 0 ? ` (max ${channel.userLimit})` : ''}
                            {channel.id === voiceState?.channelId ? ' — salon actuel' : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm dm-btn"
                      disabled={voiceBusy || !voiceTarget || voiceTarget === voiceState?.channelId || (voiceLoaded && !voiceError && !voiceState?.channelId)}
                      onClick={() => void moveMember()}
                    >
                      {voiceBusy ? <Spinner size={14} /> : <MoveRight size={14} />} Déplacer
                    </button>
                  </div>
                )}
                <p className="dg-footnote">
                  Le bot doit avoir les permissions « Déplacer les membres » et « Se connecter » sur le salon de destination. Le déplacement est inscrit dans le journal d’audit Discord.
                </p>
              </section>
            ) : null}

            <section className="dm-section">
              <h3>Exclusion temporaire</h3>
              <p className="dm-help">
                {activeTimeout ? `Exclu jusqu’au ${formatDateTime(activeTimeout)}.` : 'Le membre peut écrire et parler normalement.'} Indiquez une durée en minutes
                (0 pour retirer, 40320 maximum, soit 28 jours).
              </p>
              <div className="dm-inline">
                <div className="form-field dm-field-narrow">
                  <div className="field-label">Durée (minutes)</div>
                  <input
                    className="input"
                    type="number"
                    min={0}
                    max={40320}
                    value={minutes}
                    placeholder="0"
                    onChange={(event) => setMinutes(event.target.value)}
                    aria-label="Durée de l’exclusion en minutes"
                  />
                </div>
                <div className="form-field">
                  <div className="field-label">Raison (optionnelle)</div>
                  <input
                    className="input"
                    type="text"
                    maxLength={400}
                    value={reason}
                    placeholder="Visible dans le journal d’audit Discord"
                    onChange={(event) => setReason(event.target.value)}
                    aria-label="Raison de l’action"
                    autoComplete="off"
                  />
                </div>
              </div>
              <div className="dm-actions">
                <button type="button" className="btn btn-warning btn-sm" disabled={Boolean(busy)} onClick={() => void applyTimeout()}>
                  {busy === 'timeout' ? <Spinner size={14} /> : <Clock size={14} />} Appliquer
                </button>
                {activeTimeout ? (
                  <button type="button" className="btn btn-secondary btn-sm" disabled={Boolean(busy)} onClick={() => void clearTimeout()}>
                    Retirer l’exclusion
                  </button>
                ) : null}
              </div>
            </section>

            <section className="dm-section">
              <h3>Modération</h3>
              <p className="dm-help">Ces actions sont immédiates et inscrites dans le journal d’audit Discord avec la raison indiquée ci-dessus.</p>
              <div className="form-field dm-field-ban">
                <div className="field-label">Messages à supprimer en cas de bannissement</div>
                <select className="input select" value={banDelete} onChange={(event) => setBanDelete(event.target.value)} aria-label="Messages à supprimer">
                  <option value="0">Aucun</option>
                  <option value="3600">Dernière heure</option>
                  <option value="21600">6 dernières heures</option>
                  <option value="86400">Dernières 24 heures</option>
                  <option value="604800">7 derniers jours</option>
                </select>
              </div>
              <div className="dm-actions">
                <button type="button" className="btn btn-secondary btn-sm dm-danger" disabled={Boolean(busy)} onClick={() => void kick()}>
                  {busy === 'kick' ? <Spinner size={14} /> : <UserMinus size={14} />} Expulser
                </button>
                <button type="button" className="btn btn-danger btn-sm" disabled={Boolean(busy)} onClick={() => void ban()}>
                  {busy === 'ban' ? <Spinner size={14} /> : <Ban size={14} />} Bannir
                </button>
              </div>
            </section>
          </>
        )}
      </div>

      <div className="modal-footer">
        <span className="footer-note">
          <ShieldCheck size={14} /> {member.bot ? 'Compte bot' : 'Compte membre'}
          {member.joinedAt ? ` · Arrivé le ${formatDateTime(member.joinedAt)}` : ''}
        </span>
        <button type="button" className="btn btn-secondary" onClick={onClose}>Fermer</button>
      </div>
    </Modal>
  );
}
