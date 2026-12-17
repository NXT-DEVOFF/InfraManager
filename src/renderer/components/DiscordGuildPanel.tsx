import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Ban,
  Check,
  Clock,
  Folder,
  Hash,
  LogOut,
  Megaphone,
  MessageSquare,
  MessagesSquare,
  Pencil,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Ticket,
  Trash2,
  UserCog,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import type {
  DiscordBan,
  DiscordChannel,
  DiscordGuild,
  DiscordGuildDetail,
  DiscordMember,
  DiscordRole,
} from '../../shared/types';
import { botAction, channelTypeLabel, discordError, isTextChannel, roleColorHex, supportsInvites } from '../lib/discord';
import { initials, pluralize } from '../lib/format';
import { useConfirm } from './Confirm';
import { DiscordAvatar } from './DiscordAvatar';
import { DiscordChannelModal } from './DiscordChannelModal';
import { DiscordDiagnosticPanel } from './DiscordDiagnosticPanel';
import { DiscordMemberModal } from './DiscordMemberModal';
import { DiscordRoleModal } from './DiscordRoleModal';
import { useToast } from './Toast';
import { Badge, EmptyBlock, InlineNotice, Spinner } from './ui';

type GuildTab = 'channels' | 'roles' | 'members' | 'bans' | 'diagnostic';

interface DiscordGuildPanelProps {
  integrationId: string;
  guild: DiscordGuild;
  botId: string;
  onGuildLeft: () => void;
}

function byPosition(a: DiscordChannel, b: DiscordChannel): number {
  return a.position - b.position || a.name.localeCompare(b.name, 'fr');
}

function channelIcon(type: number) {
  if (type === 2) return <Volume2 size={14} />;
  if (type === 4) return <Folder size={14} />;
  if (type === 5) return <Megaphone size={14} />;
  if (type === 13) return <Radio size={14} />;
  if (type === 15) return <MessagesSquare size={14} />;
  return <Hash size={14} />;
}

