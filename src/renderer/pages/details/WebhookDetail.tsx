import { useState, type FormEvent } from 'react';
import { Copy, Hash, MessageSquare, Send, Server, ShieldCheck, Webhook } from 'lucide-react';
import type { DiscordWebhookData } from '../../../shared/types';
import { InlineNotice, SectionHeader } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { Spinner } from '../../components/ui';
import { formatTime } from '../../lib/format';
import type { DetailProps } from './types';

const DEFAULT_MESSAGE = '✅ Test de connexion depuis InfraManager — le webhook fonctionne correctement.';
const MAX_LENGTH = 1900;

export function WebhookDetail({ integration, data, onRefreshLater }: DetailProps<DiscordWebhookData>) {
  const pushToast = useToast();
  const [message, setMessage] = useState(DEFAULT_MESSAGE);
  const [sending, setSending] = useState(false);
  const [lastSentAt, setLastSentAt] = useState<string | null>(null);
  const [error, setError] = useState('');

  const sendMessage = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const content = message.trim();
    if (!content || sending) return;
    setSending(true);
    setError('');
    try {
      const response = await window.infra.action({
        integrationId: integration.id,
        action: 'webhook.send',
        params: { content },
      });
      setLastSentAt(new Date().toISOString());
      pushToast('success', 'Message envoyé', response.message);
      onRefreshLater();
    } catch (sendError) {
      const text = sendError instanceof Error ? sendError.message : 'Discord n’a pas accepté le message.';
      setError(text);
      pushToast('error', 'Envoi impossible', text);
    } finally {
      setSending(false);
    }
  };

  const copy = async (value: string | undefined, label: string) => {
    if (!value) return;
    try {
      await window.infra.copyText(value);
      pushToast('success', `${label} copié`, value);
    } catch (copyError) {
      pushToast('error', 'Copie impossible', copyError instanceof Error ? copyError.message : 'Le presse-papiers n’a pas pu être mis à jour.');
    }
  };

  return (
    <div className="detail-stack">
      <section className="webhook-hero">
        <div className="webhook-hero-main">
          {data.avatarUrl ? (
            <img src={data.avatarUrl} alt="" className="webhook-hero-avatar" />
          ) : (
            <span className="webhook-hero-avatar webhook-hero-avatar-fallback"><Webhook size={26} /></span>
          )}
          <div>
            <div className="discord-hero-eyebrow">Webhook Discord · {integration.name}</div>
            <h2>{data.name}</h2>
            <div className="webhook-hero-tags">
              <span className="webhook-tag"><Hash size={13} /> Salon <code>{data.channelId ?? 'inconnu'}</code></span>
              {data.guildId ? <span className="webhook-tag"><Server size={13} /> Serveur <code>{data.guildId}</code></span> : null}
              <span className="webhook-tag"><ShieldCheck size={13} /> URL chiffrée localement</span>
            </div>
          </div>
        </div>
      </section>

      <div className="webhook-grid">
        <section className="card webhook-composer">
          <SectionHeader
            title="Envoyer un message"
            subtitle="Testez votre webhook ou publiez une notification dans le salon associé."
            icon={<MessageSquare size={17} />}
          />
          <form onSubmit={sendMessage} className="composer-form">
            <label className="field-label" htmlFor="webhook-message">Contenu du message</label>
            <textarea
              id="webhook-message"
              className="input textarea composer-textarea"
              rows={6}
              value={message}
              maxLength={MAX_LENGTH}
              onChange={(event) => {
                setMessage(event.target.value);
                setError('');
              }}
              placeholder="Écrivez votre message Discord…"
            />
            <div className="composer-counter">
              <span>Les mentions @everyone et @here sont désactivées pour éviter les pings involontaires.</span>
              <span className={message.length > MAX_LENGTH - 100 ? 'counter-warn' : ''}>{message.length}/{MAX_LENGTH}</span>
            </div>
            {error ? (
              <InlineNotice tone="danger" title="Le message n’a pas été envoyé">
                {error}
              </InlineNotice>
            ) : null}
            <div className="composer-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setMessage(DEFAULT_MESSAGE)} disabled={sending || message === DEFAULT_MESSAGE}>
                Réinitialiser le test
              </button>
              <button type="submit" className="btn btn-primary" disabled={sending || !message.trim()}>
                {sending ? <Spinner size={15} /> : <Send size={15} />}
                {sending ? 'Envoi en cours…' : 'Envoyer le message'}
              </button>
            </div>
            {lastSentAt ? <div className="composer-last-sent">Dernier message envoyé avec succès à {formatTime(lastSentAt)}.</div> : null}
          </form>
        </section>

        <aside className="webhook-side">
          <section className="card webhook-info-card">
            <SectionHeader title="Détails du webhook" subtitle="Informations renvoyées par Discord." icon={<Webhook size={17} />} />
            <dl className="info-list">
              <div className="info-row">
                <dt>Nom</dt>
                <dd>{data.name}</dd>
              </div>
              <div className="info-row">
                <dt>Identifiant</dt>
                <dd className="info-dd-actions">
                  <code>{data.id || '—'}</code>
                  {data.id ? (
                    <button type="button" className="icon-btn icon-btn-sm" onClick={() => void copy(data.id, 'Identifiant')} aria-label="Copier l’identifiant du webhook" title="Copier">
                      <Copy size={14} />
                    </button>
                  ) : null}
                </dd>
              </div>
              <div className="info-row">
                <dt>Canal (ID)</dt>
                <dd className="info-dd-actions">
                  <code>{data.channelId ?? '—'}</code>
                  {data.channelId ? (
                    <button type="button" className="icon-btn icon-btn-sm" onClick={() => void copy(data.channelId, 'Identifiant du salon')} aria-label="Copier l’identifiant du salon" title="Copier">
                      <Copy size={14} />
                    </button>
                  ) : null}
                </dd>
              </div>
              <div className="info-row">
                <dt>Serveur (ID)</dt>
                <dd className="info-dd-actions">
                  <code>{data.guildId ?? '—'}</code>
                  {data.guildId ? (
                    <button type="button" className="icon-btn icon-btn-sm" onClick={() => void copy(data.guildId, 'Identifiant du serveur')} aria-label="Copier l’identifiant du serveur" title="Copier">
                      <Copy size={14} />
                    </button>
                  ) : null}
                </dd>
              </div>
              <div className="info-row">
                <dt>URL du webhook</dt>
                <dd><span className="secret-mask">••••••••••••••••••••••••</span></dd>
              </div>
            </dl>
          </section>

          <section className="card tip-card">
            <h3>À propos de ce canal</h3>
            <p>
              Chaque message envoyé ici apparaît dans le salon Discord associé au webhook, avec le nom et l’avatar configurés dans Discord.
            </p>
            <p>
              L’URL du webhook contient un secret d’écriture : elle est chiffrée dans le coffre local et n’est jamais journalisée ni renvoyée à l’interface.
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}
