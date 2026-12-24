import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// En desarrollo, Vite hace el papel del nginx de la consola: reenvía las mismas
// rutas a Auth y a Observability arrancados en local (ver README).
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5175,
    strictPort: true,
    proxy: {
      '/api/auth': 'http://127.0.0.1:3001',
      '/api/logs': 'http://127.0.0.1:3004',
    },
  },
})
