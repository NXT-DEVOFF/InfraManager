import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Bot,
  Check,
  ChevronRight,
  Copy,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Terminal,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { DiscordBotData, DiscordCommand } from '../../../shared/types';
import { useConfirm } from '../../components/Confirm';
import { DiscordGuildPanel } from '../../components/DiscordGuildPanel';
import { useToast } from '../../components/Toast';
import { Badge, EmptyBlock, InlineNotice, SectionHeader, Spinner, StatCard } from '../../components/ui';
import { botAction, discordError } from '../../lib/discord';
import { formatNumber, initials, pluralize } from '../../lib/format';
import type { DetailProps } from './types';

const COMMAND_NAME_RE = /^[a-z0-9_-]{1,32}$/;

export function DiscordBotDetail({ integration, data, onRefresh }: DetailProps<DiscordBotData>) {
  const confirm = useConfirm();
  const pushToast = useToast();
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [failedIcons, setFailedIcons] = useState<Record<string, boolean>>({});
  const [selectedGuildId, setSelectedGuildId] = useState<string | null>(null);

  const [commands, setCommands] = useState<DiscordCommand[] | null>(null);
  const [commandsLoading, setCommandsLoading] = useState(false);
  const [commandsError, setCommandsError] = useState('');
  const [commandBusy, setCommandBusy] = useState<string | null>(null);
  const [commandForm, setCommandForm] = useState({ name: '', description: '' });
  const [commandFieldError, setCommandFieldError] = useState('');
  const [editingCommand, setEditingCommand] = useState<{ id: string; name: string; description: string } | null>(null);

  const [botName, setBotName] = useState(data.bot.username);
  const [renaming, setRenaming] = useState(false);
  const [nameError, setNameError] = useState('');

  const totalMembers = useMemo(
    () => data.guilds.reduce((sum, guild) => sum + (guild.members ?? 0), 0),
    [data.guilds],
  );

  useEffect(() => {
    setSelectedGuildId((previous) => (previous && data.guilds.some((guild) => guild.id === previous) ? previous : data.guilds[0]?.id ?? null));
  }, [data.guilds]);

  useEffect(() => {
    setBotName(data.bot.username);
  }, [data.bot.username]);

  const selectedGuild = data.guilds.find((guild) => guild.id === selectedGuildId) ?? null;

  const loadCommands = useCallback(async () => {
    setCommandsLoading(true);
    setCommandsError('');
    try {
      const response = await botAction<DiscordCommand[]>(integration.id, 'bot.commands.list');
      setCommands(Array.isArray(response.data) ? response.data : []);
    } catch (caught) {
      setCommandsError(discordError(caught, 'Impossible de lire les commandes du bot.'));
    } finally {
      setCommandsLoading(false);
    }
  }, [integration.id]);

  useEffect(() => {
    void loadCommands();
  }, [loadCommands]);

  const openInvite = async () => {
    try {
      await window.infra.openExternal(data.inviteUrl);
    } catch (error) {
      pushToast('error', 'Ouverture impossible', error instanceof Error ? error.message : 'Le navigateur n’a pas pu être lancé.');
    }
  };

  const copyId = async () => {
    try {
      await window.infra.copyText(data.bot.id);
      pushToast('success', 'Identifiant copié', data.bot.id);
    } catch (error) {
      pushToast('error', 'Copie impossible', error instanceof Error ? error.message : 'Le presse-papiers n’a pas pu être mis à jour.');
    }
  };

  const createCommand = async (event: FormEvent) => {
    event.preventDefault();
    if (commandBusy) return;
    const name = commandForm.name.trim();
    const description = commandForm.description.trim();
    if (!COMMAND_NAME_RE.test(name)) {
      setCommandFieldError('Le nom doit contenir 1 à 32 lettres minuscules, chiffres, tirets ou tirets bas.');
      return;
    }
    if (!description || description.length > 100) {
      setCommandFieldError('La description est requise et ne doit pas dépasser 100 caractères.');
      return;
    }
    setCommandBusy('create');
    setCommandFieldError('');
    try {
      const response = await botAction(integration.id, 'bot.command.create', { name, description });
      pushToast('success', 'Commande créée', response.message);
      setCommandForm({ name: '', description: '' });
      await loadCommands();
    } catch (caught) {
      setCommandFieldError(discordError(caught, 'Discord a refusé la création de la commande.'));
    } finally {
      setCommandBusy(null);
    }
  };

  const deleteCommand = async (command: DiscordCommand) => {
    if (commandBusy) return;
    const accepted = await confirm({
      title: `Supprimer la commande /${command.name} ?`,
      message: 'Elle disparaîtra de Discord pour tous les serveurs où le bot est installé (jusqu’à une heure de délai).',
      confirmLabel: 'Supprimer la commande',
      tone: 'danger',
    });
    if (!accepted) return;
    setCommandBusy(`delete:${command.id}`);
    try {
      const response = await botAction(integration.id, 'bot.command.delete', { commandId: command.id });
      pushToast('success', 'Commande supprimée', response.message);
      await loadCommands();
    } catch (caught) {
      pushToast('error', 'Suppression impossible', discordError(caught, 'Discord a refusé la suppression.'));
    } finally {
      setCommandBusy(null);
    }
  };

  const saveCommandEdit = async (command: DiscordCommand) => {
    if (commandBusy || !editingCommand) return;
    const name = editingCommand.name.trim();
    const description = editingCommand.description.trim();
    if (!COMMAND_NAME_RE.test(name)) {
      pushToast('error', 'Nom invalide', 'Le nom doit contenir 1 à 32 lettres minuscules, chiffres, tirets ou tirets bas.');
      return;
    }
    if (!description || description.length > 100) {
      pushToast('error', 'Description invalide', 'La description doit contenir 1 à 100 caractères.');
      return;
    }
    setCommandBusy(`edit:${command.id}`);
    try {
      const response = await botAction(integration.id, 'bot.command.update', { commandId: command.id, name, description });
      pushToast('success', 'Commande mise à jour', response.message);
      setEditingCommand(null);
      await loadCommands();
    } catch (caught) {
      pushToast('error', 'Mise à jour impossible', discordError(caught, 'Discord a refusé la modification.'));
    } finally {
      setCommandBusy(null);
    }
  };

  const renameBot = async (event: FormEvent) => {
    event.preventDefault();
    if (renaming) return;
    const username = botName.trim();
    if (username.length < 2 || username.length > 32) {
      setNameError('Le nom doit contenir 2 à 32 caractères.');
      return;
    }
    if (/[@#:`]/.test(username)) {
      setNameError('Le nom ne doit pas contenir les caractères @ # : `');
      return;
    }
    setRenaming(true);
    setNameError('');
    try {
      const response = await botAction(integration.id, 'bot.profile.rename', { username });
      pushToast('success', 'Bot renommé', response.message);
      onRefresh();
    } catch (caught) {
      setNameError(discordError(caught, 'Discord a refusé le changement de nom.'));
    } finally {
      setRenaming(false);
    }
  };

  return (
    <div className="detail-stack">
      <section className="discord-hero-card">
        <div className="discord-hero-glow" aria-hidden="true" />
        <div className="discord-hero-main">
          <div className="discord-avatar-wrap">
            {data.bot.avatarUrl && !avatarFailed ? (
              <img src={data.bot.avatarUrl} alt="" className="discord-avatar" onError={() => setAvatarFailed(true)} />
            ) : (
              <span className="discord-avatar discord-avatar-fallback"><Bot size={30} /></span>
            )}
            <span className="discord-avatar-status" title="API Discord joignable" />
          </div>
          <div className="discord-hero-text">
            <div className="discord-hero-eyebrow">Bot Discord · {integration.name}</div>
            <h2>{data.bot.displayName ?? data.bot.username}</h2>
            <div className="discord-hero-tags">
              <span className="discord-handle">@{data.bot.username}</span>
              {data.bot.verified ? <Badge tone="info" icon={<ShieldCheck size={12} />}>Vérifié par Discord</Badge> : null}
              <button type="button" className="discord-id-btn mono" onClick={() => void copyId()} title="Copier l’identifiant du bot">
                ID {data.bot.id} <Copy size={12} />
              </button>
            </div>
          </div>
        </div>
        <div className="discord-hero-actions">
          <button type="button" className="btn btn-primary" onClick={() => void openInvite()}>
            <UserPlus size={16} /> Inviter sur un serveur
          </button>
          <p>Le lien d’invitation demande les droits administrateur. Vous pourrez ajuster les permissions dans Discord avant de valider.</p>
        </div>
      </section>

      <div className="stats-grid">
        <StatCard
          label="Serveurs Discord"
          value={data.guilds.length}
          sub={data.guilds.length === 0 ? 'Le bot n’a rejoint aucun serveur' : `${pluralize(data.guilds.length, 'communauté')} connectée(s)`}
          icon={<Users size={18} />}
          tone="info"
        />
        <StatCard
          label="Membres cumulés"
          value={data.guilds.some((guild) => guild.members !== undefined) ? formatNumber(totalMembers) : '—'}
          sub="Somme des membres approximatifs des serveurs"
          icon={<Users size={18} />}
          tone="accent"
        />
        <StatCard
          label="Compte du bot"
          value={<span className="value-clamp">@{data.bot.username}</span>}
          sub={data.bot.displayName && data.bot.displayName !== data.bot.username ? `Nom affiché : ${data.bot.displayName}` : 'Compte bot Discord'}
          icon={<Bot size={18} />}
          tone="success"
        />
        <StatCard
          label="Statut de l’intégration"
          value="Opérationnelle"
          sub="Jeton validé auprès de l’API Discord"
          icon={<ShieldCheck size={18} />}
          tone="success"
        />
      </div>

      <section className="card guilds-card">
        <SectionHeader
          title="Serveurs rejoints"
          subtitle={
            data.guilds.length === 0
              ? 'Invitez le bot pour qu’il apparaisse dans vos serveurs'
              : `${pluralize(data.guilds.length, 'serveur')} · ${data.guilds.filter((guild) => guild.owner).length} dont vous êtes propriétaire`
          }
          icon={<Users size={17} />}
        />
        {data.guilds.length === 0 ? (
          <EmptyBlock
            icon={<Bot size={24} />}
            title="Le bot n’est encore sur aucun serveur"
            text="Utilisez le bouton d’invitation ci-dessus pour ajouter le bot à un serveur Discord, puis actualisez cette page."
            action={
              <button type="button" className="btn btn-primary btn-sm" onClick={() => void openInvite()}>
                <UserPlus size={15} /> Inviter le bot
              </button>
            }
          />
        ) : (
          <>
            <p className="guilds-hint">Choisissez un serveur pour piloter ses salons (limite d’utilisateurs et permissions incluses), rôles, membres, invitations et messages.</p>
            <div className="guild-grid">
              {data.guilds.map((guild) => {
                const active = guild.id === selectedGuildId;
                return (
                  <button
                    key={guild.id}
                    type="button"
                    className={`guild-card guild-card-btn ${active ? 'is-selected' : ''}`.trim()}
                    onClick={() => setSelectedGuildId(guild.id)}
                    aria-pressed={active}
                  >
                    {guild.iconUrl && !failedIcons[guild.id] ? (
                      <img
                        src={guild.iconUrl}
                        alt=""
                        className="guild-icon"
                        loading="lazy"
                        onError={() => setFailedIcons((previous) => ({ ...previous, [guild.id]: true }))}
                      />
                    ) : (
                      <span className="guild-icon guild-icon-fallback">{initials(guild.name)}</span>
                    )}
                    <div className="guild-info">
                      <div className="guild-name" title={guild.name}>{guild.name}</div>
                      <div className="guild-meta">
                        {guild.members !== undefined ? `${formatNumber(guild.members)} membres` : `ID ${guild.id}`}
                        {guild.owner ? <Badge tone="info">Propriétaire</Badge> : null}
                      </div>
                    </div>
                    <ChevronRight size={16} className="guild-card-chevron" aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          </>
        )}
      </section>

      {selectedGuild ? (
        <DiscordGuildPanel
          key={selectedGuild.id}
          integrationId={integration.id}
          guild={selectedGuild}
          botId={data.bot.id}
          onGuildLeft={onRefresh}
        />
      ) : null}

      <section className="card discord-commands">
        <SectionHeader
          title="Commandes slash"
          subtitle={
            commandsError
              ? 'Lecture impossible'
              : commands
                ? `${commands.length} ${commands.length > 1 ? 'commandes globales enregistrées' : 'commande globale enregistrée'} sur l’application`
                : 'Chargement des commandes…'
          }
          icon={<Terminal size={17} />}
          actions={
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void loadCommands()} disabled={commandsLoading}>
              {commandsLoading ? <Spinner size={14} /> : <RefreshCw size={14} />} Actualiser
            </button>
          }
        />
        <form className="dg-create" onSubmit={createCommand}>
          <div className="form-field dg-grow">
            <div className="field-label">Nom de la commande</div>
            <div className="dg-prefix-input">
              <span aria-hidden="true">/</span>
              <input
                className="input mono-input"
                type="text"
                maxLength={32}
                value={commandForm.name}
                placeholder="stats"
                aria-label="Nom de la commande"
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => {
                  setCommandForm({ ...commandForm, name: event.target.value.toLowerCase() });
                  setCommandFieldError('');
                }}
              />
            </div>
          </div>
          <div className="form-field dg-grow">
            <div className="field-label">Description</div>
            <input
              className="input"
              type="text"
              maxLength={100}
              value={commandForm.description}
              placeholder="Affiche les statistiques du serveur"
              aria-label="Description de la commande"
              autoComplete="off"
              onChange={(event) => {
                setCommandForm({ ...commandForm, description: event.target.value });
                setCommandFieldError('');
              }}
            />
          </div>
          <button
            type="submit"
            className="btn btn-primary btn-sm dg-submit"
            disabled={commandBusy === 'create' || !commandForm.name.trim() || !commandForm.description.trim()}
          >
            {commandBusy === 'create' ? <Spinner size={14} /> : <Plus size={14} />} Créer
          </button>
        </form>
        {commandFieldError ? <div className="field-error dg-form-error">{commandFieldError}</div> : null}

        {commandsError ? (
          <InlineNotice
            tone="danger"
            title="Lecture impossible"
            action={<button type="button" className="btn btn-secondary btn-sm" onClick={() => void loadCommands()}>Réessayer</button>}
          >
            {commandsError}
          </InlineNotice>
        ) : commandsLoading && commands === null ? (
          <div className="dg-loading"><Spinner size={18} /><span>Lecture des commandes…</span></div>
        ) : commands && commands.length === 0 ? (
          <div className="dg-empty">Aucune commande slash. Créez-en une ci-dessus : elle sera disponible sur tous les serveurs du bot.</div>
        ) : (
          <ul className="dg-list">
            {(commands ?? []).map((command) => {
              const editing = editingCommand?.id === command.id;
              const saving = commandBusy === `edit:${command.id}`;
              const removing = commandBusy === `delete:${command.id}`;
              return (
                <li key={command.id} className="dg-row">
                  <span className="dg-row-icon"><Terminal size={14} /></span>
                  <div className="dg-row-main dg-command-main">
                    {editing && editingCommand ? (
                      <>
                        <div className="dg-prefix-input dg-command-edit-name">
                          <span aria-hidden="true">/</span>
                          <input
                            className="input mono-input"
                            type="text"
                            maxLength={32}
                            value={editingCommand.name}
                            onChange={(event) => setEditingCommand({ id: command.id, name: event.target.value.toLowerCase(), description: editingCommand.description })}
                            aria-label={`Nouveau nom pour /${command.name}`}
                            autoFocus
                          />
                        </div>
                        <input
                          className="input dg-command-edit"
                          type="text"
                          maxLength={100}
                          value={editingCommand.description}
                          onChange={(event) => setEditingCommand({ id: command.id, name: editingCommand.name, description: event.target.value })}
                          aria-label={`Nouvelle description pour /${command.name}`}
                        />
                        <button
                          type="button"
                          className="table-action-btn is-restart"
                          title="Enregistrer la description"
                          aria-label="Enregistrer la description"
                          disabled={Boolean(commandBusy)}
                          onClick={() => void saveCommandEdit(command)}
                        >
                          {saving ? <Spinner size={13} /> : <Check size={14} />}
                        </button>
                        <button
                          type="button"
                          className="table-action-btn"
                          title="Annuler"
                          aria-label="Annuler la modification"
                          disabled={Boolean(commandBusy)}
                          onClick={() => setEditingCommand(null)}
                        >
                          <X size={14} />
                        </button>
                      </>
                    ) : (
                      <>
                        <span className="cmd-name mono">/{command.name}</span>
                        <span className="dg-row-sub cmd-desc">{command.description || 'Sans description'}</span>
                        {command.optionsCount > 0 ? <Badge tone="neutral">{command.optionsCount} {command.optionsCount > 1 ? 'options' : 'option'}</Badge> : null}
                        <div className="dg-row-actions">
                          <button
                            type="button"
                            className="table-action-btn"
                            title="Modifier le nom ou la description"
                            aria-label={`Modifier la commande ${command.name}`}
                            disabled={Boolean(commandBusy)}
                            onClick={() => setEditingCommand({ id: command.id, name: command.name, description: command.description })}
                          >
                            <Pencil size={14} />
                          </button>
                          <button
                            type="button"
                            className="table-action-btn is-force"
                            title="Supprimer la commande"
                            aria-label={`Supprimer la commande ${command.name}`}
                            disabled={Boolean(commandBusy)}
                            onClick={() => void deleteCommand(command)}
                          >
                            {removing ? <Spinner size={14} /> : <Trash2 size={14} />}
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <p className="dg-footnote">Les commandes globales peuvent mettre jusqu’à une heure avant d’apparaître dans Discord.</p>
      </section>

      <section className="card discord-profile">
        <SectionHeader title="Profil du bot" subtitle="Nom affiché par le compte du bot dans Discord" icon={<Bot size={17} />} />
        <form className="dg-create" onSubmit={renameBot}>
          <div className="form-field dg-grow">
            <div className="field-label">Nom du bot</div>
            <input
              className="input"
              type="text"
              maxLength={32}
              value={botName}
              aria-label="Nom du bot"
              autoComplete="off"
              onChange={(event) => {
                setBotName(event.target.value);
                setNameError('');
              }}
            />
          </div>
          <button
            type="submit"
            className="btn btn-primary btn-sm dg-submit"
            disabled={renaming || botName.trim() === data.bot.username || botName.trim().length < 2}
          >
            {renaming ? <Spinner size={14} /> : <Pencil size={14} />} Renommer
          </button>
        </form>
        {nameError ? <div className="field-error dg-form-error">{nameError}</div> : null}
        <div className="dg-profile-grid">
          <div>
            <span>Identifiant de l’application</span>
            <strong className="mono">{data.bot.id}</strong>
          </div>
          <div>
            <span>Nom actuel</span>
            <strong>@{data.bot.username}</strong>
          </div>
          <div>
            <span>Statut en ligne</span>
            <strong>Non modifiable par l’API REST</strong>
          </div>
        </div>
        <p className="dg-footnote">
          Le statut en ligne, l’activité « Joue à… » et la présence vocale passent par la passerelle temps réel de Discord (WebSocket). L’API REST utilisée ici ne
          permet pas de les modifier. Discord limite aussi les changements de nom à deux par heure.
        </p>
      </section>

      <div className="detail-note">
        <ShieldCheck size={15} />
        <p>
          InfraManager utilise l’API REST Discord avec le jeton du bot pour lire les serveurs et piloter les salons (y compris la limite d’utilisateurs et les
          permissions des salons vocaux), les messages, les rôles, les membres (dont le déplacement entre salons vocaux), les invitations, les commandes et le
          profil. Chaque action est inscrite dans le journal d’activité, et dans le journal d’audit Discord quand l’action le permet. Le jeton reste chiffré
          localement et n’est jamais affiché.
        </p>
      </div>
    </div>
  );
}
