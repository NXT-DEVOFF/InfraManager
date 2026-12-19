import { Component, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, LayoutDashboard, RefreshCw } from 'lucide-react';
import type {
  ActivityEntry,
  AppInfo,
  AppSettings,
  DeployKind,
  IntegrationKind,
  IntegrationPublic,
  Snapshot,
} from '../shared/types';
import { CATEGORY_META, KIND_META, type CategoryId } from './catalog';
import { lazyNamed } from './lib/lazy';
import type { View } from './lib/navigation';
import { BrandMark } from './components/BrandMark';
import { Sidebar } from './components/Sidebar';
import { Topbar } from './components/Topbar';
import { useConfirm } from './components/Confirm';
import { useToast } from './components/Toast';
import { Spinner } from './components/ui';
import { Dashboard } from './pages/Dashboard';
import { CategoryPage } from './pages/CategoryPage';

// Les écrans et fenêtres secondaires sont chargés à la demande pour accélérer le démarrage.
const IntegrationModal = lazyNamed(() => import('./components/IntegrationModal'), 'IntegrationModal');
const DeployModal = lazyNamed(() => import('./components/DeployModal'), 'DeployModal');
const DeployPage = lazyNamed(() => import('./pages/DeployPage'), 'DeployPage');
const ToolsPage = lazyNamed(() => import('./pages/ToolsPage'), 'ToolsPage');
const IntegrationPage = lazyNamed(() => import('./pages/IntegrationPage'), 'IntegrationPage');
const JournalPage = lazyNamed(() => import('./pages/JournalPage'), 'JournalPage');
const SettingsPage = lazyNamed(() => import('./pages/SettingsPage'), 'SettingsPage');

function PageFallback() {
  return (
    <div className="page page-fallback">
      <Spinner size={20} />
    </div>
  );
}

type ModalState =
  | { mode: 'add'; kind?: IntegrationKind; categoryFilter?: CategoryId }
  | { mode: 'edit'; integration: IntegrationPublic }
  | null;

class PageErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[InfraManager] Erreur d’affichage :', error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="page">
          <div className="not-found-card card">
            <span className="not-found-icon"><AlertTriangle size={26} /></span>
            <h2>Cet écran n’a pas pu s’afficher</h2>
            <p>Une erreur inattendue est survenue dans l’interface. Vos intégrations et vos données restent intactes.</p>
            <pre className="not-found-detail">{this.state.error.message}</pre>
            <div className="not-found-actions">
              <button type="button" className="btn btn-secondary" onClick={() => this.setState({ error: null })}>
                <RefreshCw size={15} /> Réessayer
              </button>
              <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
                Recharger l’interface
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

class ModalErrorBoundary extends Component<{ children: ReactNode; onClose: () => void }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[InfraManager] Erreur d’affichage d’une fenêtre :', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div
        className="modal-backdrop"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) this.props.onClose();
        }}
      >
        <div className="modal modal-sm" role="dialog" aria-modal="true" aria-label="Fenêtre indisponible">
          <div className="modal-body">
            <div className="empty-block">
              <h3>Cette fenêtre n’a pas pu s’afficher</h3>
              <p>Un fichier de l’application est manquant ou illisible. Vos intégrations et vos données restent intactes.</p>
              <pre className="not-found-detail">{this.state.error.message}</pre>
              <div className="empty-block-action">
                <button type="button" className="btn btn-primary btn-sm" onClick={this.props.onClose}>Fermer</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }
}

function viewKeyOf(view: View): string {
  if (view.name === 'category') return `category:${view.categoryId}`;
  if (view.name === 'integration') return `integration:${view.integrationId}`;
  return view.name;
}

function fallbackCategoryOf(kind: IntegrationKind): CategoryId {
  return KIND_META[kind].categoryId;
}

