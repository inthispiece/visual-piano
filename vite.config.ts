import { defineConfig } from 'vite'
import { readFile } from 'node:fs/promises'

export default defineConfig({
  base: './',
  // Standalone links that work even on devices without WebGL. The app never
  // preloads these movies, nor do we need a second copy in the source tree.
  plugins:[{
    name:'recital-samples',apply:'build',
    async buildStart(){
      for(const name of ['elise-opening.mp4','elise-hands.mp4']){
        const source=await readFile(new URL('./docs/'+name,import.meta.url))
        this.emitFile({type:'asset',fileName:'samples/'+name,source})
      }
    }
  }],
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
    // Browsers can hold exported movies exclusively while saving them on
    // Windows. These files are local results, never development inputs.
    watch: {ignored:['**/.dev/**','**/tmp/**','**/output/**','**/blender/**','**/test-results/**']},
    fs: { deny: ['.env', '.env.*', '**/.git/**', '**/.dev/**', '**/output/**'] }
  }
})
