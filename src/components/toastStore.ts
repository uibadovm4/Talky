import { createContext } from 'react'

export interface ToastContextValue {
  showToast: (text: string, tone?: 'success' | 'error') => void
}

export const ToastContext = createContext<ToastContextValue | undefined>(undefined)
