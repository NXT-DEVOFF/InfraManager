import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Copy,
  Hash,
  Layers,
  Link2,
  MessageSquare,
  Paperclip,
  Pencil,
  Pin,
  Plus,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  Ticket,
  Trash2,
  Volume2,
} from 'lucide-react';
import type {
  DiscordChannel,
  DiscordInvite,
  DiscordMember,
  DiscordMessage,
  DiscordPermissionOverwrite,
  DiscordRole,
} from '../../shared/types';
import { channelPermissionDefs } from '../../shared/discordPermissions';
import { botAction, discordError, isTextChannel, roleColorHex, supportsInvites } from '../lib/discord';
import { kindStyle } from '../catalog';
import { formatDateTime } from '../lib/format';
import { useConfirm } from './Confirm';
import { DiscordAvatar } from './DiscordAvatar';
import { Modal, ModalCloseButton } from './Modal';
import { useToast } from './Toast';
import { Badge, EmptyBlock, InlineNotice, Spinner } from './ui';

type ChannelTab = 'messages' | 'invites' | 'settings';

interface DiscordChannelModalProps {
  integrationId: string;
  guildId: string;
  guildName: string;
  channel: DiscordChannel;
  roles: DiscordRole[];
  members: DiscordMember[];
  initialTab: ChannelTab;
  onClose: () => void;
  onChanged?: () => void;
}

