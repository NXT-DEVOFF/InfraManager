import { useMemo, useState } from 'react';
import { Bot, Copy, ShieldCheck, UserPlus, Users } from 'lucide-react';
import type { DiscordBotData } from '../../../shared/types';
import { Badge, EmptyBlock, SectionHeader, StatCard } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { formatNumber, initials, pluralize } from '../../lib/format';
import type { DetailProps } from './types';

export function DiscordBotDetail({ integration, data }: DetailProps<DiscordBotData>) {
  const pushToast = useToast();
  const [avatarFailed, setAvatarFailed] = useState(false);

  const totalMembers = useMemo(
    () => data.guilds.reduce((sum, guild) => sum + (guild.members ?? 0), 0),
    [data.guilds],
  );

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
          <div className="guild-grid">
            {data.guilds.map((guild) => (
              <article key={guild.id} className="guild-card">
                {guild.iconUrl ? (
                  <img src={guild.iconUrl} alt="" className="guild-icon" loading="lazy" />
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
              </article>
            ))}
          </div>
        )}
      </section>

      <div className="detail-note">
        <ShieldCheck size={15} />
        <p>
          InfraManager vérifie l’identité du bot et la liste de ses serveurs via l’API REST de Discord. Le jeton reste chiffré localement et n’est jamais
          affiché. Les statuts de présence en direct ne sont pas exposés par cette API.
        </p>
      </div>
    </div>
  );
}
