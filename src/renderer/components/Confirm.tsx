import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, HelpCircle } from 'lucide-react';
import { Modal } from './Modal';

export interface ConfirmOptions {
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'warning' | 'primary';
}

type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<ConfirmFn>(async () => false);

interface ConfirmState {
  options: ConfirmOptions;
  resolve: (value: boolean) => void;
}

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<ConfirmState | null>(null);
  const stateRef = useRef<ConfirmState | null>(null);

  const confirm = useCallback<ConfirmFn>((options) => {
    return new Promise<boolean>((resolve) => {
      const next = { options, resolve };
      stateRef.current = next;
      setState(next);
    });
  }, []);

  const settle = (value: boolean) => {
    const current = stateRef.current;
    stateRef.current = null;
    setState(null);
    current?.resolve(value);
  };

  const value = useMemo(() => confirm, [confirm]);
  const options = state?.options;
  const tone = options?.tone ?? 'warning';

  return (
    <ConfirmContext.Provider value={value}>
      {children}
      {state && options ? (
        <Modal onClose={() => settle(false)} size="sm" className="confirm-modal">
          <div className="confirm-content">
            <div className={`confirm-icon tone-${tone}`}>
              {tone === 'danger' ? <AlertTriangle size={22} /> : tone === 'warning' ? <AlertTriangle size={22} /> : <HelpCircle size={22} />}
            </div>
            <div className="confirm-text">
              <h3>{options.title}</h3>
              <div className="confirm-message">{options.message}</div>
            </div>
          </div>
          <div className="modal-footer confirm-actions">
            <button type="button" className="btn btn-ghost" onClick={() => settle(false)}>
              {options.cancelLabel ?? 'Annuler'}
            </button>
            <button
              type="button"
              className={`btn ${tone === 'danger' ? 'btn-danger' : tone === 'warning' ? 'btn-warning' : 'btn-primary'}`}
              onClick={() => settle(true)}
              autoFocus
            >
              {options.confirmLabel ?? 'Confirmer'}
            </button>
          </div>
        </Modal>
      ) : null}
    </ConfirmContext.Provider>
  );
}

export function useConfirm(): ConfirmFn {
  return useContext(ConfirmContext);
}
