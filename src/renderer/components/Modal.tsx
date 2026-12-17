import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

export interface ModalProps {
  children: ReactNode;
  onClose: () => void;
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'full';
  className?: string;
  closeOnBackdrop?: boolean;
  dismissible?: boolean;
  labelledBy?: string;
  bodyClassName?: string;
}

export function Modal({
  children,
  onClose,
  size = 'md',
  className = '',
  closeOnBackdrop = true,
  dismissible = true,
  labelledBy,
  bodyClassName = '',
}: ModalProps) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && dismissible) {
        event.preventDefault();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKey);
    };
  }, [dismissible]);

  return createPortal(
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (closeOnBackdrop && dismissible && event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className={`modal modal-${size} ${className}`.trim()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
      >
        <div className={`modal-body ${bodyClassName}`.trim()}>{children}</div>
      </div>
    </div>,
    document.body,
  );
}

export function ModalCloseButton({ onClose, label = 'Fermer' }: { onClose: () => void; label?: string }) {
  return (
    <button type="button" className="icon-btn modal-close" onClick={onClose} aria-label={label}>
      <X size={18} />
    </button>
  );
}
