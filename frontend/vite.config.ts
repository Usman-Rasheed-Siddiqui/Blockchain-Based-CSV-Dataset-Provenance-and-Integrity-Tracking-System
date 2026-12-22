import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, loadEnv } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // The website needs the address of the Pinata gateway (where IPFS files are read from).
  // It is already in the main .env as PINATA_GATEWAY (used by the backend), so read it from
  // there instead of repeating it. ONLY this one value is handed to the browser: everything
  // else in that file (like PINATA_JWT) is secret and must never end up in the website.
  const root = loadEnv(mode, '..', '')
  const gateway = process.env.PINATA_GATEWAY || root.PINATA_GATEWAY || ''

  return {
    plugins: [react(), tailwindcss()],
    define: { __PINATA_GATEWAY__: JSON.stringify(gateway) },
  }
})
