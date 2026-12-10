import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

/** Only the dev server needs inline scripts (React refresh) and websockets (HMR); the built app does not. */
const strictCsp = {
  name: 'strict-csp-in-build',
  apply: 'build' as const,
  transformIndexHtml: (html: string): string => html.replace("script-src 'self' 'unsafe-inline'", "script-src 'self'").replace(" connect-src 'self' ws:", " connect-src 'self'")
}

export default defineConfig({
  main: {},
  // Sandboxed preload scripts must be CommonJS.
  preload: { build: { rollupOptions: { output: { format: 'cjs', entryFileNames: '[name].cjs' } } } },
  renderer: { plugins: [react(), tailwindcss(), strictCsp] }
})
