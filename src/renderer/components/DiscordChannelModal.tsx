import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Copy,
  Hash,
  Layers,
  Link2,
  MessageSquare,
  Paperclip,
  Pin,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Ticket,
  Trash2,
  Volume2,
} from 'lucide-react';
import type { DiscordChannel, DiscordInvite, DiscordMessage } from '../../shared/types';
import { botAction, discordError, isTextChannel } from '../lib/discord';
import { kindStyle } from '../catalog';
import { formatDateTime } from '../lib/format';
import { useConfirm } from './Confirm';
import { DiscordAvatar } from './DiscordAvatar';
import { Modal, ModalCloseButton } from './Modal';
import { useToast } from './Toast';
import { Badge, EmptyBlock, InlineNotice, Spinner } from './ui';

interface DiscordChannelModalProps {
  integrationId: string;
  guildName: string;
  channel: DiscordChannel;
  initialTab: 'messages' | 'invites';
  onClose: () => void;
}

export function DiscordChannelModal({ integrationId, guildName, channel, initialTab, onClose }: DiscordChannelModalProps) {
  const confirm = useConfirm();
  const pushToast = useToast();
  const textChannel = isTextChannel(channel.type);
  const [tab, setTab] = useState<'messages' | 'invites'>(textChannel ? initialTab : 'invites');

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

  return (
    <Modal onClose={onClose} size="lg" labelledBy="dc-title">
      <div className="modal-header">
        <span className="kind-icon kind-icon-lg" style={kindStyle('#E5484D')}>
          {channel.type === 2 ? <Volume2 size={22} strokeWidth={1.9} /> : <Hash size={22} strokeWidth={1.9} />}
        </span>
        <div className="grow">
          <div className="modal-eyebrow">Salon · {guildName}</div>
          <h2 id="dc-title" className="modal-title">{channel.type === 2 ? channel.name : `#${channel.name}`}</h2>
        </div>
        <ModalCloseButton onClose={onClose} />
      </div>

      <div className="modal-scroll">
        {textChannel ? (
          <div className="dg-tabs dg-tabs-modal" role="tablist" aria-label="Contenu du salon">
            <button type="button" role="tab" aria-selected={tab === 'messages'} className={`dg-tab ${tab === 'messages' ? 'is-active' : ''}`.trim()} onClick={() => setTab('messages')}>
              <MessageSquare size={14} /> Messages
            </button>
            <button type="button" role="tab" aria-selected={tab === 'invites'} className={`dg-tab ${tab === 'invites' ? 'is-active' : ''}`.trim()} onClick={() => setTab('invites')}>
              <Ticket size={14} /> Invitations
            </button>
          </div>
        ) : null}

        {tab === 'messages' ? (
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
        ) : (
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
        )}
      </div>

      <div className="modal-footer">
        <span className="footer-note">
          <ShieldCheck size={14} /> Salon {channel.type === 2 ? channel.name : `#${channel.name}`} · {guildName}
        </span>
        <button type="button" className="btn btn-secondary" onClick={onClose}>Fermer</button>
      </div>
    </Modal>
  );
}
