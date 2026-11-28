/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Dev server em 0.0.0.0 para o Docker expor a porta 5173 no host.
// Hosts aceitos: localhost, e no modo celular o IP do computador (RACHAI_IP_REDE, vindo do
// docker-compose.celular.yml). O Vite recusa outros hosts por padrão.
const ipRede = process.env.RACHAI_IP_REDE?.trim()

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    allowedHosts: ['localhost', ...(ipRede ? [ipRede] : [])],
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test-setup.ts'],
  },
})
