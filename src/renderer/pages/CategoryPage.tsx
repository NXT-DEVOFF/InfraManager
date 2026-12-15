import { useMemo, useState } from 'react';
import { ArrowRight, Plus, Search, X } from 'lucide-react';
import type { IntegrationKind, IntegrationPublic, Snapshot } from '../../shared/types';
import { KIND_LIST, KIND_META, kindStyle, type CategoryMeta } from '../catalog';
import { IntegrationCard } from '../components/IntegrationCard';
import { KindIcon } from '../components/ui';

interface CategoryPageProps {
  category: CategoryMeta;
  integrations: IntegrationPublic[];
  snapshots: Record<string, Snapshot>;
  refreshing: boolean;
  onOpenIntegration: (id: string) => void;
  onAdd: (kind: IntegrationKind) => void;
  onEdit: (integration: IntegrationPublic) => void;
  onDelete: (integration: IntegrationPublic) => void;
}

export function CategoryPage({
  category,
  integrations,
  snapshots,
  refreshing,
  onOpenIntegration,
  onAdd,
  onEdit,
  onDelete,
}: CategoryPageProps) {
  const [query, setQuery] = useState('');
  const CategoryIcon = category.icon;
  const kinds = useMemo(() => KIND_LIST.filter((meta) => category.kinds.includes(meta.kind)), [category]);

  const categoryIntegrations = useMemo(() => {
    const order = new Map(KIND_LIST.map((meta, index) => [meta.kind, index]));
    return integrations
      .filter((integration) => category.kinds.includes(integration.kind))
      .sort((a, b) => (order.get(a.kind) ?? 99) - (order.get(b.kind) ?? 99) || a.name.localeCompare(b.name, 'fr'));
  }, [integrations, category]);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return categoryIntegrations;
    return categoryIntegrations.filter((integration) => {
      const meta = KIND_META[integration.kind];
      const configText = Object.values(integration.config).map((value) => String(value)).join(' ');
      return `${integration.name} ${integration.description} ${meta.label} ${integration.tags.join(' ')} ${configText}`.toLowerCase().includes(term);
    });
  }, [categoryIntegrations, query]);

  const primaryKind = kinds.length === 1 ? kinds[0] : null;

  return (
    <div className="page category-page" style={kindStyle(category.color)}>
      <div className="page-hero">
        <div className="page-hero-title">
          <span className="page-title-icon"><CategoryIcon size={24} /></span>
          <div>
            <div className="page-eyebrow">Infrastructure · {category.label}</div>
            <h1>{category.label}</h1>
            <p>{category.description}</p>
          </div>
        </div>
        <div className="hero-actions">
          {primaryKind ? (
            <button type="button" className="btn btn-primary" onClick={() => onAdd(primaryKind.kind)}>
              <Plus size={16} /> Ajouter {primaryKind.shortLabel === 'Supervision HTTP' ? 'une supervision' : primaryKind.shortLabel === 'VPS & SSH' ? 'un accès SSH' : primaryKind.shortLabel}
            </button>
          ) : (
            kinds.map((meta) => (
              <button key={meta.kind} type="button" className="btn btn-secondary" style={kindStyle(meta.color)} onClick={() => onAdd(meta.kind)}>
                <Plus size={15} /> {meta.shortLabel}
              </button>
            ))
          )}
        </div>
      </div>

      {categoryIntegrations.length === 0 ? (
        <div className="category-empty">
          <div className="category-empty-head">
            <span className="category-empty-icon"><CategoryIcon size={30} /></span>
            <h2>{category.kinds.length > 1 ? 'Connectez votre premier panneau de jeux' : `Aucun service ${category.label} pour le moment`}</h2>
            <p>
              {category.kinds.length > 1
                ? 'InfraManager prend en charge Pterodactyl, Calagopus et FeatherPanel. Choisissez votre panneau pour commencer.'
                : category.description}
            </p>
          </div>
          <div className={`category-kind-cards ${kinds.length === 1 ? 'single' : ''}`}>
            {kinds.map((meta) => (
              <article key={meta.kind} className="category-kind-card" style={kindStyle(meta.color)}>
                <div className="category-kind-head">
                  <KindIcon kind={meta.kind} size="lg" />
                  <div>
                    <h3>{meta.label}</h3>
                    <p>{meta.description}</p>
                  </div>
                </div>
                <ol className="category-kind-steps">
                  {meta.guideSteps.slice(0, 3).map((step, index) => (
                    <li key={index}>
                      <span>{index + 1}</span>
                      <p>{step}</p>
                    </li>
                  ))}
                </ol>
                <button type="button" className="btn btn-primary btn-sm category-kind-btn" onClick={() => onAdd(meta.kind)}>
                  <Plus size={15} /> Configurer {meta.label}
                </button>
              </article>
            ))}
          </div>
        </div>
      ) : (
        <>
          <div className="list-toolbar">
            <div className="list-toolbar-info">
              <strong>{categoryIntegrations.length === 1 ? '1 intégration' : `${categoryIntegrations.length} intégrations`}</strong>
              <span>dans cette catégorie</span>
            </div>
            {categoryIntegrations.length > 2 ? (
              <div className="search-field">
                <Search size={15} className="search-field-icon" />
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Rechercher…"
                  aria-label={`Rechercher dans ${category.label}`}
                />
                {query ? (
                  <button type="button" className="search-clear" onClick={() => setQuery('')} aria-label="Effacer la recherche">
                    <X size={14} />
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>

          {filtered.length === 0 ? (
            <div className="card empty-inline">
              <Search size={20} />
              <div>
                <strong>Aucun résultat pour « {query} »</strong>
                <span>Essayez un autre nom, un type ou une adresse.</span>
              </div>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setQuery('')}>Effacer</button>
            </div>
          ) : (
            <div className="integration-grid">
              {filtered.map((integration) => (
                <IntegrationCard
                  key={integration.id}
                  integration={integration}
                  snapshot={snapshots[integration.id]}
                  refreshing={refreshing && !snapshots[integration.id]}
                  onOpen={() => onOpenIntegration(integration.id)}
                  onEdit={() => onEdit(integration)}
                  onDelete={() => onDelete(integration)}
                />
              ))}
              {primaryKind && !query ? (
                <button type="button" className="add-tile" onClick={() => onAdd(primaryKind.kind)}>
                  <span className="add-tile-icon"><Plus size={22} /></span>
                  <span className="add-tile-title">Ajouter {primaryKind.label}</span>
                  <span className="add-tile-text">Connectez un autre service {category.label.toLowerCase()} à votre console.</span>
                  <span className="add-tile-link">Configurer <ArrowRight size={14} /></span>
                </button>
              ) : null}
            </div>
          )}
        </>
      )}
    </div>
  );
}
