import { readSong, type ImportOptions } from '../input/import'
import { clipTime, type AudioMode } from '../input/audio'
import { library, demo } from '../music/library'
import { arrange, fingerConflict, type Plan } from '../music/fingering'
import { safeName, timecode, type Song } from '../music/score'
import { type Stage } from '../stage/stage'
import { type Piano } from '../music/sound'
import { $, button, field, open, dismiss, progress, fail, message, toast } from './dom'
import { isUserError, t, UserError } from '../i18n'
import { demoTitle, trackTitle, workName } from './track'

const videoBase=import.meta.env.BASE_URL+(import.meta.env.DEV?'docs/':'samples/')

export function examples(){
  return `<span class="examples"><a href="${videoBase}elise-opening.mp4" target="_blank" rel="noopener">${t('demoAuto')}</a>
    <a href="${videoBase}elise-hands.mp4" target="_blank" rel="noopener">${t('demoHands')}</a>
    <a href="${videoBase}etude-hands.mp4" target="_blank" rel="noopener">${t('demoFast')}</a></span>`
}

export function help(){
  open(t('guide'),`<div class="guide">
    <p class="helper">${t('guideLanguage')}</p>
    <section><h3>1　${t('guideImport')}</h3>
    <p><b>MIDI</b> ${t('guideMidi')}</p>
    <p><b>MP4</b> ${t('guideMp4')}</p>
    <p><b>PDF</b> ${t('guidePdf')}</p></section>
    <section><h3>2　${t('guideEdit')}</h3>
    <p>${t('guideSound')}</p>
    <p><a href="${videoBase}fingering-study.mp4" target="_blank" rel="noopener">${t('scaleDemo')}</a> · ${t('thumbGuide')}</p>
    <p>${t('guideFingering')}</p></section>
    <section><h3>3　${t('guideExport')}</h3>
    <p>${t('guideVideo')}</p>
    <p>${t('guideFrames')}</p>
    <p>${t('samples')}${examples()}</p></section>
    <div class="shortcuts"><span><kbd>${t('spaceKey')}</kbd> ${t('playPause')}</span><span><kbd>←</kbd> <kbd>→</kbd> ${t('skip')}</span><span><kbd>,</kbd> <kbd>.</kbd> ${t('nudge')}</span><span><kbd>F</kbd> ${t('full')}</span></div>
    <p class="helper">${t('localOnly')} <a href="https://github.com/inthispiece/visual-piano" target="_blank" rel="noopener">${t('sourceCode')}</a> · <a href="https://github.com/inthispiece/visual-piano/blob/main/CREDITS.md" target="_blank" rel="noopener">${t('credits')}</a></p>
    <p class="helper">${t('pianoSamples')} · Salamander Grand Piano, Alexander Holm (<a href="https://creativecommons.org/licenses/by/3.0/" target="_blank" rel="noopener">CC BY 3.0</a>) · ${t('scoreModel')} · <a href="https://github.com/liebharc/homr" target="_blank" rel="noopener">homr contributors</a> (<a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener">CC BY-SA 4.0</a>)</p>
    <p class="helper">${t('pianoModel')} · <a href="https://doi.org/10.5281/zenodo.4034264" target="_blank" rel="noopener">Qiuqiang Kong</a> (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>, ${t('quantized')}) · ${t('quickMode')} · Spotify Basic Pitch</p>
  </div>`)
}

type Apply=(plan:Plan,time?:number)=>void
export function libraryDialog(apply:Apply,current:Song,importFile:(file:File)=>void){
  open(t('importSong'),`<button class="drop-target" id="browse">
      <span><i data-lucide="file-up"></i></span>
      <b>${t('browse')}</b>
      <small>${t('formats')}</small>
    </button>
    <p class="privacy"><i data-lucide="shield-check"></i>${t('privacy')}</p>
    <h3>${t('demos')}</h3>
    <div class="track-list">${library.map((item,i)=>`<button data-song="${i}">
      <span class="miniature"><i data-lucide="music-2"></i></span><span><b>${demoTitle(item.title)}</b><small>${item.by} · ${workName(item.work)}</small></span>
      <i data-lucide="${current.title===item.title && current.source==='示范曲'?'check':'chevron-right'}"></i>
    </button>`).join('')}</div>`)
  $('browse').onclick=()=>field('file').click()
  const browse=$('browse')
  browse.ondragover=e=>{e.preventDefault();e.stopPropagation();browse.classList.add('hover')}
  browse.ondragleave=()=>browse.classList.remove('hover')
  browse.ondrop=e=>{
    e.preventDefault();e.stopPropagation()
    const f=e.dataTransfer?.files[0]
    if(f)importFile(f)
  }
  document.querySelectorAll<HTMLButtonElement>('[data-song]').forEach(b=>{
    b.onclick=async()=>{
      try{
        b.disabled=true
        const song=await demo(Number(b.dataset.song))
        if(!b.isConnected)return
        dismiss()
        apply(arrange(song))
      }catch(e){fail(message(e))}
    }
  })
}

