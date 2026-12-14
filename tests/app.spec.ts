import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { fromMidi, toMidi } from '../src/input/midi'
import { score } from '../src/music/score'

const errors=new WeakMap<Page,string[]>()
test.beforeEach(async({page})=>{
  const issues:string[]=[]
  errors.set(page,issues)
  page.on('pageerror',e=>issues.push(e.message))
  page.on('response',r=>{if(r.status()>=400)issues.push(r.status()+' '+r.url())})
  page.on('console',e=>{if(['warning','error'].includes(e.type()) && !e.text().includes('ReadPixels'))
    console.log(e.text().slice(0,240))})
  await page.goto('./',{waitUntil:'domcontentloaded'})
  await expect(page.locator('#stage')).toHaveClass(/ready/,{timeout:90000})
  await expect(page.locator('#stage-error')).toBeHidden()
  await expect(page.locator('#play')).toBeEnabled()
})
test.afterEach(async({page})=>{
  expect(errors.get(page)).toEqual([])
})

const upload=(page:Page,name:string)=>page.locator('#file').setInputFiles('tests/fixtures/'+name)
async function loaded(page:Page,total:number){
  await expect(page.locator('#modal-title')).toHaveText('演奏已生成',{timeout:130000})
  await expect(page.locator('.feedback')).toContainText(total+' 个音符')
  await page.locator('#review').click()
  await expect(page.locator('#note-count')).toContainText('1 / '+total)
}

