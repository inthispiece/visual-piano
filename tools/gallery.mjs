// Run against the Vite dev server. This renders the selectable thumbnails from
// exactly the same Blender geometry, lighting and camera as the performance.
import { chromium } from '@playwright/test'
import { createServer } from 'vite'
import { mkdir,writeFile } from 'node:fs/promises'
const browser=await chromium.launch(process.platform==='win32'?{channel:'msedge'}:{})
const server=await createServer({server:{port:5427,host:'127.0.0.1',watch:null,hmr:false}})
await server.listen()
console.log(server.resolvedUrls.local[0])
const page=await browser.newPage({viewport:{width:1440,height:880}})
page.on('pageerror',e=>console.error(e))
page.on('console',m=>{if(['error','warning'].includes(m.type()))console.warn(m.text().slice(0,1000))})
await mkdir('tmp/gallery',{recursive:true})
try {
  page.on('requestfailed',request=>console.warn(request.url(),request.failure()))
  await page.goto(server.resolvedUrls.local[0]+'tools/gallery.html',{timeout:90000,waitUntil:'domcontentloaded'})
  console.log('Loaded')
  await page.waitForFunction(()=>!document.querySelector('pre')?.innerText.startsWith('Render'),null,{timeout:120000})
  const result=await page.locator('pre').innerText()
  if(result!=='ok') throw Error(result)
  const save=async(name,options)=>{
    const data=await page.evaluate(opts=>window.drawFrame(opts),options)
    await writeFile(name+'.webp',Buffer.from(data.split(',')[1],'base64'))
    console.log(name)
  }
  for(let view=0;view<5;view++) await save('tmp/gallery/view'+view,{view})
  for(let view=0;view<3;view++) await save('tmp/gallery/labels'+view,{view,time:39.83,labels:true})
  for(let artist=0;artist<3;artist++){
    await save('tmp/gallery/artist'+artist,{artist,room:artist,portrait:true,w:584,h:584})
    await save('tmp/gallery/scene'+artist,{artist,room:artist,w:1200,h:675})
  }
  for (const t of [0,.31,1.9,4.31,5.4,7.05,48.5,64.1,65.2,80.002]) await save('tmp/gallery/t'+t,{view:1,time:t,w:1080,h:606})
  if(process.argv.includes('--publish')){
    for(let i=0;i<3;i++){
      await save('public/gallery/artist'+i,{artist:i,room:i,portrait:true,w:320,h:320,fine:true,time:1.04})
      await save('public/gallery/room'+i,{room:i,view:3,w:420,h:280,fine:true})
    }
    await save('public/gallery/cover',{time:0,w:1600,h:900,fine:true})
  }
}finally{await browser.close();await server.close()}