export function fileDialog(file:File,apply:Apply,review:()=>void,again:()=>void){
  const run=async (bpm=80,mode:AudioMode='piano',options:ImportOptions={})=>{
    const task=new AbortController()
    const report=progress(t('importSong'),file.name,t('preparing'),()=>task.abort())
    $('detail').textContent=/\.pdf$/i.test(file.name)?t('pdfProgress')
      :/\.mp4$/i.test(file.name) && mode==='piano'?t('pianoProgress')
      :t('fingerProgress')
    try{
      const song=await readSong(file,bpm,report,task.signal,mode,options)
      if(task.signal.aborted)return
      const plan=arrange(song)
      dismiss()
      apply(plan)
      const warnings=[...song.notices]
      const handChanges=plan.strikes.filter(n=>n.finger>=0&&n.hint&&n.side!==n.hint).length
      if(handChanges)warnings.push(t('handChanges',{count:handChanges}))
      if(plan.unassigned) warnings.push(t('unassigned',{count:plan.unassigned}))
      const conflicts=plan.strikes.filter(fingerConflict).length
      if(conflicts)warnings.push(t('fingerChanges',{count:conflicts}))
      if(plan.shortened) warnings.push(t('shortened',{count:plan.shortened}))
      if(song.source==='MIDI' && !warnings.length){toast(t('imported',{count:song.notes.length}));return}
      const estimate=song.source==='MIDI' || song.by==='PDF 内嵌 MIDI'?'':t('checkTranscription')
      open(t('ready'),`<div class="feedback success"><i data-lucide="circle-check"></i>
        <div><h3 id="read-title"></h3><p>${t('noteCount',{count:song.notes.length})}　·　${timecode(song.length)}　·　${song.source}</p></div></div>
        <div class="notices">${[estimate,...warnings].filter(Boolean).map(()=>'<p></p>').join('')}</div>
        <div class="actions"><button id="review" class="secondary">${t('edit')}</button><button id="done" class="accent">${t('enterStudio')}</button></div>`)
      $('read-title').textContent=song.title
      const paragraphs=document.querySelectorAll('.notices p')
      ;[estimate,...warnings].filter(Boolean).forEach((m,i)=>paragraphs[i].textContent=m)
      $('done').onclick=dismiss
      $('review').onclick=review
    }catch(e){
      if(task.signal.aborted)return
      if(/\.pdf$/i.test(file.name)){
        console.warn('Pianora · 导入未完成',e)
        fail(isUserError(e)?e.message:t('sheetFailed'),()=>fileDialog(file,apply,review,again))
      }else if(/\.mp4$/i.test(file.name)&&e instanceof RangeError){
        fail(message(e),()=>fileDialog(file,apply,review,again))
      }else fail(message(e),again)
    }
  }
  if(/\.pdf$/i.test(file.name)){
    open(t('readPdf'),`<p class="file-info" id="source-name"></p>
      <p class="helper">${t('pdfHint')}</p>
      <form id="pdf-params">
        <label class="row-field">${t('bpm')}<input type="number" id="bpm" placeholder="${t('auto')}" min="24" max="260" step="1"></label>
        <p class="helper">${t('bpmHint')}</p>
        <label class="row-field">${t('firstPage')}<input type="number" id="pdf-first" min="1" step="1" placeholder="1"></label>
        <label class="row-field">${t('endPage')}<input type="number" id="pdf-last" min="1" step="1" placeholder="${t('lastPage')}"></label>
        <label class="row-field">${t('method')}<select id="pdf-method"><option value="auto">${t('automatic')}</option><option value="optical">${t('optical')}</option></select></label>
        <label class="read-keys"><input type="checkbox" id="pdf-roll" checked>${t('roll')}</label>
        <div class="actions"><button class="secondary" id="cancel" type="button">${t('cancel')}</button><button type="submit" class="accent">${t('startPdf')}</button></div>
      </form>`)
    $('source-name').textContent=file.name
    $('cancel').onclick=dismiss
    $('pdf-params').onsubmit=e=>{
      e.preventDefault()
      const tempo=field('bpm').valueAsNumber
      void run(tempo||80,'piano',{autoTempo:!tempo,first:field('pdf-first').valueAsNumber||undefined,
        last:field('pdf-last').valueAsNumber||undefined,optical:field('pdf-method').value==='optical',roll:field('pdf-roll').checked})
    }
  }else if(/\.mp4$/i.test(file.name)){
    open(t('readMp4'),`<p class="file-info" id="source-name"></p>
      <form id="audio-params">
        <label class="audio-option">
          <input type="radio" name="audio-mode" value="piano" id="mode-piano" checked>
          <span><b>${t('pianoMode')}</b><small>${t('pianoModeHint')}</small></span>
        </label>
        <label class="audio-option">
          <input type="radio" name="audio-mode" value="quick" id="mode-quick">
          <span><b>${t('quickMode')}</b><small>${t('quickModeHint')}</small></span>
        </label>
        <label class="read-keys"><input type="checkbox" id="read-score" checked>${t('readScore')}</label>
        <label class="read-keys"><input type="checkbox" id="read-keys" checked>${t('readKeys')}</label>
        <div class="field-grid">
          <label>${t('clipFrom')}<input id="clip-from" placeholder="0:00" autocomplete="off"></label>
          <label>${t('clipTo')}<input id="clip-to" placeholder="${t('videoEnd')}" autocomplete="off"></label>
        </div>
        <p class="helper">${t('clipHelp')}</p>
        <p id="clip-error" role="alert"></p>
        <div class="actions"><button class="secondary" id="cancel" type="button">${t('cancel')}</button><button type="submit" class="accent">${t('startMp4')}</button></div>
      </form>`)
    $('source-name').textContent=file.name
    $('cancel').onclick=dismiss
    $('audio-params').onsubmit=e=>{
      e.preventDefault()
      const start=clipTime(field('clip-from').value),end=clipTime(field('clip-to').value)
      if(Number.isNaN(start)||Number.isNaN(end)||end!==undefined&&end<=(start??0)){
        $('clip-error').textContent=t('clipInvalid')
        return
      }
      if(end!==undefined&&end-(start??0)>900){
        $('clip-error').textContent=t('clipLong')
        return
      }
      void run(80,field('mode-quick').checked?'quick':'piano',{
        readScore:field('read-score').checked,readKeys:field('read-keys').checked,start,end
      })
    }
  }else void run()
}

