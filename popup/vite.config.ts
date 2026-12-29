import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
// what the build knows of the cloud it was made for (the address of the backend service subsystem
// the tab cloud is registered at): read by ../scripts/tab-cloud-defaults.mjs, which the build of a
// plugin's background part uses too, so both hold the same address
// @ts-expect-error a plain script of the project, without types
import { tabCloudDefaultsLoad } from '../scripts/tab-cloud-defaults.mjs'

function extensionDevPagePlugin(): Plugin {
  return {
    name: 'extension-dev-page',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (request.url === '/' || request.url === '/index.html') {
          response.statusCode = 302
          response.setHeader('Location', '/dev.html')
          response.end()
          return
        }
        next()
      })
    }
  }
}

export default defineConfig({
  plugins: [react(), extensionDevPagePlugin()],
  define: {
    __TAB_CLOUD_DEFAULTS__: JSON.stringify(tabCloudDefaultsLoad())
  },
  // the popup part of a plugin lies outside this folder (../plugin/*/popup) and is bundled with the
  // popup: what it imports by name is the popup's own copy, never a second one found from there
  resolve: {
    dedupe: ['react', 'react-dom', 'mobx', 'mobx-react-lite', '@wwf971/react-comp-misc', '@wwf971/tab-manage-frontend-common', 'lucide-react']
  },
  base: './',
  server: {
    open: '/dev.html',
    port: 5174
  },
  build: {
    outDir: './build',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        popup: './index.html'
      },
      output: {
        entryFileNames: 'assets/[name]-[hash].js',
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash].[ext]'
      }
    }
  }
})