export function DiscordChannelModal({ integrationId, guildId, guildName, channel, roles, members, initialTab, onClose, onChanged }: DiscordChannelModalProps) {
  const confirm = useConfirm();
  const pushToast = useToast();
  const [current, setCurrent] = useState<DiscordChannel>(channel);
  const textChannel = isTextChannel(current.type);
  const isVoice = current.type === 2 || current.type === 13;
  const canInvite = supportsInvites(current.type);
  const [tab, setTab] = useState<ChannelTab>(() => {
    if (initialTab === 'messages' && !textChannel) return canInvite ? 'invites' : 'settings';
    if (initialTab === 'invites' && !canInvite) return 'settings';
    return initialTab;
  });

  const [messages, setMessages] = useState<DiscordMessage[] | null>(null);
  const [msgLoading, setMsgLoading] = useState(false);
  const [msgError, setMsgError] = useState('');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [deletingMessage, setDeletingMessage] = useState<string | null>(null);

  const [invites, setInvites] = useState<DiscordInvite[] | null>(null);
  const [invLoading, setInvLoading] = useState(false);
  const [invError, setInvError] = useState('');
  const [inviteForm, setInviteForm] = useState({ maxAge: '86400', maxUses: '0', temporary: false });
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [createdInvite, setCreatedInvite] = useState<DiscordInvite | null>(null);
  const [deletingInvite, setDeletingInvite] = useState<string | null>(null);

  const [limitInput, setLimitInput] = useState(String(channel.userLimit ?? 0));
  const [limitBusy, setLimitBusy] = useState(false);
  const [limitError, setLimitError] = useState('');
  const [newTarget, setNewTarget] = useState('');
  const [editingPerm, setEditingPerm] = useState<{ targetId: string; targetType: 0 | 1; allow: bigint; deny: bigint } | null>(null);
  const [permBusy, setPermBusy] = useState<string | null>(null);
  const [permError, setPermError] = useState('');
  const permDefs = useMemo(() => channelPermissionDefs(current.type), [current.type]);
  const rolesById = useMemo(() => new Map(roles.map((role) => [role.id, role])), [roles]);
  const membersById = useMemo(() => new Map(members.map((member) => [member.id, member])), [members]);
  const overwrites = current.overwrites ?? [];

  useEffect(() => {
    setCurrent(channel);
    setLimitInput(String(channel.userLimit ?? 0));
  }, [channel]);

  const loadMessages = useCallback(async () => {
    setMsgLoading(true);
    setMsgError('');
    try {
      const response = await botAction<DiscordMessage[]>(integrationId, 'bot.messages.list', { channelId: channel.id });
      setMessages(Array.isArray(response.data) ? response.data : []);
    } catch (error) {
      setMsgError(discordError(error, 'Impossible de lire les messages.'));
    } finally {
      setMsgLoading(false);
    }
  }, [integrationId, channel.id]);

  const loadInvites = useCallback(async () => {
    setInvLoading(true);
    setInvError('');
    try {
      const response = await botAction<DiscordInvite[]>(integrationId, 'bot.invites.list', { channelId: channel.id });
      setInvites(Array.isArray(response.data) ? response.data : []);
    } catch (error) {
      setInvError(discordError(error, 'Impossible de lire les invitations.'));
    } finally {
      setInvLoading(false);
    }
  }, [integrationId, channel.id]);

  useEffect(() => {
    if (tab === 'messages' && messages === null && !msgError && !msgLoading) void loadMessages();
  }, [tab, messages, msgError, msgLoading, loadMessages]);

  useEffect(() => {
    if (tab === 'invites' && invites === null && !invError && !invLoading) void loadInvites();
  }, [tab, invites, invError, invLoading, loadInvites]);

  const send = async () => {
    if (sending) return;
    const content = draft.trim();
    if (!content) return;
    if (content.length > 2000) {
      pushToast('error', 'Message trop long', '2 000 caractères maximum.');
      return;
    }
    setSending(true);
    try {
      const response = await botAction(integrationId, 'bot.message.send', { channelId: channel.id, content });
      pushToast('success', 'Message envoyé', response.message);
      setDraft('');
      await loadMessages();
    } catch (error) {
      pushToast('error', 'Envoi impossible', discordError(error, 'Discord a refusé le message.'));
    } finally {
      setSending(false);
    }
  };

  const removeMessage = async (message: DiscordMessage) => {
    if (deletingMessage) return;
    const accepted = await confirm({
      title: 'Supprimer ce message ?',
      message: `Le message de ${message.authorName} sera supprimé définitivement du salon #${channel.name}.`,
      confirmLabel: 'Supprimer le message',
      tone: 'danger',
    });
    if (!accepted) return;
    setDeletingMessage(message.id);
    try {
      const response = await botAction(integrationId, 'bot.message.delete', { channelId: channel.id, messageId: message.id });
      pushToast('success', 'Message supprimé', response.message);
      await loadMessages();
    } catch (error) {
      pushToast('error', 'Suppression impossible', discordError(error, 'Discord a refusé la suppression.'));
    } finally {
      setDeletingMessage(null);
    }
  };

  const copyLink = async (url: string) => {
    try {
      await window.infra.copyText(url);
      pushToast('success', 'Lien copié', url);
    } catch (error) {
      pushToast('error', 'Copie impossible', discordError(error, 'Le presse-papiers n’a pas pu être mis à jour.'));
    }
  };

  const createInvite = async (event: FormEvent) => {
    event.preventDefault();
    if (creatingInvite) return;
    setCreatingInvite(true);
    try {
      const response = await botAction<DiscordInvite>(integrationId, 'bot.invite.create', {
        channelId: channel.id,
        maxAge: Number(inviteForm.maxAge),
        maxUses: Number(inviteForm.maxUses),
        temporary: inviteForm.temporary,
      });
      pushToast('success', 'Invitation créée', response.message);
      if (response.data?.url) setCreatedInvite(response.data);
      await loadInvites();
    } catch (error) {
      pushToast('error', 'Création impossible', discordError(error, 'Discord a refusé de créer l’invitation.'));
    } finally {
      setCreatingInvite(false);
    }
  };

  const removeInvite = async (invite: DiscordInvite) => {
    if (deletingInvite) return;
    const accepted = await confirm({
      title: `Supprimer l’invitation ${invite.code} ?`,
      message: 'Le lien ne permettra plus de rejoindre le serveur. Les membres déjà arrivés ne sont pas retirés.',
      confirmLabel: 'Supprimer l’invitation',
      tone: 'danger',
    });
    if (!accepted) return;
    setDeletingInvite(invite.code);
    try {
      const response = await botAction(integrationId, 'bot.invite.delete', { code: invite.code });
      pushToast('success', 'Invitation supprimée', response.message);
      if (createdInvite?.code === invite.code) setCreatedInvite(null);
      await loadInvites();
    } catch (error) {
      pushToast('error', 'Suppression impossible', discordError(error, 'Discord a refusé la suppression.'));
    } finally {
      setDeletingInvite(null);
    }
  };

  const parseBits = (raw: string): bigint => {
    try {
      const value = BigInt(raw || '0');
      return value > 0n ? value : 0n;
    } catch {
      return 0n;
    }
  };

  const countBits = (value: bigint): number => {
    let count = 0;
    let rest = value;
    while (rest > 0n) {
      count += Number(rest & 1n);
      rest >>= 1n;
    }
    return count;
  };

  const nameForTarget = (type: 0 | 1, id: string): string => {
    if (type === 0) return id === guildId ? '@everyone' : rolesById.get(id)?.name ?? `Rôle ${id}`;
    return membersById.get(id)?.displayName ?? `Membre ${id}`;
  };

  const describeOverwrite = (overwrite: DiscordPermissionOverwrite): string => {
    const allowCount = countBits(parseBits(overwrite.allow));
    const denyCount = countBits(parseBits(overwrite.deny));
    const parts: string[] = [];
    if (allowCount > 0) parts.push(`${allowCount} autorisée${allowCount > 1 ? 's' : ''}`);
    if (denyCount > 0) parts.push(`${denyCount} refusée${denyCount > 1 ? 's' : ''}`);
    return parts.length > 0 ? parts.join(' · ') : 'Aucune permission spéciale';
  };

  const overwriteTitle = (overwrite: DiscordPermissionOverwrite): string => {
    const allow = parseBits(overwrite.allow);
    const deny = parseBits(overwrite.deny);
    const allowLabels = permDefs.filter((def) => (allow & def.bit) === def.bit).map((def) => def.label);
    const denyLabels = permDefs.filter((def) => (deny & def.bit) === def.bit).map((def) => def.label);
    const lines: string[] = [];
    if (allowLabels.length > 0) lines.push(`Autorisé : ${allowLabels.join(', ')}`);
    if (denyLabels.length > 0) lines.push(`Refusé : ${denyLabels.join(', ')}`);
    return lines.length > 0 ? lines.join('\n') : 'Aucune permission spéciale';
  };

  const saveLimit = async () => {
    if (limitBusy) return;
    const rawValue = limitInput.trim();
    const maxLimit = current.type === 13 ? 10000 : 99;
    const value = rawValue === '' ? Number.NaN : Number(rawValue);
    if (!Number.isInteger(value) || value < 0 || value > maxLimit) {
      setLimitError(`Indiquez un nombre entier entre 0 et ${maxLimit} (0 = illimité).`);
      return;
    }
    setLimitBusy(true);
    setLimitError('');
    try {
      const response = await botAction<{ channel?: DiscordChannel }>(integrationId, 'bot.channel.limit', { channelId: current.id, userLimit: value });
      if (response.data?.channel) setCurrent(response.data.channel);
      pushToast('success', 'Limite enregistrée', response.message);
      onChanged?.();
    } catch (error) {
      setLimitError(discordError(error, 'Discord a refusé la modification de la limite.'));
    } finally {
      setLimitBusy(false);
    }
  };

  const startEditOverwrite = (overwrite: DiscordPermissionOverwrite) => {
    setPermError('');
    setEditingPerm({
      targetId: overwrite.id,
      targetType: overwrite.type,
      allow: parseBits(overwrite.allow),
      deny: parseBits(overwrite.deny),
    });
  };

  const startNewOverwrite = () => {
    if (!newTarget) return;
    const [typeRaw, targetId] = newTarget.split(':');
    const targetType: 0 | 1 = typeRaw === '1' ? 1 : 0;
    if (!targetId) return;
    const existing = overwrites.find((entry) => entry.id === targetId);
    setPermError('');
    setEditingPerm({
      targetId,
      targetType: existing ? existing.type : targetType,
      allow: existing ? parseBits(existing.allow) : 0n,
      deny: existing ? parseBits(existing.deny) : 0n,
    });
  };

  const setPermState = (bit: bigint, state: 'inherit' | 'allow' | 'deny') => {
    setEditingPerm((previous) => {
      if (!previous) return previous;
      const allow = previous.allow & ~bit;
      const deny = previous.deny & ~bit;
      if (state === 'allow') return { ...previous, allow: allow | bit, deny };
      if (state === 'deny') return { ...previous, allow, deny: deny | bit };
      return { ...previous, allow, deny };
    });
  };

  const saveOverwrite = async () => {
    if (!editingPerm || permBusy) return;
    if (editingPerm.allow === 0n && editingPerm.deny === 0n) {
      setPermError('Choisissez au moins une permission à autoriser ou à refuser. Pour supprimer la règle, utilisez la corbeille.');
      return;
    }
    setPermBusy('save');
    setPermError('');
    try {
      const response = await botAction<{ channel?: DiscordChannel }>(integrationId, 'bot.channel.permission.set', {
        channelId: current.id,
        targetId: editingPerm.targetId,
        targetType: editingPerm.targetType,
        allow: editingPerm.allow.toString(),
        deny: editingPerm.deny.toString(),
      });
      if (response.data?.channel) setCurrent(response.data.channel);
      pushToast('success', 'Permissions enregistrées', response.message);
      setEditingPerm(null);
      onChanged?.();
    } catch (error) {
      setPermError(discordError(error, 'Discord a refusé la modification des permissions.'));
    } finally {
      setPermBusy(null);
    }
  };

  const removeOverwrite = async (overwrite: DiscordPermissionOverwrite) => {
    if (permBusy) return;
    const name = nameForTarget(overwrite.type, overwrite.id);
    const accepted = await confirm({
      title: `Retirer la règle de ${name} ?`,
      message: 'Ce rôle ou ce membre suivra de nouveau les permissions du serveur pour ce salon.',
      confirmLabel: 'Retirer la règle',
      tone: 'danger',
    });
    if (!accepted) return;
    setPermBusy(`delete:${overwrite.id}`);
    setPermError('');
    try {
      const response = await botAction<{ channel?: DiscordChannel }>(integrationId, 'bot.channel.permission.delete', {
        channelId: current.id,
        targetId: overwrite.id,
      });
      if (response.data?.channel) setCurrent(response.data.channel);
      pushToast('success', 'Règle retirée', response.message);
      if (editingPerm?.targetId === overwrite.id) setEditingPerm(null);
      onChanged?.();
    } catch (error) {
      pushToast('error', 'Suppression impossible', discordError(error, 'Discord a refusé la suppression de la règle.'));
    } finally {
      setPermBusy(null);
    }
  };

  return (
    <Modal onClose={onClose} size="lg" labelledBy="dc-title">
      <div className="modal-header">
        <span className="kind-icon kind-icon-lg" style={kindStyle('#E5484D')}>
          {current.type === 2 || current.type === 13 ? <Volume2 size={22} strokeWidth={1.9} /> : <Hash size={22} strokeWidth={1.9} />}
        </span>
        <div className="grow">
          <div className="modal-eyebrow">Salon · {guildName}</div>
          <h2 id="dc-title" className="modal-title">{current.type === 2 || current.type === 13 ? current.name : `#${current.name}`}</h2>
        </div>
        <ModalCloseButton onClose={onClose} />
      </div>

      <div className="modal-scroll">
        <div className="dg-tabs dg-tabs-modal" role="tablist" aria-label="Contenu du salon">
          {textChannel ? (
            <button type="button" role="tab" aria-selected={tab === 'messages'} className={`dg-tab ${tab === 'messages' ? 'is-active' : ''}`.trim()} onClick={() => setTab('messages')}>
              <MessageSquare size={14} /> Messages
            </button>
          ) : null}
          {canInvite ? (
            <button type="button" role="tab" aria-selected={tab === 'invites'} className={`dg-tab ${tab === 'invites' ? 'is-active' : ''}`.trim()} onClick={() => setTab('invites')}>
              <Ticket size={14} /> Invitations
            </button>
          ) : null}
          <button type="button" role="tab" aria-selected={tab === 'settings'} className={`dg-tab ${tab === 'settings' ? 'is-active' : ''}`.trim()} onClick={() => setTab('settings')}>
            <ShieldCheck size={14} /> {isVoice ? 'Limite et permissions' : 'Permissions'}
          </button>
        </div>

        {tab === 'messages' && textChannel ? (
          <>
            {msgError ? (
              <InlineNotice
                tone="danger"
                title="Lecture impossible"
                action={<button type="button" className="btn btn-secondary btn-sm" onClick={() => void loadMessages()}>Réessayer</button>}
              >
                {msgError}
              </InlineNotice>
            ) : msgLoading && messages === null ? (
              <div className="dg-loading"><Spinner size={18} /><span>Lecture des messages…</span></div>
            ) : (
              <>
                <div className="msg-toolbar">
                  <span className="msg-count">50 derniers messages du salon</span>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => void loadMessages()} disabled={msgLoading}>
                    {msgLoading ? <Spinner size={14} /> : <RefreshCw size={14} />} Actualiser
                  </button>
                </div>
                {(messages ?? []).length === 0 ? (
                  <EmptyBlock
                    icon={<MessageSquare size={22} />}
                    title="Aucun message"
                    text="Ce salon ne contient aucun message lisible par le bot, ou l’historique n’est pas accessible."
                  />
                ) : (
                  <ul className="msg-list">
                    {(messages ?? []).map((message) => (
                      <li key={message.id} className="msg-row">
                        <DiscordAvatar url={message.authorAvatarUrl} name={message.authorName} size={30} />
                        <div className="msg-main">
                          <div className="msg-head">
                            <span className="msg-author">{message.authorName}</span>
                            {message.bot ? <Badge tone="info">Bot</Badge> : null}
                            <span className="msg-time">
                              {formatDateTime(message.timestamp)}
                              {message.edited ? ' · modifié' : ''}
                            </span>
                          </div>
                          {message.content ? <div className="msg-content">{message.content}</div> : null}
                          {!message.content && message.attachments === 0 && message.embeds === 0 ? (
                            <div className="msg-content msg-empty-content">Message sans texte</div>
                          ) : null}
                          {message.attachments > 0 || message.embeds > 0 || message.pinned ? (
                            <div className="msg-meta">
                              {message.attachments > 0 ? (
                                <span>
                                  <Paperclip size={12} /> {message.attachments} pièce{message.attachments > 1 ? 's' : ''} jointe{message.attachments > 1 ? 's' : ''}
                                </span>
                              ) : null}
                              {message.embeds > 0 ? (
                                <span>
                                  <Layers size={12} /> {message.embeds} intégration{message.embeds > 1 ? 's' : ''}
                                </span>
                              ) : null}
                              {message.pinned ? <span><Pin size={12} /> Épinglé</span> : null}
                            </div>
                          ) : null}
                        </div>
                        <button
                          type="button"
                          className="table-action-btn is-force"
                          title="Supprimer ce message"
                          aria-label={`Supprimer le message de ${message.authorName}`}
                          disabled={Boolean(deletingMessage)}
                          onClick={() => void removeMessage(message)}
                        >
                          {deletingMessage === message.id ? <Spinner size={14} /> : <Trash2 size={14} />}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}

                <div className="msg-composer">
                  <textarea
                    className="input textarea msg-textarea"
                    value={draft}
                    maxLength={2000}
                    placeholder={`Écrire dans #${channel.name} en tant que bot…`}
                    aria-label="Message à envoyer"
                    onChange={(event) => setDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                        event.preventDefault();
                        void send();
                      }
                    }}
                  />
                  <div className="msg-composer-row">
                    <span className="field-help">Ctrl + Entrée pour envoyer · mentions @everyone et @here désactivées</span>
                    <div className="row gap-8">
                      <span className={`composer-count ${draft.length > 1900 ? 'is-warn' : ''}`.trim()}>{draft.length} / 2000</span>
                      <button type="button" className="btn btn-primary btn-sm" disabled={sending || !draft.trim()} onClick={() => void send()}>
                        {sending ? <Spinner size={14} /> : <Send size={14} />} {sending ? 'Envoi…' : 'Envoyer'}
                      </button>
                    </div>
                  </div>
                </div>
              </>
            )}
          </>
        ) : tab === 'invites' && canInvite ? (
          <>
            <form className="dg-create dg-create-invite" onSubmit={createInvite}>
              <div className="form-field dg-fixed">
                <div className="field-label">Expiration</div>
                <select
                  className="input select"
                  value={inviteForm.maxAge}
                  onChange={(event) => setInviteForm({ ...inviteForm, maxAge: event.target.value })}
                  aria-label="Expiration de l’invitation"
                >
                  <option value="1800">30 minutes</option>
                  <option value="3600">1 heure</option>
                  <option value="21600">6 heures</option>
                  <option value="43200">12 heures</option>
                  <option value="86400">1 jour</option>
                  <option value="604800">7 jours</option>
                  <option value="0">Jamais</option>
                </select>
              </div>
              <div className="form-field dg-fixed">
                <div className="field-label">Utilisations max</div>
                <select
                  className="input select"
                  value={inviteForm.maxUses}
                  onChange={(event) => setInviteForm({ ...inviteForm, maxUses: event.target.value })}
                  aria-label="Utilisations maximales de l’invitation"
                >
                  <option value="0">Illimitées</option>
                  <option value="1">1 utilisation</option>
                  <option value="5">5 utilisations</option>
                  <option value="10">10 utilisations</option>
                  <option value="25">25 utilisations</option>
                  <option value="50">50 utilisations</option>
                  <option value="100">100 utilisations</option>
                </select>
              </div>
              <label className="dg-check">
                <input
                  type="checkbox"
                  checked={inviteForm.temporary}
                  onChange={(event) => setInviteForm({ ...inviteForm, temporary: event.target.checked })}
                />
                Usage temporaire
              </label>
              <button type="submit" className="btn btn-primary btn-sm dg-submit" disabled={creatingInvite}>
                {creatingInvite ? <Spinner size={14} /> : <Plus size={14} />} Créer l’invitation
              </button>
            </form>

            {createdInvite ? (
              <div className="invite-box">
                <Link2 size={15} />
                <span className="invite-url">{createdInvite.url}</span>
                <button type="button" className="btn btn-secondary btn-xs" onClick={() => void copyLink(createdInvite.url)}>
                  <Copy size={13} /> Copier
                </button>
              </div>
            ) : null}

            <div className="form-divider"><span>Invitations actives</span></div>

            {invError ? (
              <InlineNotice
                tone="danger"
                title="Lecture impossible"
                action={<button type="button" className="btn btn-secondary btn-sm" onClick={() => void loadInvites()}>Réessayer</button>}
              >
                {invError}
              </InlineNotice>
            ) : invLoading && invites === null ? (
              <div className="dg-loading"><Spinner size={18} /><span>Lecture des invitations…</span></div>
            ) : (invites ?? []).length === 0 ? (
              <EmptyBlock
                icon={<Ticket size={22} />}
                title="Aucune invitation active"
                text="Créez une invitation pour partager ce salon. Vous pouvez fixer une durée, un nombre d’utilisations et un accès temporaire."
              />
            ) : (
              <ul className="dg-list">
                {(invites ?? []).map((invite) => (
                  <li key={invite.code} className="dg-row">
                    <span className="dg-row-icon"><Ticket size={14} /></span>
                    <div className="dg-row-main dg-invite-main">
                      <span className="dg-row-name mono">discord.gg/{invite.code}</span>
                      <span className="dg-row-sub">
                        {invite.inviterName ? `Par ${invite.inviterName}` : 'Créée par le bot'}
                        {' · '}
                        {invite.maxUses ? `${invite.uses ?? 0} / ${invite.maxUses} utilisation${invite.maxUses > 1 ? 's' : ''}` : 'Utilisations illimitées'}
                        {' · '}
                        {invite.expiresAt ? `Expire le ${formatDateTime(invite.expiresAt)}` : 'N’expire jamais'}
                      </span>
                    </div>
                    {invite.temporary ? <Badge tone="warning">Temporaire</Badge> : null}
                    <div className="dg-row-actions">
                      <button type="button" className="table-action-btn" title="Copier le lien" aria-label={`Copier l’invitation ${invite.code}`} onClick={() => void copyLink(invite.url)}>
                        <Copy size={14} />
                      </button>
                      <button
                        type="button"
                        className="table-action-btn is-force"
                        title="Supprimer l’invitation"
                        aria-label={`Supprimer l’invitation ${invite.code}`}
                        disabled={deletingInvite === invite.code}
                        onClick={() => void removeInvite(invite)}
                      >
                        {deletingInvite === invite.code ? <Spinner size={14} /> : <Trash2 size={14} />}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : tab === 'settings' ? (
          <>
            {isVoice ? (
              <section className="dm-section">
                <h3>Limite d’utilisateurs</h3>
                <p className="dm-help">
                  Fixez le nombre maximum de membres dans ce salon vocal. Indiquez 0 pour retirer la limite (salon illimité).
                  {current.type === 13 ? ' La limite va de 1 à 10 000 membres pour une conférence.' : ' La limite va de 1 à 99 membres.'}
                </p>
                <form
                  className="dm-inline"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void saveLimit();
                  }}
                >
                  <div className="form-field dm-field-narrow">
                    <div className="field-label">Limite (0 = illimité)</div>
                    <input
                      className="input"
                      type="number"
                      min={0}
                      max={current.type === 13 ? 10000 : 99}
                      step={1}
                      value={limitInput}
                      onChange={(event) => {
                        setLimitInput(event.target.value);
                        setLimitError('');
                      }}
                      aria-label="Limite d’utilisateurs du salon vocal"
                    />
                  </div>
                  <button type="submit" className="btn btn-primary btn-sm dm-btn" disabled={limitBusy}>
                    {limitBusy ? <Spinner size={14} /> : <Save size={14} />} Enregistrer la limite
                  </button>
                </form>
                {limitError ? <div className="field-error dg-perm-error" role="alert">{limitError}</div> : null}
                <p className="dg-footnote">
                  Pour déplacer un membre connecté vers un autre salon vocal, ouvrez l’onglet Membres, cliquez sur « Gérer » puis utilisez la section « Salon vocal ».
                </p>
              </section>
            ) : null}

            <section className="dm-section">
              <h3>Permissions du salon</h3>
              <p className="dm-help">
                Ajoutez une règle pour un rôle ou un membre : « Autoriser » accorde un droit dans ce salon, « Refuser » le retire. Sans règle, le rôle ou le membre suit les permissions du serveur. Le bot doit avoir la permission « Gérer les rôles ».
              </p>
              <form
                className="dg-create dg-perm-add"
                onSubmit={(event) => {
                  event.preventDefault();
                  startNewOverwrite();
                }}
              >
                <div className="form-field dg-grow">
                  <div className="field-label">Rôle ou membre</div>
                  <select className="input select" value={newTarget} onChange={(event) => setNewTarget(event.target.value)} aria-label="Rôle ou membre à configurer">
                    <option value="">Choisir un rôle ou un membre…</option>
                    <optgroup label="Rôles">
                      {roles.map((role) => (
                        <option key={`role:${role.id}`} value={`0:${role.id}`}>
                          {role.id === guildId ? '@everyone' : role.name}
                        </option>
                      ))}
                    </optgroup>
                    {members.length > 0 ? (
                      <optgroup label="Membres">
                        {members.map((member) => (
                          <option key={`member:${member.id}`} value={`1:${member.id}`}>
                            {member.displayName} (@{member.username})
                          </option>
                        ))}
                      </optgroup>
                    ) : null}
                  </select>
                </div>
                <button type="submit" className="btn btn-primary btn-sm dg-submit" disabled={!newTarget || Boolean(permBusy)}>
                  <Plus size={14} /> Configurer
                </button>
              </form>

              {overwrites.length === 0 ? (
                <div className="dg-empty">Aucune règle spéciale. Tous les rôles et membres suivent les permissions du serveur pour ce salon.</div>
              ) : (
                <ul className="dg-list">
                  {overwrites.map((overwrite) => {
                    const name = nameForTarget(overwrite.type, overwrite.id);
                    const deleting = permBusy === `delete:${overwrite.id}`;
                    return (
                      <li key={overwrite.id} className="dg-row">
                        {overwrite.type === 0 ? (
                          <span className="dg-role-dot" style={{ background: roleColorHex(rolesById.get(overwrite.id)?.color ?? 0) }} />
                        ) : (
                          <DiscordAvatar url={membersById.get(overwrite.id)?.avatarUrl} name={name} size={26} />
                        )}
                        <div className="dg-row-main">
                          <span className="dg-row-name">{name}</span>
                          <Badge tone={overwrite.type === 0 ? 'info' : 'neutral'}>{overwrite.type === 0 ? 'Rôle' : 'Membre'}</Badge>
                          <span className="dg-row-sub" title={overwriteTitle(overwrite)}>{describeOverwrite(overwrite)}</span>
                        </div>
                        <div className="dg-row-actions">
                          <button
                            type="button"
                            className="table-action-btn"
                            title="Modifier cette règle"
                            aria-label={`Modifier les permissions de ${name}`}
                            disabled={Boolean(permBusy)}
                            onClick={() => startEditOverwrite(overwrite)}
                          >
                            <Pencil size={14} />
                          </button>
                          <button
                            type="button"
                            className="table-action-btn is-force"
                            title="Retirer cette règle"
                            aria-label={`Retirer les permissions spéciales de ${name}`}
                            disabled={Boolean(permBusy)}
                            onClick={() => void removeOverwrite(overwrite)}
                          >
                            {deleting ? <Spinner size={14} /> : <Trash2 size={14} />}
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}

              {editingPerm ? (
                <div className="dg-perm-editor">
                  <div className="dg-perm-editor-head">
                    <div>
                      <strong>{nameForTarget(editingPerm.targetType, editingPerm.targetId)}</strong>
                      <span>{editingPerm.targetType === 0 ? 'Rôle' : 'Membre'} · choisissez l’état de chaque permission dans ce salon.</span>
                    </div>
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      onClick={() => {
                        setEditingPerm(null);
                        setPermError('');
                      }}
                      disabled={Boolean(permBusy)}
                    >
                      Annuler
                    </button>
                  </div>
                  <div className="dg-perm-grid">
                    {permDefs.map((permission) => {
                      const state =
                        (editingPerm.allow & permission.bit) === permission.bit
                          ? 'allow'
                          : (editingPerm.deny & permission.bit) === permission.bit
                            ? 'deny'
                            : 'inherit';
                      return (
                        <label
                          key={permission.key}
                          className={`dg-perm-row ${state === 'allow' ? 'is-allow' : state === 'deny' ? 'is-deny' : ''}`.trim()}
                          title={permission.description}
                        >
                          <span className="dg-perm-row-text">
                            <strong>{permission.label}</strong>
                            <span>{permission.description}</span>
                          </span>
                          <select
                            className="input select dg-perm-select"
                            value={state}
                            aria-label={`${permission.label} pour ${nameForTarget(editingPerm.targetType, editingPerm.targetId)}`}
                            onChange={(event) => setPermState(permission.bit, event.target.value as 'inherit' | 'allow' | 'deny')}
                          >
                            <option value="inherit">Hérité</option>
                            <option value="allow">Autoriser</option>
                            <option value="deny">Refuser</option>
                          </select>
                        </label>
                      );
                    })}
                  </div>
                  {permError ? <div className="field-error" role="alert">{permError}</div> : null}
                  <div className="dg-perm-editor-actions">
                    <button type="button" className="btn btn-primary btn-sm" disabled={Boolean(permBusy)} onClick={() => void saveOverwrite()}>
                      {permBusy === 'save' ? <Spinner size={14} /> : <Save size={14} />} Enregistrer la règle
                    </button>
                  </div>
                </div>
              ) : null}
              {!editingPerm && permError ? <div className="field-error dg-perm-error" role="alert">{permError}</div> : null}
            </section>
          </>
        ) : null}
      </div>

      <div className="modal-footer">
        <span className="footer-note">
          <ShieldCheck size={14} /> Salon {current.type === 2 || current.type === 13 ? current.name : `#${current.name}`} · {guildName}
        </span>
        <button type="button" className="btn btn-secondary" onClick={onClose}>Fermer</button>
      </div>
    </Modal>
  );
}
