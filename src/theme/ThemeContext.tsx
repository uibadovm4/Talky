import { useEffect, useState, type ReactNode } from 'react'
import type { ThemeMode } from '../types'
import { ThemeContext } from './themeStore'

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem('talky-theme')
    return saved === 'dark' ? 'dark' : 'light'
  })

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.documentElement.style.colorScheme = theme
    localStorage.setItem('talky-theme', theme)
  }, [theme])

  const setTheme = (nextTheme: ThemeMode) => setThemeState(nextTheme)
  const toggleTheme = () => setThemeState((current) => (current === 'light' ? 'dark' : 'light'))

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  )
}
