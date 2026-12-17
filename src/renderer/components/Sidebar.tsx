import { memo } from 'react';
import { LayoutDashboard, Network, Rocket, ScrollText, Settings, ShieldCheck } from 'lucide-react';
import { CATEGORY_LIST, type CategoryId } from '../catalog';
import type { View } from '../lib/navigation';
import { BrandMark } from './BrandMark';

interface SidebarProps {
  view: View;
  counts: Record<CategoryId, number>;
  totalIntegrations: number;
  onlineCount: number;
  offlineCount: number;
  version: string;
  onNavigate: (view: View) => void;
}

export const Sidebar = memo(function Sidebar({ view, counts, totalIntegrations, onlineCount, offlineCount, version, onNavigate }: SidebarProps) {
  const isDashboard = view.name === 'dashboard';
  const isDeploy = view.name === 'deploy';
  const isTools = view.name === 'tools';
  const isJournal = view.name === 'journal';
  const isSettings = view.name === 'settings';

  return (
    <aside className="sidebar">
      <div className="sidebar-brand">
        <BrandMark size={38} />
        <div>
          <div className="brand-name">InfraManager</div>
          <div className="brand-tagline">Console d’infrastructure</div>
        </div>
      </div>

      <nav className="sidebar-nav" aria-label="Navigation principale">
        <div className="nav-section-label">Pilotage</div>
        <button
          type="button"
          className={`nav-item ${isDashboard ? 'active' : ''}`}
          onClick={() => onNavigate({ name: 'dashboard' })}
          aria-current={isDashboard ? 'page' : undefined}
        >
          <LayoutDashboard size={18} />
          <span>Vue d’ensemble</span>
        </button>
        <button
          type="button"
          className={`nav-item ${isDeploy ? 'active' : ''}`}
          onClick={() => onNavigate({ name: 'deploy' })}
          aria-current={isDeploy ? 'page' : undefined}
        >
          <Rocket size={18} />
          <span>Déploiement</span>
        </button>
        <button
          type="button"
          className={`nav-item ${isJournal ? 'active' : ''}`}
          onClick={() => onNavigate({ name: 'journal' })}
          aria-current={isJournal ? 'page' : undefined}
        >
          <ScrollText size={18} />
          <span>Journal d’activité</span>
        </button>

        <div className="nav-section-label nav-section-spaced">Outils</div>
        <button
          type="button"
          className={`nav-item ${isTools ? 'active' : ''}`}
          onClick={() => onNavigate({ name: 'tools' })}
          aria-current={isTools ? 'page' : undefined}
        >
          <Network size={18} />
          <span>Diagnostic réseau</span>
        </button>

        <div className="nav-section-label nav-section-spaced">Services</div>
        {CATEGORY_LIST.map((category) => {
          const Icon = category.icon;
          const active = view.name === 'category' && view.categoryId === category.id;
          const count = counts[category.id] ?? 0;
          return (
            <button
              key={category.id}
              type="button"
              className={`nav-item ${active ? 'active' : ''}`}
              onClick={() => onNavigate({ name: 'category', categoryId: category.id })}
              aria-current={active ? 'page' : undefined}
            >
              <Icon size={18} />
              <span>{category.navLabel}</span>
              {count > 0 ? <span className="nav-count">{count}</span> : null}
            </button>
          );
        })}
      </nav>

      <div className="sidebar-bottom">
        <div className="vault-card">
          <div className="vault-card-head">
            <span className="vault-card-icon">
              <ShieldCheck size={16} />
            </span>
            <span className="vault-card-title">Coffre local</span>
            <span className={`vault-led ${offlineCount > 0 ? 'vault-led-warn' : totalIntegrations > 0 ? 'vault-led-ok' : ''}`} />
          </div>
          <p className="vault-card-text">
            {totalIntegrations === 0
              ? 'Vos clés et mots de passe resteront chiffrés sur ce PC.'
              : offlineCount > 0
                ? `${onlineCount} service(s) en ligne, ${offlineCount} à vérifier.`
                : totalIntegrations === 1
                  ? '1 intégration en ligne. Identifiants chiffrés.'
                  : `${totalIntegrations} intégrations en ligne. Identifiants chiffrés.`}
          </p>
        </div>

        <button
          type="button"
          className={`nav-item ${isSettings ? 'active' : ''}`}
          onClick={() => onNavigate({ name: 'settings' })}
          aria-current={isSettings ? 'page' : undefined}
        >
          <Settings size={18} />
          <span>Paramètres</span>
        </button>
        <div className="sidebar-version">InfraManager v{version}</div>
        <div className="sidebar-copyright">© 2026 Dev by Nexou</div>
      </div>
    </aside>
  );
});
