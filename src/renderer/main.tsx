import { Component, type ErrorInfo, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import '@fontsource-variable/manrope';
import '@fontsource-variable/jetbrains-mono';
import './styles.css';
import { App } from './App';
import { ConfirmProvider } from './components/Confirm';
import { ToastProvider } from './components/Toast';

/** Dernier filet de sécurité : une erreur d’affichage ne doit jamais laisser une fenêtre blanche. */
class RootErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[InfraManager] Erreur d’affichage :', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="app-boot">
        <div className="app-boot-card">
          <span className="not-found-icon"><AlertTriangle size={26} /></span>
          <h1>InfraManager</h1>
          <p className="app-boot-error">L’interface a rencontré une erreur inattendue. Vos intégrations et vos données restent intactes.</p>
          <pre className="not-found-detail">{this.state.error.message}</pre>
          <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
            <RefreshCw size={15} /> Recharger l’interface
          </button>
        </div>
      </div>
    );
  }
}

const container = document.getElementById('root');
if (!container) throw new Error('Élément racine introuvable.');

createRoot(container).render(
  <ToastProvider>
    <ConfirmProvider>
      <RootErrorBoundary>
        <App />
      </RootErrorBoundary>
    </ConfirmProvider>
  </ToastProvider>,
);