export function DiscordGuildPanel({ integrationId, guild, botId, onGuildLeft }: DiscordGuildPanelProps) {
  const confirm = useConfirm();
  const pushToast = useToast();
  const [detail, setDetail] = useState<DiscordGuildDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<GuildTab>('channels');
  const [busy, setBusy] = useState<string | null>(null);
  const [iconFailed, setIconFailed] = useState(false);
  const [channelModal, setChannelModal] = useState<{ channelId: string; tab: 'messages' | 'invites' | 'settings' } | null>(null);
  const [memberModalId, setMemberModalId] = useState<string | null>(null);
  const [roleModalId, setRoleModalId] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [newChannel, setNewChannel] = useState({ name: '', type: '0', parentId: '' });
  const [newRole, setNewRole] = useState({ name: '', color: '#E5484D', hoist: false, mentionable: false, colorless: false });
  const [memberQuery, setMemberQuery] = useState('');

  const loadDetail = useCallback(
    async (quiet = false) => {
      if (quiet) setRefreshing(true);
      else setLoading(true);
      setError('');
      try {
        const response = await botAction<DiscordGuildDetail>(integrationId, 'bot.guild.detail', { guildId: guild.id });
        if (!response.data) throw new Error('Réponse inattendue de Discord.');
        setDetail(response.data);
      } catch (caught) {
        setError(discordError(caught, 'Impossible de lire le serveur.'));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [integrationId, guild.id],
  );

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const run = async (
    key: string,
    action: string,
    params: Record<string, unknown>,
    title: string,
  ): Promise<boolean> => {
    if (busy) return false;
    setBusy(key);
    try {
      const response = await botAction(integrationId, action, params);
      pushToast('success', title, response.message);
      await loadDetail(true);
      return true;
    } catch (caught) {
      pushToast('error', 'Action impossible', discordError(caught, 'Discord a refusé l’action.'));
      return false;
    } finally {
      setBusy(null);
    }
  };

  const categories = useMemo(
    () => (detail?.channels ?? []).filter((channel) => channel.type === 4).sort(byPosition),
    [detail],
  );

  const channelGroups = useMemo(() => {
    const channels = detail?.channels ?? [];
    const categoryIds = new Set(categories.map((category) => category.id));
    const others = channels.filter((channel) => channel.type !== 4).sort(byPosition);
    const uncategorized = others.filter((channel) => !channel.parentId || !categoryIds.has(channel.parentId));
    const groups: Array<{ category: DiscordChannel | null; items: DiscordChannel[] }> = [];
    if (uncategorized.length > 0 || categories.length === 0) groups.push({ category: null, items: uncategorized });
    for (const category of categories) {
      groups.push({ category, items: others.filter((channel) => channel.parentId === category.id) });
    }
    return groups;
  }, [detail, categories]);

  const rolesById = useMemo(() => {
    const map = new Map<string, DiscordRole>();
    for (const role of detail?.roles ?? []) map.set(role.id, role);
    return map;
  }, [detail]);

  const filteredMembers = useMemo(() => {
    const query = memberQuery.trim().toLowerCase();
    const members = detail?.members ?? [];
    if (!query) return members;
    return members.filter((member) => `${member.displayName} ${member.username} ${member.id}`.toLowerCase().includes(query));
  }, [detail, memberQuery]);

  const createChannel = async (event: FormEvent) => {
    event.preventDefault();
    const name = newChannel.name.trim();
    if (!name) return;
    const type = Number(newChannel.type);
    const ok = await run('channel-create', 'bot.channel.create', {
      guildId: guild.id,
      name,
      type,
      parentId: type === 4 ? undefined : newChannel.parentId || undefined,
    }, 'Salon créé');
    if (ok) setNewChannel((previous) => ({ ...previous, name: '' }));
  };

  const startRename = (channel: DiscordChannel) => setRenaming({ id: channel.id, name: channel.name });

  const saveRename = async (channel: DiscordChannel) => {
    const name = renaming?.name.trim();
    if (!renaming || renaming.id !== channel.id || !name) return;
    const ok = await run(`channel-rename:${channel.id}`, 'bot.channel.rename', { channelId: channel.id, name }, 'Salon renommé');
    if (ok) setRenaming(null);
  };

  const removeChannel = async (channel: DiscordChannel) => {
    const isCategory = channel.type === 4;
    const accepted = await confirm({
      title: isCategory ? `Supprimer la catégorie « ${channel.name} » ?` : `Supprimer le salon « ${channel.name} » ?`,
      message: isCategory
        ? 'La catégorie sera supprimée. Les salons qu’elle contient ne sont pas supprimés : ils deviennent sans catégorie.'
        : 'Le salon et tous ses messages seront supprimés définitivement sur Discord.',
      confirmLabel: isCategory ? 'Supprimer la catégorie' : 'Supprimer le salon',
      tone: 'danger',
    });
    if (!accepted) return;
    const ok = await run(`channel-delete:${channel.id}`, 'bot.channel.delete', { channelId: channel.id }, isCategory ? 'Catégorie supprimée' : 'Salon supprimé');
    if (ok && renaming?.id === channel.id) setRenaming(null);
  };

  const createRole = async (event: FormEvent) => {
    event.preventDefault();
    const name = newRole.name.trim();
    if (!name) return;
    const color = newRole.colorless ? 0 : Number.parseInt(newRole.color.slice(1), 16);
    const ok = await run('role-create', 'bot.role.create', {
      guildId: guild.id,
      name,
      color: Number.isFinite(color) ? color : 0,
      hoist: newRole.hoist,
      mentionable: newRole.mentionable,
    }, 'Rôle créé');
    if (ok) setNewRole({ name: '', color: '#E5484D', hoist: false, mentionable: false, colorless: false });
  };

  const removeRole = async (role: DiscordRole) => {
    const accepted = await confirm({
      title: `Supprimer le rôle « ${role.name} » ?`,
      message: 'Le rôle sera retiré de tous les membres du serveur. Cette action est irréversible.',
      confirmLabel: 'Supprimer le rôle',
      tone: 'danger',
    });
    if (!accepted) return;
    await run(`role-delete:${role.id}`, 'bot.role.delete', { guildId: guild.id, roleId: role.id }, 'Rôle supprimé');
  };

  const unban = async (ban: DiscordBan) => {
    const accepted = await confirm({
      title: `Débannir ${ban.username} ?`,
      message: `Le membre pourra de nouveau rejoindre « ${guild.name} » avec une invitation.`,
      confirmLabel: 'Débannir',
      tone: 'warning',
    });
    if (!accepted) return;
    await run(`unban:${ban.userId}`, 'bot.member.unban', { guildId: guild.id, userId: ban.userId }, 'Bannissement levé');
  };

  const leaveGuild = async () => {
    if (busy) return;
    const accepted = await confirm({
      title: `Retirer le bot de « ${guild.name} » ?`,
      message: 'Le bot quittera ce serveur. Il ne pourra plus lire les salons ni répondre tant qu’il n’est pas réinvité.',
      confirmLabel: 'Quitter le serveur',
      tone: 'danger',
    });
    if (!accepted) return;
    setBusy('leave');
    try {
      const response = await botAction(integrationId, 'bot.guild.leave', { guildId: guild.id });
      pushToast('success', 'Serveur quitté', response.message);
      onGuildLeft();
    } catch (caught) {
      pushToast('error', 'Action impossible', discordError(caught, 'Discord a refusé de quitter le serveur.'));
    } finally {
      setBusy(null);
    }
  };

  const renameEditor = (channel: DiscordChannel) => {
    const saving = busy === `channel-rename:${channel.id}`;
    return (
      <div className="dg-rename">
        <input
          className="input"
          type="text"
          maxLength={100}
          value={renaming?.name ?? ''}
          onChange={(event) => setRenaming({ id: channel.id, name: event.target.value })}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              void saveRename(channel);
            }
            if (event.key === 'Escape') setRenaming(null);
          }}
          aria-label={`Nouveau nom pour ${channel.name}`}
          autoFocus
        />
        <button
          type="button"
          className="table-action-btn is-restart"
          title="Enregistrer le nom"
          aria-label="Enregistrer le nom"
          disabled={Boolean(busy) || !renaming?.name.trim()}
          onClick={() => void saveRename(channel)}
        >
          {saving ? <Spinner size={13} /> : <Check size={14} />}
        </button>
        <button type="button" className="table-action-btn" title="Annuler" aria-label="Annuler le renommage" disabled={Boolean(busy)} onClick={() => setRenaming(null)}>
          <X size={14} />
        </button>
      </div>
    );
  };

  const openedChannel = channelModal && detail ? detail.channels.find((channel) => channel.id === channelModal.channelId) : undefined;
  const selectedMember = memberModalId && detail ? detail.members.find((member) => member.id === memberModalId) : undefined;
  const selectedRole = roleModalId && detail ? detail.roles.find((role) => role.id === roleModalId) : undefined;
  const channelCount = detail ? detail.channels.filter((channel) => channel.type !== 4).length : 0;
  const activeTimeout = (member: DiscordMember) => Boolean(member.timeoutUntil && new Date(member.timeoutUntil).getTime() > Date.now());

  const tabs: Array<{ id: GuildTab; label: string; count?: number }> = [
    { id: 'channels', label: 'Salons', count: detail ? channelCount : undefined },
    { id: 'roles', label: 'Rôles', count: detail ? detail.roles.length : undefined },
    { id: 'members', label: 'Membres', count: detail && !detail.membersWarning ? detail.members.length : undefined },
    { id: 'bans', label: 'Bannissements', count: detail && !detail.bansWarning ? detail.bans.length : undefined },
    { id: 'diagnostic', label: 'Diagnostic' },
  ];

  return (
    <section className="card dg-panel">
      <div className="dg-panel-head">
        {detail?.guild.iconUrl && !iconFailed ? (
          <img src={detail.guild.iconUrl} alt="" className="guild-icon" onError={() => setIconFailed(true)} />
        ) : (
          <span className="guild-icon guild-icon-fallback">{initials(guild.name)}</span>
        )}
        <div className="dg-panel-title">
          <div className="dg-panel-eyebrow">Pilotage du serveur</div>
          <h2>{guild.name}</h2>
          <p>
            {detail
              ? `${pluralize(detail.guild.memberCount ?? detail.members.length, 'membre')} · ${pluralize(channelCount, 'salon')} · ${pluralize(detail.roles.length, 'rôle')}`
              : 'Chargement des informations du serveur…'}
          </p>
        </div>
        <div className="dg-panel-actions">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void loadDetail(true)} disabled={refreshing || loading}>
            <RefreshCw size={14} className={refreshing ? 'spin' : ''} /> Actualiser
          </button>
          <button type="button" className="btn btn-ghost btn-sm dg-leave-btn" onClick={() => void leaveGuild()} disabled={Boolean(busy)}>
            <LogOut size={14} /> Quitter le serveur
          </button>
        </div>
      </div>

      {loading && !detail ? (
        <div className="dg-loading"><Spinner size={18} /><span>Lecture des salons, rôles et membres…</span></div>
      ) : error && !detail ? (
        <InlineNotice
          tone="danger"
          title="Lecture impossible"
          action={<button type="button" className="btn btn-secondary btn-sm" onClick={() => void loadDetail()}>Réessayer</button>}
        >
          {error}
        </InlineNotice>
      ) : detail ? (
        <>
          {error ? (
            <InlineNotice
              tone="warning"
              title="Actualisation incomplète"
              action={<button type="button" className="btn btn-secondary btn-sm" onClick={() => void loadDetail(true)}>Réessayer</button>}
            >
              {error}
            </InlineNotice>
          ) : null}

          <div className="dg-tabs" role="tablist" aria-label="Pilotage du serveur">
            {tabs.map((entry) => (
              <button
                key={entry.id}
                type="button"
                role="tab"
                aria-selected={tab === entry.id}
                className={`dg-tab ${tab === entry.id ? 'is-active' : ''}`.trim()}
                onClick={() => setTab(entry.id)}
              >
                {entry.label}
                {entry.count !== undefined ? <span className="dg-tab-count">{entry.count}</span> : null}
              </button>
            ))}
          </div>

          {tab === 'channels' ? (
            <div role="tabpanel" aria-label="Salons">
              <form className="dg-create" onSubmit={createChannel}>
                <div className="form-field dg-grow">
                  <div className="field-label">Nom du salon</div>
                  <input
                    className="input"
                    type="text"
                    maxLength={100}
                    value={newChannel.name}
                    placeholder="annonces"
                    onChange={(event) => setNewChannel({ ...newChannel, name: event.target.value })}
                    aria-label="Nom du nouveau salon"
                    autoComplete="off"
                  />
                </div>
                <div className="form-field dg-fixed">
                  <div className="field-label">Type</div>
                  <select
                    className="input select"
                    value={newChannel.type}
                    onChange={(event) => setNewChannel({ ...newChannel, type: event.target.value })}
                    aria-label="Type du nouveau salon"
                  >
                    <option value="0">Salon textuel</option>
                    <option value="2">Salon vocal</option>
                    <option value="4">Catégorie</option>
                  </select>
                </div>
                {newChannel.type !== '4' ? (
                  <div className="form-field dg-fixed">
                    <div className="field-label">Catégorie</div>
                    <select
                      className="input select"
                      value={newChannel.parentId}
                      onChange={(event) => setNewChannel({ ...newChannel, parentId: event.target.value })}
                      aria-label="Catégorie du nouveau salon"
                    >
                      <option value="">Aucune</option>
                      {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                    </select>
                  </div>
                ) : null}
                <button type="submit" className="btn btn-primary btn-sm dg-submit" disabled={Boolean(busy) || !newChannel.name.trim()}>
                  {busy === 'channel-create' ? <Spinner size={14} /> : <Plus size={14} />} Créer
                </button>
              </form>

              {channelGroups.map((group) => (
                <div key={group.category?.id ?? 'root'} className="dg-group">
                  {group.category ? (
                    <div className="dg-group-head">
                      <Folder size={13} />
                      {renaming?.id === group.category.id ? (
                        renameEditor(group.category)
                      ) : (
                        <>
                          <span className="dg-group-name">{group.category.name}</span>
                          <span className="dg-group-count">{group.items.length}</span>
                          <div className="dg-row-actions">
                            <button
                              type="button"
                              className="table-action-btn"
                              title="Permissions de la catégorie"
                              aria-label={`Permissions de la catégorie ${group.category.name}`}
                              onClick={() => setChannelModal({ channelId: group.category!.id, tab: 'settings' })}
                            >
                              <ShieldCheck size={13} />
                            </button>
                            <button
                              type="button"
                              className="table-action-btn"
                              title="Renommer la catégorie"
                              aria-label={`Renommer la catégorie ${group.category.name}`}
                              onClick={() => startRename(group.category as DiscordChannel)}
                            >
                              <Pencil size={13} />
                            </button>
                            <button
                              type="button"
                              className="table-action-btn is-force"
                              title="Supprimer la catégorie"
                              aria-label={`Supprimer la catégorie ${group.category.name}`}
                              disabled={Boolean(busy)}
                              onClick={() => void removeChannel(group.category as DiscordChannel)}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  ) : null}
                  {group.items.length === 0 ? (
                    group.category ? <div className="dg-group-empty">Aucun salon dans cette catégorie.</div> : (
                      <EmptyBlock
                        icon={<Hash size={22} />}
                        title="Aucun salon"
                        text="Créez un salon textuel, vocal ou une catégorie avec le formulaire ci-dessus."
                      />
                    )
                  ) : (
                    <ul className="dg-list">
                      {group.items.map((channel) => (
                        <li key={channel.id} className="dg-row">
                          <span className="dg-row-icon">{channelIcon(channel.type)}</span>
                          {renaming?.id === channel.id ? renameEditor(channel) : (
                            <>
                              <div className="dg-row-main">
                                <span className="dg-row-name">{channel.type === 2 ? channel.name : `#${channel.name}`}</span>
                                {channel.type === 2 ? (
                                  <Badge tone="muted">{channel.userLimit > 0 ? `${channel.userLimit} max` : 'Sans limite'}</Badge>
                                ) : null}
                                {channel.overwrites.length > 0 ? (
                                  <Badge tone="neutral">
                                    {channel.overwrites.length} règle{channel.overwrites.length > 1 ? 's' : ''}
                                  </Badge>
                                ) : null}
                                {channel.type !== 0 && channel.type !== 2 ? <Badge tone="muted">{channelTypeLabel(channel.type)}</Badge> : null}
                              </div>
                              <div className="dg-row-actions">
                                {isTextChannel(channel.type) ? (
                                  <button
                                    type="button"
                                    className="table-action-btn"
                                    title="Lire et envoyer des messages"
                                    aria-label={`Messages de ${channel.name}`}
                                    onClick={() => setChannelModal({ channelId: channel.id, tab: 'messages' })}
                                  >
                                    <MessageSquare size={14} />
                                  </button>
                                ) : null}
                                {supportsInvites(channel.type) ? (
                                  <button
                                    type="button"
                                    className="table-action-btn"
                                    title="Gérer les invitations"
                                    aria-label={`Invitations de ${channel.name}`}
                                    onClick={() => setChannelModal({ channelId: channel.id, tab: 'invites' })}
                                  >
                                    <Ticket size={14} />
                                  </button>
                                ) : null}
                                <button
                                  type="button"
                                  className="table-action-btn"
                                  title={channel.type === 2 || channel.type === 13 ? 'Limite et permissions du salon vocal' : 'Permissions du salon'}
                                  aria-label={`Permissions de ${channel.name}`}
                                  onClick={() => setChannelModal({ channelId: channel.id, tab: 'settings' })}
                                >
                                  <ShieldCheck size={14} />
                                </button>
                                <button type="button" className="table-action-btn" title="Renommer" aria-label={`Renommer ${channel.name}`} onClick={() => startRename(channel)}>
                                  <Pencil size={14} />
                                </button>
                                <button
                                  type="button"
                                  className="table-action-btn is-force"
                                  title="Supprimer"
                                  aria-label={`Supprimer ${channel.name}`}
                                  disabled={Boolean(busy)}
                                  onClick={() => void removeChannel(channel)}
                                >
                                  {busy === `channel-delete:${channel.id}` ? <Spinner size={14} /> : <Trash2 size={14} />}
                                </button>
                              </div>
                            </>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          ) : null}

          {tab === 'roles' ? (
            <div role="tabpanel" aria-label="Rôles">
              <form className="dg-create" onSubmit={createRole}>
                <div className="form-field dg-grow">
                  <div className="field-label">Nom du rôle</div>
                  <input
                    className="input"
                    type="text"
                    maxLength={100}
                    value={newRole.name}
                    placeholder="Modérateur"
                    onChange={(event) => setNewRole({ ...newRole, name: event.target.value })}
                    aria-label="Nom du nouveau rôle"
                    autoComplete="off"
                  />
                </div>
                <div className="form-field dg-color-field">
                  <div className="field-label">Couleur</div>
                  <div className="dg-color-row">
                    <input
                      type="color"
                      className="dg-color-input"
                      value={newRole.color}
                      disabled={newRole.colorless}
                      onChange={(event) => setNewRole({ ...newRole, color: event.target.value })}
                      aria-label="Couleur du rôle"
                    />
                    <span className="dg-color-hex mono">{newRole.colorless ? 'Aucune' : newRole.color.toUpperCase()}</span>
                  </div>
                </div>
                <label className="dg-check">
                  <input type="checkbox" checked={newRole.colorless} onChange={(event) => setNewRole({ ...newRole, colorless: event.target.checked })} />
                  Sans couleur
                </label>
                <label className="dg-check">
                  <input type="checkbox" checked={newRole.hoist} onChange={(event) => setNewRole({ ...newRole, hoist: event.target.checked })} />
                  Affiché à part
                </label>
                <label className="dg-check">
                  <input type="checkbox" checked={newRole.mentionable} onChange={(event) => setNewRole({ ...newRole, mentionable: event.target.checked })} />
                  Mentionnable
                </label>
                <button type="submit" className="btn btn-primary btn-sm dg-submit" disabled={Boolean(busy) || !newRole.name.trim()}>
                  {busy === 'role-create' ? <Spinner size={14} /> : <Plus size={14} />} Créer
                </button>
              </form>

              {detail.roles.length === 0 ? (
                <EmptyBlock icon={<Users size={22} />} title="Aucun rôle" text="Créez un rôle pour organiser les permissions et les couleurs des membres." />
              ) : (
                <ul className="dg-list">
                  {detail.roles.map((role) => (
                    <li key={role.id} className="dg-row">
                      <span className="dg-role-dot" style={{ background: roleColorHex(role.color) }} />
                      <div className="dg-row-main">
                        <span className="dg-row-name">{role.name}</span>
                        {role.id === detail.guild.id ? <Badge tone="muted">Par défaut</Badge> : null}
                        {role.managed ? <Badge tone="info">Géré par une intégration</Badge> : null}
                        {role.hoist ? <Badge tone="neutral">Affiché à part</Badge> : null}
                        {role.mentionable ? <Badge tone="neutral">Mentionnable</Badge> : null}
                      </div>
                      <div className="dg-row-actions">
                        <button
                          type="button"
                          className="table-action-btn"
                          title={role.locked ? 'Ce rôle ne peut pas être modifié ici.' : 'Modifier le nom, la couleur et les permissions'}
                          aria-label={`Modifier le rôle ${role.name}`}
                          disabled={role.locked}
                          onClick={() => setRoleModalId(role.id)}
                        >
                          <Pencil size={14} />
                        </button>
                        <button
                          type="button"
                          className="table-action-btn is-force"
                          title={role.locked ? 'Ce rôle ne peut pas être supprimé.' : 'Supprimer ce rôle'}
                          aria-label={`Supprimer le rôle ${role.name}`}
                          disabled={Boolean(busy) || role.locked}
                          onClick={() => void removeRole(role)}
                        >
                          {busy === `role-delete:${role.id}` ? <Spinner size={14} /> : <Trash2 size={14} />}
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              <p className="dg-footnote">Les rôles @everyone et gérés par une intégration (rôles de bot, boost…) ne peuvent pas être modifiés ici. Utilisez le crayon pour changer le nom, la couleur et les permissions d’un rôle.</p>
            </div>
          ) : null}

          {tab === 'members' ? (
            <div role="tabpanel" aria-label="Membres">
              {detail.membersWarning ? (
                <InlineNotice
                  tone="warning"
                  title="Membres indisponibles"
                  action={<button type="button" className="btn btn-secondary btn-sm" onClick={() => void loadDetail(true)}>Réessayer</button>}
                >
                  {detail.membersWarning}
                </InlineNotice>
              ) : (
                <>
                  <div className="dg-toolbar">
                    <input
                      className="input"
                      type="search"
                      value={memberQuery}
                      onChange={(event) => setMemberQuery(event.target.value)}
                      placeholder="Rechercher un pseudo, un nom ou un ID"
                      aria-label="Rechercher un membre"
                    />
                    <span className="dg-toolbar-info">Membres affichés : {filteredMembers.length} sur {detail.members.length}</span>
                  </div>
                  {detail.members.length === 0 ? (
                    <EmptyBlock
                      icon={<Users size={22} />}
                      title="Aucun membre affiché"
                      text="Discord n’a renvoyé aucun membre. Vérifiez l’intention « Server Members » du bot dans le portail Discord."
                    />
                  ) : filteredMembers.length === 0 ? (
                    <div className="dg-empty">Aucun membre ne correspond à la recherche.</div>
                  ) : (
                    <ul className="dg-list">
                      {filteredMembers.map((member) => {
                        const chips = member.roleIds
                          .filter((id) => id !== detail.guild.id)
                          .map((id) => rolesById.get(id))
                          .filter((role): role is DiscordRole => Boolean(role));
                        return (
                          <li key={member.id} className="dg-row dg-member-row">
                            <DiscordAvatar url={member.avatarUrl} name={member.displayName} size={34} />
                            <div className="dg-member-main">
                              <div className="dg-row-main">
                                <span className="dg-row-name">{member.displayName}</span>
                                <span className="dg-row-sub">@{member.username}</span>
                                {member.bot ? <Badge tone="info">Bot</Badge> : null}
                                {member.id === botId ? <Badge tone="accent">Ce bot</Badge> : null}
                                {activeTimeout(member) ? <Badge tone="warning" icon={<Clock size={11} />}>Exclu temporairement</Badge> : null}
                              </div>
                              {chips.length > 0 ? (
                                <div className="dg-member-roles">
                                  {chips.slice(0, 3).map((role) => (
                                    <span key={role.id} className="dg-role-chip">
                                      <span className="dg-role-chip-dot" style={{ background: roleColorHex(role.color) }} />
                                      {role.name}
                                    </span>
                                  ))}
                                  {chips.length > 3 ? <span className="dg-role-more">+{chips.length - 3}</span> : null}
                                </div>
                              ) : null}
                            </div>
                            <div className="dg-row-actions">
                              <button type="button" className="btn btn-secondary btn-xs" onClick={() => setMemberModalId(member.id)}>
                                <UserCog size={13} /> Gérer
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  <p className="dg-footnote">Jusqu’à 500 membres sont chargés via l’API Discord (100 par page). Cliquez sur « Gérer » pour les rôles, le pseudo, le déplacement entre salons vocaux et la modération.</p>
                </>
              )}
            </div>
          ) : null}

          {tab === 'bans' ? (
            <div role="tabpanel" aria-label="Bannissements">
              {detail.bansWarning ? (
                <InlineNotice
                  tone="warning"
                  title="Bannissements indisponibles"
                  action={<button type="button" className="btn btn-secondary btn-sm" onClick={() => void loadDetail(true)}>Réessayer</button>}
                >
                  {detail.bansWarning}
                </InlineNotice>
              ) : detail.bans.length === 0 ? (
                <EmptyBlock icon={<Ban size={22} />} title="Aucun bannissement" text="Aucun membre n’est banni de ce serveur." />
              ) : (
                <ul className="dg-list">
                  {detail.bans.map((ban) => (
                    <li key={ban.userId} className="dg-row">
                      <DiscordAvatar url={ban.avatarUrl} name={ban.username} size={30} />
                      <div className="dg-row-main">
                        <span className="dg-row-name">{ban.username}</span>
                        {ban.reason ? <span className="dg-row-sub">Raison : {ban.reason}</span> : null}
                      </div>
                      <div className="dg-row-actions">
                        <button type="button" className="btn btn-secondary btn-xs" disabled={Boolean(busy)} onClick={() => void unban(ban)}>
                          {busy === `unban:${ban.userId}` ? <Spinner size={13} /> : <RotateCcw size={13} />} Débannir
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}

          {tab === 'diagnostic' ? (
            <div role="tabpanel" aria-label="Diagnostic des permissions">
              <DiscordDiagnosticPanel integrationId={integrationId} guildId={guild.id} guildName={guild.name} />
            </div>
          ) : null}
        </>
      ) : null}

      {openedChannel && channelModal && detail ? (
        <DiscordChannelModal
          integrationId={integrationId}
          guildId={guild.id}
          guildName={guild.name}
          channel={openedChannel}
          roles={detail.roles}
          members={detail.members}
          initialTab={channelModal.tab}
          onClose={() => setChannelModal(null)}
          onChanged={() => { void loadDetail(true); }}
        />
      ) : null}

      {selectedRole && detail ? (
        <DiscordRoleModal
          integrationId={integrationId}
          guildId={guild.id}
          guildName={guild.name}
          role={selectedRole}
          onClose={() => setRoleModalId(null)}
          onChanged={() => { void loadDetail(true); }}
        />
      ) : null}

      {selectedMember && detail ? (
        <DiscordMemberModal
          integrationId={integrationId}
          guildId={guild.id}
          guildName={guild.name}
          roles={detail.roles}
          channels={detail.channels}
          member={selectedMember}
          isSelf={selectedMember.id === botId}
          onClose={() => setMemberModalId(null)}
          onChanged={() => { void loadDetail(true); }}
        />
      ) : null}
    </section>
  );
}
