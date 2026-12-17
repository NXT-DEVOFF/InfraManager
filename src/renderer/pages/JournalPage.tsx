import { useMemo, useState } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, ScrollText, Search, Trash2, X } from 'lucide-react';
import type { ActivityEntry, ActivityLevel } from '../../shared/types';
import { formatDateTime, formatTime } from '../lib/format';
import { KIND_META } from '../catalog';
import { EmptyBlock, KindIcon } from '../components/ui';

interface JournalPageProps {
  activity: ActivityEntry[];
  onClear: () => void;
  onOpenIntegration: (integrationId: string) => void;
}

type FilterValue = 'all' | ActivityLevel;

const FILTERS: { value: FilterValue; label: string }[] = [
  { value: 'all', label: 'Tout' },
  { value: 'success', label: 'Succès' },
  { value: 'info', label: 'Informations' },
  { value: 'warning', label: 'Avertissements' },
  { value: 'error', label: 'Erreurs' },
];

function LevelIcon({ level }: { level: ActivityLevel }) {
  if (level === 'success') return <CheckCircle2 size={17} />;
  if (level === 'error') return <AlertCircle size={17} />;
  if (level === 'warning') return <AlertTriangle size={17} />;
  return <Info size={17} />;
}

function dayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function dayLabel(date: Date): string {
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (dayKey(date) === dayKey(today)) return 'Aujourd’hui';
  if (dayKey(date) === dayKey(yesterday)) return 'Hier';
  const sameYear = date.getFullYear() === today.getFullYear();
  const label = date.toLocaleDateString('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: sameYear ? undefined : 'numeric',
  });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export function JournalPage({ activity, onClear, onOpenIntegration }: JournalPageProps) {
  const [filter, setFilter] = useState<FilterValue>('all');
  const [query, setQuery] = useState('');

  const counts = useMemo(() => {
    const base: Record<FilterValue, number> = { all: activity.length, success: 0, info: 0, warning: 0, error: 0 };
    for (const entry of activity) base[entry.level] += 1;
    return base;
  }, [activity]);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return activity.filter((entry) => {
      if (filter !== 'all' && entry.level !== filter) return false;
      if (!term) return true;
      return `${entry.message} ${entry.detail ?? ''} ${entry.integrationName ?? ''}`.toLowerCase().includes(term);
    });
  }, [activity, filter, query]);

  const groups = useMemo(() => {
    const grouped: { key: string; label: string; items: ActivityEntry[] }[] = [];
    const byKey = new Map<string, { key: string; label: string; items: ActivityEntry[] }>();
    for (const entry of filtered) {
      const date = new Date(entry.ts);
      const key = dayKey(date);
      let group = byKey.get(key);
      if (!group) {
        group = { key, label: dayLabel(date), items: [] };
        byKey.set(key, group);
        grouped.push(group);
      }
      group.items.push(entry);
    }
    return grouped;
  }, [filtered]);

  return (
    <div className="page journal-page">
      <div className="page-hero">
        <div>
          <div className="page-eyebrow">Traçabilité</div>
          <h1>Journal d’activité</h1>
          <p>Retrouvez les actions de pilotage, les connexions et les incidents récents.</p>
        </div>
        <div className="hero-actions">
          <button type="button" className="btn btn-ghost btn-danger-ghost" onClick={onClear} disabled={activity.length === 0}>
            <Trash2 size={15} /> Effacer le journal
          </button>
        </div>
      </div>

      <div className="journal-toolbar card">
        <div className="filter-tabs" role="tablist" aria-label="Filtrer par type d’événement">
          {FILTERS.map((item) => (
            <button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={filter === item.value}
              className={`filter-tab ${filter === item.value ? 'active' : ''}`}
              onClick={() => setFilter(item.value)}
            >
              {item.label}
              <span className="filter-tab-count">{counts[item.value]}</span>
            </button>
          ))}
        </div>
        <div className="search-field journal-search">
          <Search size={15} className="search-field-icon" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Rechercher un événement…"
            aria-label="Rechercher dans le journal"
          />
          {query ? (
            <button type="button" className="search-clear" onClick={() => setQuery('')} aria-label="Effacer la recherche">
              <X size={14} />
            </button>
          ) : null}
        </div>
      </div>

      {activity.length === 0 ? (
        <div className="card">
          <EmptyBlock
            icon={<ScrollText size={24} />}
            title="Aucune activité enregistrée"
            text="Les intégrations ajoutées, les actions de pilotage et les erreurs de connexion apparaîtront ici automatiquement."
          />
        </div>
      ) : filtered.length === 0 ? (
        <div className="card">
          <EmptyBlock
            icon={<Search size={22} />}
            title="Aucun événement ne correspond"
            text="Modifiez le filtre ou la recherche pour afficher d’autres entrées du journal."
            action={
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setFilter('all');
                  setQuery('');
                }}
              >
                Réinitialiser les filtres
              </button>
            }
          />
        </div>
      ) : (
        <div className="journal-groups">
          {groups.map((group) => (
            <section key={group.key} className="journal-group">
              <div className="journal-day">
                <span>{group.label}</span>
                <span className="journal-day-count">{group.items.length}</span>
              </div>
              <div className="card journal-list">
                {group.items.map((entry) => {
                  const meta = entry.kind ? KIND_META[entry.kind] : null;
                  return (
                    <article key={entry.id} className="journal-row">
                      <span className={`activity-icon tone-${entry.level}`}><LevelIcon level={entry.level} /></span>
                      <div className="journal-row-main">
                        <div className="journal-row-message">{entry.message}</div>
                        {entry.detail ? <div className="journal-row-detail">{entry.detail}</div> : null}
                        {entry.integrationName ? (
                          <div className="journal-row-integration">
                            {entry.kind && meta ? <KindIcon kind={entry.kind} size="sm" /> : null}
                            {entry.integrationId ? (
                              <button type="button" className="link-btn" onClick={() => onOpenIntegration(entry.integrationId!)}>
                                {entry.integrationName}
                              </button>
                            ) : (
                              <span>{entry.integrationName}</span>
                            )}
                          </div>
                        ) : null}
                      </div>
                      <time className="journal-row-time" dateTime={entry.ts} title={formatDateTime(entry.ts)}>
                        {formatTime(entry.ts)}
                      </time>
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
