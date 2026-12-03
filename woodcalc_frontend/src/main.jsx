import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { LanguageProvider } from './i18n/LanguageContext.jsx'

try {
  const perf3d = new URLSearchParams(window.location.search).get('perf3d')
  if (perf3d === '0') localStorage.removeItem('perf3d')
  else if (perf3d !== null) localStorage.setItem('perf3d', '1')
} catch { void 0 }

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <LanguageProvider>
      <App />
    </LanguageProvider>
  </StrictMode>,
)
