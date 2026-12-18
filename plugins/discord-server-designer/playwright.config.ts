import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: './browser',
  use: { baseURL: 'http://127.0.0.1:5187', launchOptions: { executablePath: process.env.CHROMIUM } },
  webServer: { command: 'npm run dev -- --port 5187 --strictPort --bypass-lock', url: 'http://127.0.0.1:5187' },
  timeout: 15000,
})
