import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { initPwa } from './shared/pwa/pwa'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// PWA: install prompt + app-shell service worker (see frontend/pwa/sw.js).
// The worker never caches /api/* responses, so tenant data is always live.
initPwa()
