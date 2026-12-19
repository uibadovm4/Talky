import type { ReactNode } from 'react'
import { X } from 'lucide-react'

interface ConfirmDialogProps {
  title: string
  message: string
  confirmLabel: string
  danger?: boolean
  busy?: boolean
  onCancel: () => void
  onConfirm: () => void
  children?: ReactNode
}

export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  danger = false,
  busy = false,
  onCancel,
  onConfirm,
  children,
}: ConfirmDialogProps) {
  return (
    <div className="dialog-scrim" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onCancel()
    }}>
      <section className="md-dialog confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
        <button type="button" className="icon-button dialog-close" aria-label="Kapat" onClick={onCancel}><X size={20} /></button>
        <h2 id="confirm-title">{title}</h2>
        <p>{message}</p>
        {children}
        <div className="dialog-actions">
          <button type="button" className="text-button" onClick={onCancel} disabled={busy}>Vazgeç</button>
          <button type="button" className={danger ? 'danger-button' : 'primary-button'} onClick={onConfirm} disabled={busy}>
            {busy && <span className="spinner" />}
            {confirmLabel}
          </button>
        </div>
      </section>
    </div>
  )
}