export function exportDialog(stage:Stage,plan:Plan,piano:Piano,rate:number,setBusy:(v:boolean)=>void){
  const song=plan.song
  open(t('exportVideo'),`<p class="file-info" id="file-name"></p>
    <form id="render-form">
      <div class="field-grid">
        <label>${t('resolution')}<select id="quality"><option value="720">${t('hd')}</option><option value="1080">${t('fullHD')}</option><option value="2160">${t('uhd')}</option></select></label>
        <label>${t('fps')}<select id="fps"><option value="30">30 FPS</option><option value="60">${t('smooth')}</option><option value="24">24 FPS</option></select></label>
        <label>${t('startSeconds')}<input id="from" type="number" value="0" step=".001" min="0" max="${song.length}" required></label>
        <label>${t('endSeconds')}<input id="to" type="number" value="${song.length.toFixed(3)}" step=".001" min=".1" max="${song.length.toFixed(3)}" required></label>
      </div>
      <label class="row-field">${t('sampling')}<select id="sampling"><option value="standard">${t('standard')}</option><option value="fine">${t('fine')}</option></select></label>
      <label class="row-field">${t('videoFormat')}<select id="format" disabled><option>${t('detecting')}</option></select></label>
      <p class="helper" id="render-info"></p>
      <p role="alert" id="render-error"></p>
      <div class="actions"><button type="button" id="cancel" class="secondary">${t('cancel')}</button><button type="submit" class="accent" disabled id="start-render"><i data-lucide="film"></i>${t('startRender')}</button></div>
    </form>`)
  $('file-name').textContent=trackTitle(song)
  const select=$<HTMLSelectElement>('format'),start=button('start-render'),quality=$<HTMLSelectElement>('quality')
  const from=field('from'),to=field('to'),fps=$<HTMLSelectElement>('fps'),sampling=$<HTMLSelectElement>('sampling')
  const width=()=>Number(quality.value)*16/9
  const info=()=>{
    const seconds=Math.max(0,(to.valueAsNumber-from.valueAsNumber)/rate)||0
    const duration=timecode(seconds)
    $('render-info').textContent=[t('renderInfo',{sound:t(piano.voice),speed:rate,duration}),
      fps.value==='60'?t('fpsHint'):'',
      t(quality.value==='2160'?'uhdHint':sampling.value==='fine'?'fineHint':'cameraAudio')].filter(Boolean).join(' ')
  }
  info()
  from.oninput=to.oninput=info
  sampling.onchange=info
  const detect=async()=>{
    start.disabled=select.disabled=true
    $('render-error').textContent=''
    const height=Number(quality.value),frameRate=Number(fps.value)
    const current=()=>select.isConnected && height===Number(quality.value) && frameRate===Number(fps.value)
    try {
      const gl=stage.renderer.getContext()
      const max=gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number
      if(width()>Math.min(max,stage.renderer.capabilities.maxTextureSize))throw new UserError(t('unsupportedSize'))
      const {formats}=await import('../export')
      const available=await formats(height*16/9,height,frameRate)
      if(!current())return
      const chosen=select.value
      select.replaceChildren(...available.map(kind=>new Option(
        kind==='mp4'?'MP4 · H.264 / AAC':'WebM · VP9 / Opus',kind)))
      if(available.includes(chosen))select.value=chosen
      if(!available.length) throw new UserError(t('unsupportedFormat'))
      start.disabled=select.disabled=false
      $('render-error').textContent=''
    }catch(e){
      if(current()){
        select.replaceChildren(new Option(t('unavailable'),''))
        $('render-error').textContent=message(e)
      }
    }
  }
  $('cancel').onclick=dismiss
  let samplingChoice=sampling.value
  fps.onchange=()=>{info();void detect()}
  quality.onchange=()=>{
    if(!sampling.disabled)samplingChoice=sampling.value
    sampling.disabled=quality.value==='2160'
    sampling.value=sampling.disabled?'fine':samplingChoice
    info()
    void detect()
  }
  void detect()
  $('render-form').onsubmit=async e=>{
    e.preventDefault()
    if(start.disabled)return
    const settings={
      width:width(),height:Number(quality.value),fps:Number(fps.value) as 24|30|60,
      from:from.valueAsNumber,to:to.valueAsNumber,rate,fine:sampling.value==='fine'
    }
    if((settings.to-settings.from)/rate<.1-1e-10){$('render-error').textContent=t('shortExport');return}
    start.disabled=true
    const format=select.value
    const task=new AbortController()
    const label=safeName(trackTitle(song))+' - Pianora.'+format
    const update=progress(t('exporting'),label,t('prepareVideo'),()=>task.abort())
    $('detail').textContent=t('renderLocal')
    const then=performance.now()
    let tick=0
    setBusy(true)
    try{
      const {renderMovie}=await import('../export')
      const result=await renderMovie(stage,plan,piano,settings,format,task.signal,fraction=>{
        if(task.signal.aborted)return
        const now=performance.now()
        if(now-tick<140 && fraction<1)return
        tick=now
        const estimate=(now-then)/1000*(1/fraction-1)
        update(fraction,fraction===1?t('mux'):fraction<.04?t('rendering'):t('renderTime',{time:timecode(estimate)}))
      })
      if(task.signal.aborted)return
      const url=URL.createObjectURL(result)
      open(t('videoReady'),`<video id="preview" playsinline controls></video>
        <p class="helper">${settings.width} × ${settings.height}　·　${settings.fps} FPS　·　${(result.size/1048576).toFixed(1)} MB</p>
        <div class="actions"><button class="secondary" id="return">${t('done')}</button>
        <a class="accent" id="download"><i data-lucide="download"></i>${t('download')}</a></div>`,()=>{
          const player=document.getElementById('preview') as HTMLVideoElement|null
          player?.pause()
          setTimeout(()=>URL.revokeObjectURL(url),60000)
        })
      $<HTMLVideoElement>('preview').src=url
      const a=$<HTMLAnchorElement>('download')
      a.href=url
      a.download=label
      $('return').onclick=dismiss
    }catch(e){
      if(!task.signal.aborted){
        console.error(e)
        fail(message(e),()=>exportDialog(stage,plan,piano,rate,setBusy))
      }
    }finally{setBusy(false)}
  }
}
