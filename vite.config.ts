import { defineConfig } from 'vite'
import { readFile, readdir } from 'node:fs/promises'
import { packStage } from './tools/stage-pack'

let parts:Awaited<ReturnType<typeof packStage>>

export default defineConfig({
  base: './',
  // Standalone links that work even on devices without WebGL. The app never
  // preloads these movies, nor do we need a second copy in the source tree.
  plugins:[{
    name:'recital-assets',apply:'build',
    async config(){
      parts=await packStage()
      const paths=parts.map(p=>({file:p.fileName,size:p.source.length}))
      return {define:{__STAGE_FILES__:JSON.stringify(paths)}}
    },
    transformIndexHtml(){
      return [{tag:'link',attrs:{rel:'preload',as:'fetch',crossorigin:'anonymous',
        href:'./'+parts[0].fileName},injectTo:'head-prepend'}]
    },
    async buildStart(){
      // PDF.js fetches fonts and image decoders lazily from the same origin.
      for(const name of ['cmaps','standard_fonts','wasm']){
        const folder=new URL('./node_modules/pdfjs-dist/'+name+'/',import.meta.url)
        for(const file of await readdir(folder)){
          if(file.startsWith('quickjs-'))continue
          this.emitFile({type:'asset',fileName:'pdf/'+name+'/'+file,source:await readFile(new URL(file,folder))})
        }
      }
      for(const part of parts)this.emitFile({type:'asset',...part})
      for(const name of ['elise-opening.mp4','elise-hands.mp4','etude-hands.mp4','fingering-study.mp4']){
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
    include: ['three','three/examples/jsm/loaders/GLTFLoader.js','three/examples/jsm/objects/Reflector.js','three/examples/jsm/utils/BufferGeometryUtils.js','meshoptimizer/meshopt_simplifier.module.js','mediabunny','midi-file','lucide']
  },
  server: {
    // Browsers can hold exported movies exclusively while saving them on
    // Windows. These files are local results, never development inputs.
    watch: {ignored:['**/.dev/**','**/tmp/**','**/output/**','**/sucai/**','**/blender/**','**/test-results/**']},
    fs: { deny: ['.env', '.env.*', '**/.git/**', '**/.dev/**', '**/output/**', '**/sucai/**', '**/tmp/**', '**/*.{pem,crt}'] }
  }
})
