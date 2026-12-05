import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { apiDev } from './dev/api-plugin.ts'

export default defineConfig({
  plugins: [react(), tailwindcss(), apiDev()],
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, './src') },
  },
})
