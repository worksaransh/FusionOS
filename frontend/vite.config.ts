import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// 02_TECH_STACK.md §5 — Vite + React + TypeScript, Tailwind v4 via first-party plugin.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Screens are lazy-loaded, so Vite only discovers some dependencies after the
  // app is already running; re-optimising then serves two copies of React
  // ("Invalid hook call"). Scanning every page up front and pre-bundling the
  // lazily used libraries avoids that.
  optimizeDeps: {
    entries: ['index.html', 'src/**/*.tsx'],
    include: ['react', 'react-dom', 'react-dom/server', 'react-dom/client', 'read-excel-file/browser', 'write-excel-file/browser'],
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
    proxy: {
      // Routes frontend dev-server calls to the FusionOS.Api.Host per 03_SYSTEM_ARCHITECTURE.md.
      '/api': {
        target: 'http://127.0.0.1:5000',
        changeOrigin: true,
      },
    },
  },
})