test('stage, transport, keyboard, cameras, appearance controls and responsive layout',async({page})=>{
  const ui=(s:string)=>page.locator(s)
  await expect(ui('#title')).toHaveText('致爱丽丝')
  await expect(ui('#keys button')).toHaveCount(88)
  await expect(ui('#keys .black')).toHaveCount(36)
  await expect(ui('#keys .active')).toHaveAttribute('data-midi','76')
  await expect(ui('#keys')).toHaveClass(/lit/)
  const painted=()=>expect(ui('#stage[data-resolved]')).toBeVisible()
  await painted()
  const snapshot=()=>ui('canvas#stage').evaluate((c:HTMLCanvasElement)=>c.toDataURL())
  const image=await snapshot()
  const lower=ui('#keys .active')
  const color=await lower.evaluate(k=>getComputedStyle(k).backgroundImage)
  await ui('#highlight').uncheck()
  await expect(ui('#keys')).not.toHaveClass(/lit/)
  await expect.poll(()=>lower.evaluate(k=>getComputedStyle(k).backgroundImage)).not.toEqual(color)
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
  expect(await snapshot()===image).toBe(true)
  await ui('#highlight').check()
  await ui('#depth').uncheck()
  await painted()
  expect(await snapshot()===image).toBe(false)
  await ui('#depth').check()
  await ui('#views .director').click()
  await ui('#seek').fill('10100')
  await painted()
  // A GPU rerender can round isolated colour channels differently. Retain the
  // exact comparison above for the lower keypad (no scene change), but check
  // raw pixels for a seek across a cut, not the compressed PNG byte stream.
  const capture=()=>ui('canvas#stage').evaluateHandle((c:HTMLCanvasElement)=>{
    const gl=c.getContext('webgl2')!
    const pixels=new Uint8Array(c.width*c.height*4)
    gl.readPixels(0,0,c.width,c.height,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
    return pixels
  })
  const atTen=await capture()
  const difference=async()=>{
    const frame=await capture()
    try {
      return await page.evaluate(([a,b])=>{
        if(a.length!==b.length)throw new Error('Canvas size changed during seek')
        let max=0,sum=0
        for(let i=0;i<a.length;i++){
          const d=Math.abs(a[i]-b[i])
          max=Math.max(d,max)
          sum+=d
        }
        return {max,mean:sum/a.length}
      },[atTen,frame] as const)
    } finally {await frame.dispose()}
  }
  await ui('#seek').fill('18000')
  await painted()
  expect((await difference()).mean).toBeGreaterThan(1)
  await ui('#seek').fill('10100')
  await painted()
  const replay=await difference()
  await atTen.dispose()
  expect(replay.mean).toBeLessThan(.0001)
  expect(replay.max).toBeLessThanOrEqual(2)
  await ui('#views button').first().click()
  await ui('#seek').fill('0')
  await ui('#next').click()
  await expect(ui('#keys .active')).toHaveAttribute('data-midi','75')
  await ui('#back').click()
  await expect(ui('#keys .active')).toHaveAttribute('data-midi','76')
  await ui('#artists button').nth(1).click()
  await ui('#rooms button').nth(1).click()
  await ui('#views button').nth(1).click()
  await ui('#labels').check()
  for(const region of ['artists','rooms','views'])await expect(ui('#'+region+' button').nth(1)).toHaveAttribute('aria-pressed','true')
  await ui('#depth').uncheck()
  await ui('#highlight').uncheck()
  await ui('#loop').click()
  await expect(ui('#loop')).toHaveAttribute('aria-pressed','true')
  await ui('#rate').click()
  await ui('.speed-list button').last().click()
  await expect(ui('#rate')).toHaveText('2.0×')
  await ui('#play').click()
  await expect(ui('#play')).toHaveAttribute('aria-label','暂停',{timeout:60000})
  await expect.poll(()=>ui('#seek').inputValue().then(Number)).toBeGreaterThan(500)
  await ui('#play').click()
  await expect(ui('#play')).toHaveAttribute('aria-label','播放')
  await ui('#mute').click()
  await expect(ui('#volume')).toHaveValue('0')
  await ui('#mute').click()
  await expect(ui('#volume')).toHaveValue('78')
  await ui('#seek').fill('2020')
  await expect(ui('#current')).toHaveText('00:02')
  await ui('#reset').click()
  await expect(ui('#labels')).not.toBeChecked()
  await expect(ui('#depth')).toBeChecked()
  await ui('#songs').click()
  await ui('[data-song="2"]').click()
  await expect(ui('#title')).toHaveText('海湾夜曲')
  await ui('#help').click()
  await expect(ui('.guide')).toContainText('MIDI')
  await expect(ui('.guide .examples a')).toHaveCount(2)
  await page.keyboard.press('Escape')
  await expect(ui('#dialog')).toBeHidden()
  for(const width of [1280,980,768,390,320]){
    await page.setViewportSize({width,height:800})
    await expect(ui('#stage')).toBeVisible()
    const size=await page.evaluate(()=>document.documentElement.scrollWidth)
    expect(size).toBeLessThanOrEqual(width)
  }
})

test('import MIDI, change pitch, undo, insert, delete, write a real MIDI and apply',async({page})=>{
  await page.getByRole('button',{name:'导入曲目'}).click()
  const choice=page.waitForEvent('filechooser')
  await page.locator('#browse').click()
  await (await choice).setFiles('tests/fixtures/chords.mid')
  await expect(page.locator('#title')).toHaveText('chords')
  await expect(page.locator('#dialog')).toBeHidden()
  await page.locator('#edit').click()
  await expect(page.locator('#note-count')).toHaveText('1 / 16')
  await expect(page.locator('#assignment')).toContainText(/C4 · 右手.* R[1-5]/)
  await page.selectOption('#pitch','61')
  await expect(page.locator('#assignment')).toContainText('C♯4')
  await page.click('#undo')
  await expect(page.locator('#pitch')).toHaveValue('60')
  await page.click('#add-note')
  await expect(page.locator('#note-count')).toContainText('/ 17')
  await page.click('#remove-note')
  await page.click('#prev-note')
  await page.selectOption('#pitch','62')
  const downloading=page.waitForEvent('download')
  await page.locator('#save-midi').click()
  const result=fromMidi(await readFile(await (await downloading).path()),'edited')
  expect(result.notes.map(n=>n.midi)).toEqual([62,63,66,69,72,69,66,63,48,60,63,66,45,57,60,64])
  await page.click('#edit-form [type=submit]')
  await expect(page.locator('#keys .active')).toHaveAttribute('data-midi','62')
  await page.locator('#file').setInputFiles({name:'error.mid',mimeType:'audio/midi',buffer:Buffer.from('broken')})
  await expect(page.locator('#issue')).toContainText('MIDI')
  await page.click('#return')
  await expect(page.locator('#title')).toHaveText('chords')
})

test('the editor locates unassigned notes and updates the result after removing a note',async({page})=>{
  const notes=Array.from({length:11},(_,i)=>({at:.1,midi:54+i,off:1,tail:1,velocity:.72}))
  const file=toMidi(score({notes,source:'MIDI',title:'cluster',by:'test',bpm:120}))
  await page.locator('#file').setInputFiles({name:'cluster.mid',mimeType:'audio/midi',buffer:Buffer.from(file)})
  await loaded(page,11)
  await expect(page.locator('#issue-count')).toContainText('1 处')
  await page.click('#next-issue')
  await expect(page.locator('#assignment')).toContainText('超出双手跨度')
  await page.click('#remove-note')
  await expect(page.locator('#next-issue')).toBeHidden()
  await page.click('#undo')
  await expect(page.locator('#next-issue')).toBeVisible()
  await expect(page.locator('#assignment')).toContainText('超出双手跨度')
})

for(const mode of ['piano','quick'])test('MP4 '+mode+' mode recovers single pitches and two four-note chords',async({page})=>{
  await upload(page,'chords.mp4')
  await expect(page.locator('#mode-piano')).toBeChecked()
  await page.check('#mode-'+mode)
  await page.click('#audio-params [type=submit]')
  await loaded(page,16)
  const downloading=page.waitForEvent('download')
  await page.click('#save-midi')
  const result=fromMidi(await readFile(await (await downloading).path()),'transcribed')
  const expected=fromMidi(await readFile('tests/fixtures/chords.mid'),'ref')
  expect(result.notes.map(n=>n.midi)).toEqual(expected.notes.map(n=>n.midi))
  expect(Math.max(...result.notes.map((n,i)=>Math.abs(n.at-expected.notes[i].at)))).toBeLessThan(.04)
})

test('PDF without MIDI data is optically read, and its BPM controls timing',async({page})=>{
  await upload(page,'bwv846.pdf')
  await page.fill('#bpm','60')
  await page.click('#pdf-params [type=submit]')
  await loaded(page,48)
  const downloading=page.waitForEvent('download')
  await page.click('#save-midi')
  const result=fromMidi(await readFile(await (await downloading).path()),'score')
  const reference=fromMidi(await readFile('public/scores/prelude.mid'),'Bach')
  expect(result.notes.map(n=>n.midi)).toEqual(reference.notes.slice(0,48).map(n=>n.midi))
  expect(result.notes[47].at).toBeCloseTo(11.75,2)
})

test('offline export produces a downloadable movie with the specified dimensions',async({page})=>{
  await upload(page,'chords.mid')
  await expect(page.locator('#title')).toHaveText('chords')
  await page.locator('#views button').nth(1).click()
  await page.check('#labels')
  await page.click('#export')
  await page.fill('#from','4.4')
  await page.fill('#to','6.2')
  await expect(page.locator('#start-render')).toBeEnabled()
  await page.click('#start-render')
  await expect(page.locator('#download')).toBeVisible({timeout:100000})
  const video=page.locator('#preview')
  await expect.poll(()=>video.evaluate((v:HTMLVideoElement)=>v.videoWidth)).toBe(1280)
  expect(await video.evaluate((v:HTMLVideoElement)=>v.videoHeight)).toBe(720)
  expect(await video.evaluate((v:HTMLVideoElement)=>v.duration)).toBeCloseTo(1.8,1)
  const downloading=page.waitForEvent('download')
  await page.click('#download')
  const file=await downloading
  expect(file.suggestedFilename()).toMatch(/\.(mp4|webm)$/)
  const content=await readFile(await file.path())
  expect(content.length).toBeGreaterThan(30000)
  if(file.suggestedFilename().endsWith('.mp4')){
    expect(content.indexOf('moov')).toBeGreaterThan(0)
    expect(content.indexOf('moov')).toBeLessThan(content.indexOf('mdat'))
    expect(content.includes('Salamander Grand Piano')).toBe(true)
  }
  await page.click('#return')
  await expect(page.locator('#play')).toBeEnabled()
})

test('export can be cancelled and then retried at 24 fps with a different encoder',async({page})=>{
  await page.click('#export')
  await expect(page.locator('#start-render')).toBeEnabled()
  await page.click('#start-render')
  await page.click('#cancel')
  await expect(page.locator('#dialog')).toBeHidden()
  await expect(page.locator('#export')).toBeEnabled()
  await page.click('#export')
  await expect(page.locator('#start-render')).toBeEnabled()
  const webm=await page.locator('#format option[value="webm"]').count()
  if(webm)await page.selectOption('#format','webm')
  await page.selectOption('#fps','24')
  await page.fill('#to','1.25')
  await page.click('#start-render')
  await expect(page.locator('#download')).toBeVisible({timeout:100000})
  if(webm)await expect(page.locator('#download')).toHaveAttribute('download',/\.webm$/)
  const video=page.locator('#preview')
  await expect.poll(()=>video.evaluate((v:HTMLVideoElement)=>v.duration)).toBeCloseTo(1.25,1)
})

test('five-sample MP4 or WebM resolves the automatic camera cut into two distinct images',async({page})=>{
  await page.locator('#views .director').click()
  await page.click('#export')
  await page.selectOption('#sampling','fine')
  await expect(page.locator('#render-info')).toContainText('精细')
  await page.fill('#from','7.60')
  await page.fill('#to','8.20')
  await page.click('#start-render')
  const preview=page.locator('#preview')
  await expect(preview).toBeVisible({timeout:110000})
  await expect.poll(()=>preview.evaluate((video:HTMLVideoElement)=>video.duration)).toBeCloseTo(.6,1)
  // Decode frames on both sides of the cut. A successful file with a
  // black accumulation buffer is still an invalid performance.
  const stats=await preview.evaluate(async(video:HTMLVideoElement)=>{
    video.pause()
    const c=document.createElement('canvas')
    c.width=96;c.height=54
    const ctx=c.getContext('2d',{willReadFrequently:true})!
    const read=async(time:number)=>{
      const done=new Promise<void>(r=>video.addEventListener('seeked',()=>r(),{once:true}))
      video.currentTime=time
      await done
      ctx.drawImage(video,0,0,c.width,c.height)
      const bytes=ctx.getImageData(0,0,c.width,c.height).data
      return Array.from({length:c.width*c.height},(_,i)=>bytes[4*i])
    }
    const first=await read(.06),second=await read(.53)
    return {a:Math.max(...first),b:Math.max(...second),
      diff:first.reduce((total,n,i)=>total+Math.abs(n-second[i]),0)/first.length}
  })
  expect(stats.a).toBeGreaterThan(135)
  expect(stats.b).toBeGreaterThan(135)
  expect(stats.diff).toBeGreaterThan(13)
})

test('4K checks encoder support, uses fine sampling and restores the preview after export',async({page})=>{
  await page.locator('#views button').nth(1).click()
  const preview=page.locator('#stage[data-resolved]')
  await expect(preview).toBeVisible()
  const before=await preview.evaluate((c:HTMLCanvasElement)=>[c.width,c.height])
  await page.click('#export')
  await expect(page.locator('#start-render')).toBeEnabled()
  await page.selectOption('#quality','2160')
  await expect(page.locator('#sampling')).toBeDisabled()
  await expect(page.locator('#sampling')).toHaveValue('fine')
  await expect(page.locator('#render-info')).toContainText('4K')
  await page.waitForFunction(()=>!!document.querySelector('#render-error')!.textContent ||
    !document.querySelector<HTMLButtonElement>('#start-render')!.disabled)
  const unsupported=await page.locator('#start-render').isDisabled()
  if(unsupported){
    await expect(page.locator('#render-error')).toContainText('分辨率')
  }else{
    await page.fill('#to','.2')
    await page.click('#start-render')
    const video=page.locator('#preview')
    await expect(video).toBeVisible({timeout:100000})
    await expect.poll(()=>video.evaluate((v:HTMLVideoElement)=>[v.videoWidth,v.videoHeight])).toEqual([3840,2160])
    await page.click('#return')
    await expect(preview).toBeVisible()
    expect(await preview.evaluate((c:HTMLCanvasElement)=>[c.width,c.height])).toEqual(before)
    await page.click('#export')
    await page.selectOption('#quality','2160')
  }
  await page.selectOption('#quality','1080')
  await expect(page.locator('#start-render')).toBeEnabled()
  await expect(page.locator('#sampling')).toBeEnabled()
  await expect(page.locator('#sampling')).toHaveValue('standard')
  await expect(page.locator('#render-error')).toBeEmpty()
})

test('direct demo links cue a paused performance and standalone samples are playable',async({page})=>{
  await page.goto('./?view=hands&t=36',{waitUntil:'domcontentloaded'})
  await expect(page.locator('#stage[data-resolved]')).toBeVisible({timeout:90000})
  await expect(page.locator('#views button').nth(1)).toHaveAttribute('aria-pressed','true')
  await expect(page.locator('#current')).toHaveText('00:36')
  await expect(page.locator('#play')).toHaveAttribute('aria-label','播放')
  for(const sample of ['elise-opening','elise-hands']){
    const response=await page.request.get('./samples/'+sample+'.mp4',{headers:{Range:'bytes=0-255'}})
    expect([200,206]).toContain(response.status())
    expect(response.headers()['content-type']).toContain('video/mp4')
    expect((await response.body()).subarray(4,8).toString('ascii')).toBe('ftyp')
    await response.dispose()
  }
})

test('devices without WebGL retain both movies, keyboard playback and score review',async({page})=>{
  await page.setViewportSize({width:375,height:800})
  await page.addInitScript(()=>{
    const proto=HTMLCanvasElement.prototype
    proto.getContext=new Proxy(proto.getContext,{
      apply(fn,canvas,args){
        return args[0]==='webgl2'?null:Reflect.apply(fn,canvas,args)
      }
    })
  })
  await page.reload({waitUntil:'domcontentloaded'})
  const failure=page.locator('#stage-error')
  await expect(failure).toBeVisible()
  const links=failure.locator('a')
  await expect(links).toHaveCount(2)
  const screen=await page.locator('#screen').boundingBox()
  for(let i=0;i<2;i++){
    const link=links.nth(i)
    await expect(link).toHaveAttribute('href',/samples\/elise-(hands|opening)\.mp4$/)
    const rect=await link.boundingBox()
    expect(rect!.y).toBeGreaterThanOrEqual(screen!.y)
    expect(rect!.y+rect!.height).toBeLessThanOrEqual(screen!.y+screen!.height)
  }
  await expect(page.locator('#export')).toBeDisabled()
  await expect(page.locator('#play')).toBeEnabled()
  await page.click('#next')
  await expect(page.locator('#keys .active')).toHaveAttribute('data-midi','75')
  await page.click('#edit')
  await expect(page.locator('#note-count')).toContainText('/ 905')
})

test('alternate players load on demand, stay cached, and cannot overwrite a newer choice',async({page})=>{
  const initial=await page.evaluate(()=>performance.getEntriesByType('resource')
    .filter(r=>r.name.includes('/stage/')).map(r=>r.name))
  expect(initial.filter(s=>s.includes('/recital-'))).toHaveLength(1)
  expect(initial.some(s=>/portrait-|face-[12]/.test(s))).toBe(false)

  const choices=page.locator('#artists button')
  const stage=page.locator('canvas#stage[data-resolved]')
  await expect(stage).toBeVisible()
  let release!:()=>void
  const wait=new Promise<void>(r=>{release=r})
  let loads=0
  await page.route('**/stage/portrait-2-*.glb.gz',async route=>{
    ++loads
    await wait
    await route.continue()
  })
  const exportButton=page.locator('#export')
  await choices.nth(2).click()
  await expect(choices.nth(2)).toHaveAttribute('aria-busy','true')
  await expect.poll(()=>loads).toBe(1)
  await expect(exportButton).toBeDisabled()
  await choices.nth(0).click()
  await expect(exportButton).toBeEnabled()
  const loaded=page.waitForResponse(r=>r.url().includes('/portrait-2-'))
  release()
  await loaded
  await choices.nth(1).click()
  await expect(choices.nth(1)).toHaveAttribute('aria-busy','false')
  await expect(choices.nth(1)).toHaveAttribute('aria-pressed','true')
  await expect(stage).toBeVisible()
  const tux=await stage.evaluate((c:HTMLCanvasElement)=>c.toDataURL())
  await choices.nth(2).click()
  await expect(choices.nth(2)).toHaveAttribute('aria-busy','false')
  await expect(exportButton).toBeEnabled()
  await expect(stage).toBeVisible()
  expect((await stage.evaluate((c:HTMLCanvasElement)=>c.toDataURL()))===tux).toBe(false)
  expect(loads).toBe(1)
  await page.locator('#rooms button').nth(2).click()
  await expect(exportButton).toBeEnabled()
  await expect(stage).toBeVisible()
})
