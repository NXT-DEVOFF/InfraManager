import { memo } from 'react';
import { ChevronRight, Plus, RefreshCw } from 'lucide-react';
import { Spinner } from './ui';
import { formatTime } from '../lib/format';

interface TopbarProps {
  crumbs: { label: string; onClick?: () => void }[];
  lastSync: string | null;
  refreshing: boolean;
  onRefresh: () => void;
  onAdd: () => void;
}

export const Topbar = memo(function Topbar({ crumbs, lastSync, refreshing, onRefresh, onAdd }: TopbarProps) {
  return (
    <header className="topbar">
      <div className="topbar-left">
        <nav className="breadcrumbs" aria-label="Fil d’Ariane">
          {crumbs.map((crumb, index) => (
            <span key={`${crumb.label}-${index}`} className="crumb-wrap">
              {index > 0 ? <ChevronRight size={13} className="crumb-sep" aria-hidden="true" /> : null}
              {crumb.onClick ? (
                <button type="button" className="crumb crumb-link" onClick={crumb.onClick}>
                  {crumb.label}
                </button>
              ) : (
                <span className={`crumb ${index === crumbs.length - 1 ? 'crumb-current' : ''}`}>{crumb.label}</span>
              )}
            </span>
          ))}
        </nav>
      </div>

      <div className="topbar-right">
        <div className="sync-state" title={lastSync ? `Dernière synchronisation : ${new Date(lastSync).toLocaleString('fr-FR')}` : 'Aucune synchronisation'}>
          {refreshing ? <Spinner size={13} /> : <span className="sync-dot" />}
          <span>{refreshing ? 'Synchronisation…' : lastSync ? `Synchronisé à ${formatTime(lastSync)}` : 'Prêt'}</span>
        </div>
        <button
          type="button"
          className="icon-btn topbar-refresh"
          onClick={onRefresh}
          disabled={refreshing}
          aria-label="Actualiser toute l’infrastructure"
          title="Actualiser toute l’infrastructure"
        >
          <RefreshCw size={16} className={refreshing ? 'spin' : ''} />
        </button>
        <button type="button" className="btn btn-primary btn-sm topbar-add" onClick={onAdd}>
          <Plus size={16} />
          Ajouter
        </button>
      </div>
    </header>
  );
});
