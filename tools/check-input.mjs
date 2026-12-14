// CLI integration test. Pass local files, results are written only inside tmp/.
import {chromium} from '@playwright/test'
import {createServer} from 'vite'
import {writeFile,mkdir} from 'node:fs/promises'
import {basename} from 'node:path'
const quick=process.argv.includes('--quick')
const files=process.argv.slice(2).filter(a=>a!=='--quick')
const browser=await chromium.launch(process.platform==='win32'?{channel:'msedge'}:{})
const server=await createServer({server:{host:'127.0.0.1',port:5430,watch:null,hmr:false}})
await server.listen()
await mkdir('tmp/recognized',{recursive:true})
try{
  const page=await browser.newPage()
  page.on('console',m=>{if(!m.text().includes('正在载入') && !m.text().includes('读取 MP4')) console.log(m.text().slice(0,400))})
  page.on('pageerror',e=>console.error(e.message))
  page.on('requestfailed',r=>console.log('Failed',r.url(),r.failure()))
  for(const path of files){
    await page.goto(server.resolvedUrls.local[0]+'tools/check-input.html'+(quick?'?quick':''))
    await page.locator('input').setInputFiles(path)
    // A whole performance can take several times its duration on CPU.
    await page.waitForFunction(()=>document.querySelector('pre').innerText.length>0,null,{timeout:3600000})
    const data=JSON.parse(await page.locator('pre').innerText())
    if(data.error){console.error(data.error);process.exitCode=1;continue}
    console.log(path,data.notes.length,data.length,data.notices,data.notes.slice(0,25).map(n=>n.midi+'@'+n.at.toFixed(2)).join(' '))
    await writeFile('tmp/recognized/'+basename(path)+'.json',JSON.stringify(data,null,2))
  }
}finally{await browser.close();await server.close()}
