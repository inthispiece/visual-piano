import { defineConfig } from '@playwright/test'

const address=process.env.PIANORA_URL
const baseURL=address||'http://127.0.0.1:5137/'
export default defineConfig({
  testDir:'tests',
  testMatch:'**/*.spec.ts',
  timeout:180000,
  workers:1,
  reporter:'list',
  expect:{timeout:30000},
  use:{
    baseURL,
    locale:'zh-CN',
    channel:process.platform==='win32'?'msedge':undefined,
    headless:true,
    acceptDownloads:true,
    viewport:{width:1440,height:900},
    screenshot:'only-on-failure',
    trace:'retain-on-failure'
  },
  webServer:address?undefined:{
    command:'node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 5137 --strictPort',
    url:baseURL,
    reuseExistingServer:false,
    timeout:60000
  }
})
