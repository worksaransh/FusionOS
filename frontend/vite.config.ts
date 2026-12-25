import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/**
 * Builds the service worker from pwa/sw.js: injects a build version and the
 * app-shell precache list (index.html, entry JS/CSS, icons, manifest).
 * Lazy screen chunks are not precached; they are cached on first use.
 * In dev, /sw.js is not registered (see src/shared/pwa/pwa.ts).
 */
function serviceWorker(): Plugin {
  const source = fileURLToPath(new URL('./pwa/sw.js', import.meta.url))
  return {
    name: 'fusionos-service-worker',
    apply: 'build',
    generateBundle(_options, bundle) {
      const shell = new Set<string>(['/', '/index.html', '/manifest.json', '/favicon.svg', '/apple-touch-icon.png', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/maskable-512.png'])
      for (const file of Object.values(bundle)) {
        if (file.type === 'chunk' && file.isEntry) {
          shell.add('/' + file.fileName)
          file.imports.forEach((i) => shell.add('/' + i))
          file.viteMetadata?.importedCss.forEach((c) => shell.add('/' + c))
        }
      }
      const version = Date.now().toString(36)
      const code = readFileSync(source, 'utf8')
        .replace("const VERSION = '__BUILD_VERSION__'", `const VERSION = '${version}'`)
        .replace('const PRECACHE = __PRECACHE__', `const PRECACHE = ${JSON.stringify([...shell], null, 2)}`)
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: code })
    },
  }
}

// 02_TECH_STACK.md §5 — Vite + React + TypeScript, Tailwind v4 via first-party plugin.
export default defineConfig({
  plugins: [react(), tailwindcss(), serviceWorker()],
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
