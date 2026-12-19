import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { CircleCheck, X } from 'lucide-react'
import { ToastContext } from './toastStore'

interface ToastMessage {
  id: number
  text: string
  tone: 'success' | 'error'
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastMessage | null>(null)

  const showToast = useCallback((text: string, tone: ToastMessage['tone'] = 'success') => {
    const id = Date.now()
    setToast({ id, text, tone })
    window.setTimeout(() => setToast((current) => current?.id === id ? null : current), 4000)
  }, [])

  const value = useMemo(() => ({ showToast }), [showToast])
  return (
    <ToastContext.Provider value={value}>
      {children}
      {toast && (
        <div className={`snackbar ${toast.tone}`} role={toast.tone === 'error' ? 'alert' : 'status'}>
          <CircleCheck size={19} />
          <span>{toast.text}</span>
          <button type="button" className="icon-button" aria-label="Bildirimi kapat" onClick={() => setToast(null)}>
            <X size={18} />
          </button>
        </div>
      )}
    </ToastContext.Provider>
  )
}
