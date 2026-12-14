import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    license: {fileName:'third-party-notices.txt'},
    chunkSizeWarningLimit: 750,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/node_modules/three/')) return 'three'
          if (id.includes('/node_modules/mediabunny/')) return 'media'
        }
      }
    }
  },
  worker: { format: 'es' },
  optimizeDeps: {
    entries: ['index.html','tools/gallery.html'],
    exclude: ['onnxruntime-web', 'pdfjs-dist'],
    include: ['three','three/examples/jsm/loaders/GLTFLoader.js','three/examples/jsm/objects/Reflector.js','mediabunny','midi-file','lucide']
  },
  server: {
    watch: {ignored:['**/.dev/**', '**/tmp/**','**/blender/**','**/test-results/**']},
    fs: { deny: ['.env', '.env.*', '**/.git/**', '**/.dev/**'] }
  }
})
