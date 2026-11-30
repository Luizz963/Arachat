import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  // The demo is served from a sub-folder (github.io/Arachat/), so its links must be relative.
  base: mode === 'demo' ? './' : '/',
  server: {
    port: 5173,
    strictPort: true,
  },
}))