export function App() {
  const pushToast = useToast();
  const confirm = useConfirm();

  const [ready, setReady] = useState(false);
  const [bootError, setBootError] = useState('');
  const [integrations, setIntegrations] = useState<IntegrationPublic[]>([]);
  const [snapshots, setSnapshots] = useState<Record<string, Snapshot>>({});
  const [activity, setActivity] = useState<ActivityEntry[]>([]);
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [view, setView] = useState<View>({ name: 'dashboard' });
  const [history, setHistory] = useState<View[]>([]);
  const [modal, setModal] = useState<ModalState>(null);
  const [deployModal, setDeployModal] = useState<{ kind?: DeployKind; integrationId?: string } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshingIds, setRefreshingIds] = useState<Record<string, boolean>>({});
  const [lastSync, setLastSync] = useState<string | null>(null);

  const contentRef = useRef<HTMLElement | null>(null);
  const refreshInFlight = useRef(false);
  const refreshTimers = useRef<Map<string, number>>(new Map());
  const viewRef = useRef<View>(view);
  const historyRef = useRef<View[]>(history);
  viewRef.current = view;
  historyRef.current = history;

  const reloadActivity = useCallback(async () => {
    try {
      const entries = await window.infra.getActivity();
      setActivity(entries);
    } catch {
      // The activity feed is informational; keep the current list on failure.
    }
  }, []);

  const applySnapshots = useCallback((list: Snapshot[]) => {
    if (list.length === 0) return;
    setSnapshots((previous) => {
      const next = { ...previous };
      for (const snapshot of list) next[snapshot.integrationId] = snapshot;
      return next;
    });
  }, []);

  const refreshAll = useCallback(
    async (mode: 'initial' | 'manual' | 'auto' = 'manual') => {
      if (refreshInFlight.current) return;
      refreshInFlight.current = true;
      setRefreshing(true);
      try {
        const list = await window.infra.overviewAll();
        applySnapshots(list);
        setLastSync(new Date().toISOString());
        await reloadActivity();
      } catch (error) {
        if (mode === 'manual') {
          pushToast('error', 'Synchronisation impossible', error instanceof Error ? error.message : 'Veuillez réessayer dans un instant.');
        }
      } finally {
        refreshInFlight.current = false;
        setRefreshing(false);
      }
    },
    [applySnapshots, pushToast, reloadActivity],
  );

  const refreshOne = useCallback(
    async (integrationId: string, silent = false) => {
      setRefreshingIds((previous) => ({ ...previous, [integrationId]: true }));
      try {
        const snapshot = await window.infra.overview(integrationId);
        setSnapshots((previous) => ({ ...previous, [integrationId]: snapshot }));
        setLastSync(new Date().toISOString());
        await reloadActivity();
      } catch (error) {
        if (!silent) {
          pushToast('error', 'Actualisation impossible', error instanceof Error ? error.message : 'Veuillez réessayer dans un instant.');
        }
      } finally {
        setRefreshingIds((previous) => {
          if (!(integrationId in previous)) return previous;
          const next = { ...previous };
          delete next[integrationId];
          return next;
        });
      }
    },
    [pushToast, reloadActivity],
  );

  const scheduleRefresh = useCallback(
    (integrationId: string) => {
      const existing = refreshTimers.current.get(integrationId);
      if (existing) window.clearTimeout(existing);
      const timer = window.setTimeout(() => {
        refreshTimers.current.delete(integrationId);
        void refreshOne(integrationId, true);
      }, 1200);
      refreshTimers.current.set(integrationId, timer);
    },
    [refreshOne],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [info, list, loadedSettings, entries] = await Promise.all([
          window.infra.getAppInfo(),
          window.infra.listIntegrations(),
          window.infra.getSettings(),
          window.infra.getActivity(),
        ]);
        if (cancelled) return;
        setAppInfo(info);
        setIntegrations(list);
        setSettings(loadedSettings);
        setActivity(entries);
        setReady(true);
        if (list.length > 0) void refreshAll('initial');
      } catch (error) {
        if (cancelled) return;
        setBootError(error instanceof Error ? error.message : 'Le démarrage de l’application a échoué.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshAll]);

  useEffect(() => {
    const seconds = settings?.autoRefreshSeconds ?? 0;
    if (!ready || seconds <= 0) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refreshAll('auto');
    }, seconds * 1000);
    return () => window.clearInterval(timer);
  }, [ready, settings?.autoRefreshSeconds, refreshAll]);

  useEffect(() => {
    const timers = refreshTimers.current;
    return () => {
      for (const timer of timers.values()) window.clearTimeout(timer);
      timers.clear();
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    // Précharge les fenêtres d’ajout et de déploiement une fois l’interface affichée.
    const timer = window.setTimeout(() => {
      void import('./components/IntegrationModal').catch(() => undefined);
      void import('./components/DeployModal').catch(() => undefined);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [ready]);

  const currentKey = viewKeyOf(view);
  useEffect(() => {
    contentRef.current?.scrollTo({ top: 0 });
  }, [currentKey]);

  const onlineCount = useMemo(
    () => integrations.filter((integration) => snapshots[integration.id]?.ok && snapshots[integration.id]?.status === 'online').length,
    [integrations, snapshots],
  );
  const problemCount = useMemo(
    () =>
      integrations.filter((integration) => {
        const snapshot = snapshots[integration.id];
        return Boolean(snapshot && (!snapshot.ok || snapshot.status !== 'online'));
      }).length,
    [integrations, snapshots],
  );
  const counts = useMemo(() => {
    const result = Object.fromEntries(Object.keys(CATEGORY_META).map((key) => [key, 0])) as Record<CategoryId, number>;
    for (const integration of integrations) result[KIND_META[integration.kind].categoryId] += 1;
    return result;
  }, [integrations]);

  const navigateRoot = useCallback((next: View) => {
    setHistory([]);
    setView(next);
  }, []);

  const openIntegration = useCallback((integrationId: string) => {
    setHistory((previous) => [...previous, viewRef.current]);
    setView({ name: 'integration', integrationId });
  }, []);

  const openCategory = useCallback((categoryId: CategoryId) => {
    setHistory((previous) => [...previous, viewRef.current]);
    setView({ name: 'category', categoryId });
  }, []);

  const openAddFromList = useCallback((kind?: IntegrationKind) => {
    const current = viewRef.current;
    setModal({ mode: 'add', kind, categoryFilter: current.name === 'category' ? current.categoryId : undefined });
  }, []);

  const openEdit = useCallback((integration: IntegrationPublic) => {
    setModal({ mode: 'edit', integration });
  }, []);

  const openJournal = useCallback(() => {
    navigateRoot({ name: 'journal' });
  }, [navigateRoot]);

  const manualRefresh = useCallback(() => {
    void refreshAll('manual');
  }, [refreshAll]);

  const goBack = useCallback((fallback: View) => {
    const previous = historyRef.current;
    if (previous.length > 0) {
      setHistory(previous.slice(0, -1));
      setView(previous[previous.length - 1]);
    } else {
      setView(fallback);
    }
  }, []);

  const openAddModal = useCallback(() => {
    const current = viewRef.current;
    if (current.name === 'category') {
      setModal({ mode: 'add', categoryFilter: current.categoryId });
      return;
    }
    if (current.name === 'integration') {
      const integration = integrations.find((item) => item.id === current.integrationId);
      setModal({ mode: 'add', categoryFilter: integration ? fallbackCategoryOf(integration.kind) : undefined });
      return;
    }
    setModal({ mode: 'add' });
  }, [integrations]);

  const handleDelete = useCallback(
    async (integration: IntegrationPublic) => {
      const accepted = await confirm({
        title: `Supprimer « ${integration.name} » ?`,
        message:
          'L’intégration et ses identifiants chiffrés seront retirés de ce PC. Le service distant n’est pas modifié et reste accessible depuis son propre outil.',
        confirmLabel: 'Supprimer l’intégration',
        tone: 'danger',
      });
      if (!accepted) return;
      try {
        await window.infra.removeIntegration(integration.id);
        const pendingTimer = refreshTimers.current.get(integration.id);
        if (pendingTimer) {
          window.clearTimeout(pendingTimer);
          refreshTimers.current.delete(integration.id);
        }
        setIntegrations((previous) => previous.filter((item) => item.id !== integration.id));
        setSnapshots((previous) => {
          if (!(integration.id in previous)) return previous;
          const next = { ...previous };
          delete next[integration.id];
          return next;
        });
        const current = viewRef.current;
        if (current.name === 'integration' && current.integrationId === integration.id) {
          const previous = historyRef.current;
          if (previous.length > 0) {
            setHistory(previous.slice(0, -1));
            setView(previous[previous.length - 1]);
          } else {
            setView({ name: 'category', categoryId: fallbackCategoryOf(integration.kind) });
          }
        }
        setModal((currentModal) => (currentModal?.mode === 'edit' && currentModal.integration.id === integration.id ? null : currentModal));
        pushToast('success', 'Intégration supprimée', `« ${integration.name} » a été retirée de la console.`);
        void reloadActivity();
      } catch (error) {
        pushToast('error', 'Suppression impossible', error instanceof Error ? error.message : 'Veuillez réessayer dans un instant.');
      }
    },
    [confirm, pushToast, reloadActivity],
  );

  const handleSaved = useCallback(
    (saved: IntegrationPublic, created: boolean) => {
      setIntegrations((previous) => {
        const exists = previous.some((item) => item.id === saved.id);
        return exists ? previous.map((item) => (item.id === saved.id ? saved : item)) : [...previous, saved];
      });
      setModal(null);
      pushToast(
        'success',
        created ? 'Intégration ajoutée' : 'Intégration enregistrée',
        created ? `« ${saved.name} » est prête. La première vérification démarre.` : `Les modifications de « ${saved.name} » sont actives.`,
      );
      void reloadActivity();
      if (created) {
        setSnapshots((previous) => {
          if (!(saved.id in previous)) return previous;
          const next = { ...previous };
          delete next[saved.id];
          return next;
        });
        setHistory((previous) => [...previous, viewRef.current]);
        setView({ name: 'integration', integrationId: saved.id });
      }
      void refreshOne(saved.id, true);
    },
    [pushToast, refreshOne, reloadActivity],
  );

  const handleClearJournal = useCallback(async () => {
    const accepted = await confirm({
      title: 'Effacer tout le journal d’activité ?',
      message: 'Toutes les entrées enregistrées seront supprimées définitivement. Cette action ne touche pas vos intégrations.',
      confirmLabel: 'Effacer le journal',
      tone: 'danger',
    });
    if (!accepted) return;
    try {
      await window.infra.clearActivity();
      setActivity([]);
      pushToast('success', 'Journal effacé', 'Toutes les entrées d’activité ont été supprimées.');
    } catch (error) {
      pushToast('error', 'Effacement impossible', error instanceof Error ? error.message : 'Veuillez réessayer dans un instant.');
    }
  }, [confirm, pushToast]);

  const handleSaveSettings = useCallback(
    async (autoRefreshSeconds: number) => {
      const saved = await window.infra.saveSettings({ autoRefreshSeconds });
      setSettings(saved);
    },
    [],
  );

  const openDataDir = useCallback(async () => {
    try {
      await window.infra.openDataDir();
    } catch (error) {
      pushToast('error', 'Dossier inaccessible', error instanceof Error ? error.message : 'Impossible d’ouvrir le dossier de données.');
    }
  }, [pushToast]);

  const handleDeleteFromList = useCallback(
    (integration: IntegrationPublic) => {
      void handleDelete(integration);
    },
    [handleDelete],
  );

  const crumbs = useMemo(() => {
    const home = { label: 'Vue d’ensemble', onClick: () => navigateRoot({ name: 'dashboard' }) };
    if (view.name === 'dashboard') return [{ label: 'Vue d’ensemble' }];
    if (view.name === 'category') {
      return [home, { label: CATEGORY_META[view.categoryId].label }];
    }
    if (view.name === 'deploy') return [home, { label: 'Déploiement' }];
    if (view.name === 'tools') return [home, { label: 'Diagnostic réseau' }];
    if (view.name === 'journal') return [home, { label: 'Journal d’activité' }];
    if (view.name === 'settings') return [home, { label: 'Paramètres' }];
    const integration = integrations.find((item) => item.id === view.integrationId);
    if (!integration) return [home, { label: 'Intégration introuvable' }];
    const category = CATEGORY_META[fallbackCategoryOf(integration.kind)];
    return [
      home,
      { label: category.label, onClick: () => navigateRoot({ name: 'category', categoryId: category.id }) },
      { label: integration.name },
    ];
  }, [view, integrations, navigateRoot]);

  if (!ready) {
    return (
      <div className="app-boot">
        <div className="app-boot-card">
          <BrandMark size={64} />
          <h1>InfraManager</h1>
          {bootError ? (
            <>
              <p className="app-boot-error">Le démarrage a échoué : {bootError}</p>
              <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
                <RefreshCw size={15} /> Relancer l’application
              </button>
            </>
          ) : (
            <>
              <p>Ouverture de votre console d’infrastructure…</p>
              <Spinner size={20} />
            </>
          )}
        </div>
      </div>
    );
  }

  const activeIntegration = view.name === 'integration' ? integrations.find((item) => item.id === view.integrationId) : undefined;

  return (
    <div className="app-shell">
      <Sidebar
        view={view}
        counts={counts}
        totalIntegrations={integrations.length}
        onlineCount={onlineCount}
        offlineCount={problemCount}
        version={appInfo?.version ?? '1.0.1'}
        onNavigate={navigateRoot}
      />

      <div className="app-main">
        <Topbar
          crumbs={crumbs}
          lastSync={lastSync}
          refreshing={refreshing}
          onRefresh={manualRefresh}
          onAdd={openAddModal}
        />

        <main className="app-content" ref={contentRef}>
          <PageErrorBoundary key={currentKey}>
            <Suspense fallback={<PageFallback />}>
            {view.name === 'dashboard' ? (
              <Dashboard
                integrations={integrations}
                snapshots={snapshots}
                loading={!ready}
                refreshing={refreshing}
                activity={activity}
                onOpenIntegration={openIntegration}
                onOpenCategory={openCategory}
                onAdd={openAddFromList}
                onEdit={openEdit}
                onDelete={handleDeleteFromList}
                onOpenJournal={openJournal}
              />
            ) : view.name === 'category' ? (
              <CategoryPage
                category={CATEGORY_META[view.categoryId]}
                integrations={integrations}
                snapshots={snapshots}
                refreshing={refreshing}
                onOpenIntegration={openIntegration}
                onAdd={openAddFromList}
                onEdit={openEdit}
                onDelete={handleDeleteFromList}
              />
            ) : view.name === 'integration' ? (
              activeIntegration ? (
                <IntegrationPage
                  integration={activeIntegration}
                  snapshot={snapshots[activeIntegration.id]}
                  refreshing={refreshing || Boolean(refreshingIds[activeIntegration.id])}
                  onBack={() => goBack({ name: 'category', categoryId: fallbackCategoryOf(activeIntegration.kind) })}
                  onEdit={() => setModal({ mode: 'edit', integration: activeIntegration })}
                  onDelete={() => void handleDelete(activeIntegration)}
                  onRefresh={() => void refreshOne(activeIntegration.id)}
                  onRefreshLater={() => scheduleRefresh(activeIntegration.id)}
                />
              ) : (
                <div className="page">
                  <div className="not-found-card card">
                    <span className="not-found-icon"><LayoutDashboard size={26} /></span>
                    <h2>Intégration introuvable</h2>
                    <p>Cette intégration n’existe plus ou a été supprimée. Retournez au tableau de bord pour retrouver vos services.</p>
                    <div className="not-found-actions">
                      <button type="button" className="btn btn-primary" onClick={() => navigateRoot({ name: 'dashboard' })}>
                        Retour à la vue d’ensemble
                      </button>
                    </div>
                  </div>
                </div>
              )
            ) : view.name === 'deploy' ? (
              <DeployPage
                integrations={integrations}
                activity={activity}
                onDeploy={(kind, integrationId) => setDeployModal({ kind, integrationId })}
                onNewDeploy={() => setDeployModal({})}
                onAddIntegration={(kind) => setModal({ mode: 'add', kind })}
                onOpenIntegration={openIntegration}
              />
            ) : view.name === 'tools' ? (
              <ToolsPage />
            ) : view.name === 'journal' ? (
              <JournalPage
                activity={activity}
                onClear={() => void handleClearJournal()}
                onOpenIntegration={openIntegration}
              />
            ) : (
              <SettingsPage
                appInfo={appInfo}
                settings={settings}
                integrationCount={integrations.length}
                activityCount={activity.length}
                onSaveSettings={handleSaveSettings}
                onOpenDataDir={() => void openDataDir()}
              />
            )}
            </Suspense>
          </PageErrorBoundary>
        </main>
      </div>

      {deployModal ? (
        <ModalErrorBoundary onClose={() => setDeployModal(null)}>
          <Suspense fallback={null}>
            <DeployModal
              preset={deployModal.kind && deployModal.integrationId ? { kind: deployModal.kind, integrationId: deployModal.integrationId } : undefined}
              integrations={integrations}
              onClose={() => setDeployModal(null)}
              onCreated={(id) => {
                void refreshOne(id, true);
                void reloadActivity();
              }}
              onConnect={(kind) => {
                setDeployModal(null);
                setModal({ mode: 'add', kind });
              }}
              onOpenIntegration={(id) => {
                setDeployModal(null);
                openIntegration(id);
              }}
            />
          </Suspense>
        </ModalErrorBoundary>
      ) : null}

      {modal ? (
        <ModalErrorBoundary onClose={() => setModal(null)}>
          <Suspense fallback={null}>
            <IntegrationModal
              editIntegration={modal.mode === 'edit' ? modal.integration : undefined}
              initialKind={modal.mode === 'add' ? modal.kind : undefined}
              categoryFilter={modal.mode === 'add' ? modal.categoryFilter : undefined}
              cipherLabel={appInfo?.cipherLabel}
              onClose={() => setModal(null)}
              onSaved={handleSaved}
            />
          </Suspense>
        </ModalErrorBoundary>
      ) : null}

    </div>
  );
}
