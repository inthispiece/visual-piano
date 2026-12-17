import { readSong, type ImportOptions } from '../input/import'
import { clipTime, type AudioMode } from '../input/audio'
import { library, demo } from '../music/library'
import { arrange, fingerConflict, type Plan } from '../music/fingering'
import { safeName, timecode, type Song } from '../music/score'
import { type Stage } from '../stage/stage'
import { type Piano } from '../music/sound'
import { $, button, field, open, dismiss, progress, fail, message, toast } from './dom'

const videoBase=import.meta.env.BASE_URL+(import.meta.env.DEV?'docs/':'samples/')

export function examples(){
  return `<span class="examples"><a href="${videoBase}elise-opening.mp4" target="_blank" rel="noopener">自动运镜 · 13 秒</a>
    <a href="${videoBase}elise-hands.mp4" target="_blank" rel="noopener">手部特写 · 8 秒</a>
    <a href="${videoBase}etude-hands.mp4" target="_blank" rel="noopener">快速跑动 · 60 帧</a></span>`
}

export function help(){
  open('使用指南',`<div class="guide">
    <section><h3>1　导入一首曲子</h3>
    <p><b>MIDI</b> 直接读取音符、速度变化和延音踏板。多乐器文件优先选择钢琴音轨。</p>
    <p><b>MP4</b> 每次最多识别 15 分钟。合辑可填写起止时间。黑白翻页谱会按上下谱表和连续音型分手，固定的双色 88 键可提供亮键提示。画面不清或对不齐时按音轨估计。播放和导出默认保留原声。修改音高、时值或力度后可在「音源」里切回原声。</p>
    <p><b>PDF</b> 自动读取内嵌 MIDI 或数字谱面的音符，扫描谱会切换为本地图像识别。可以先试读一页，遇到错音也可手动选择「图像识别」。复杂声部、连音及反复记号需要复核。暂不支持简谱和手写谱。</p></section>
    <section><h3>2　查看指法与校对</h3>
    <p>「三角钢琴」按力度选用八档击弦录音，包含松键声和琴弦共鸣。「轻量钢琴」适合网络较慢时使用。选择「手部特写」或「键盘俯视」。打开「指法标记」可以看到左右手和指号，拇指为 1，小指为 5。点击实时键盘可试听单音。高亮只出现在下方实时键盘，场景中的琴键只做机械运动。</p>
    <p>看一段<a href="${videoBase}fingering-study.mp4" target="_blank" rel="noopener">右手音阶慢放对比</a>，观察拇指如何在掌下移到下一个位置。暂停时用逗号和句号键可前后微调。</p>
    <p>在「校对音符」中可修改音高、时值、力度和优先用手。点击相邻指法可逐音试听。选定「优先指法」后，周围的指法会一起重算。遇到跨度或占指冲突时，点击「待检查」查看实际安排。另存的 MIDI 会保留手动指定的指法，供本站重新读取。</p></section>
    <section><h3>3　导出演奏</h3>
    <p>选择「自动运镜」可以随乐句切换机位。导出视频保留演奏画面、镜头设置和选定的声音，不含下方键盘。「精细」模式会多次采样，减少细线闪烁，让快速动作略带运动模糊。导出期间请保持页面打开。</p>
    <p>想看清快速换指，可以选择每秒 60 帧。即使预览偶有卡顿，导出时也会按所选帧率逐帧计算。</p>
    <p>查看 1080p 演奏样片${examples()}</p></section>
    <div class="shortcuts"><span><kbd>空格</kbd> 播放 / 暂停</span><span><kbd>←</kbd> <kbd>→</kbd> 快退 / 快进</span><span><kbd>,</kbd> <kbd>.</kbd> 前后微调 1/60 秒</span><span><kbd>F</kbd> 全屏</span></div>
    <p class="helper">文件在本机处理，刷新后需重新导入。<a href="https://github.com/inthispiece/visual-piano" target="_blank" rel="noopener">源代码</a> · <a href="https://github.com/inthispiece/visual-piano/blob/main/CREDITS.md" target="_blank" rel="noopener">素材署名</a></p>
    <p class="helper">钢琴音源 · Salamander Grand Piano, Alexander Holm（<a href="https://creativecommons.org/licenses/by/3.0/" target="_blank" rel="noopener">CC BY 3.0</a>）。识谱模型 · <a href="https://github.com/liebharc/homr" target="_blank" rel="noopener">homr contributors</a>（<a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener">CC BY-SA 4.0</a>）。</p>
    <p class="helper">钢琴识别 · <a href="https://doi.org/10.5281/zenodo.4034264" target="_blank" rel="noopener">Qiuqiang Kong</a>（<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>，已转为量化 ONNX）。快速识别 · Spotify Basic Pitch。</p>
  </div>`)
}

type Apply=(plan:Plan,time?:number)=>void
export function libraryDialog(apply:Apply,current:Song,importFile:(file:File)=>void){
  open('导入曲目',`<button class="drop-target" id="browse">
      <span><i data-lucide="file-up"></i></span>
      <b>点击选择文件，或拖放到这里</b>
      <small>MIDI 音符　·　MP4 视频　·　PDF 五线谱</small>
    </button>
    <p class="privacy"><i data-lucide="shield-check"></i>文件仅在当前浏览器中处理</p>
    <h3>示范曲目</h3>
    <div class="track-list">${library.map((item,i)=>`<button data-song="${i}">
      <span class="miniature"><i data-lucide="music-2"></i></span><span><b>${item.title}</b><small>${item.by} · ${item.work}</small></span>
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
    const report=progress('导入曲目',file.name,'准备读取',()=>task.abort())
    $('detail').textContent=/\.pdf$/i.test(file.name)?'优先直接读取谱面。需要图像识别时才会下载约 87 MB 模型，文件留在本机。'
      :/\.mp4$/i.test(file.name) && mode==='piano'?'精细识别在本机运行。请保持页面打开，完成后会自动安排双手指法。'
      :'处理完成后会自动生成双手指法。'
    try{
      const song=await readSong(file,bpm,report,task.signal,mode,options)
      if(task.signal.aborted)return
      const plan=arrange(song)
      dismiss()
      apply(plan)
      const warnings=[...song.notices]
      const handChanges=plan.strikes.filter(n=>n.finger>=0&&n.hint&&n.side!==n.hint).length
      if(handChanges)warnings.push(handChanges+' 个音符因跨度或双手位置冲突调整了用手，可在校对中查看。')
      if(plan.unassigned) warnings.push(plan.unassigned+' 个音符超出双手可及范围，保留声音和下方键盘提示，场景中没有手指按下的键保持原位。')
      const conflicts=plan.strikes.filter(fingerConflict).length
      if(conflicts)warnings.push(conflicts+' 个音符的优先指法有冲突，已自动调整，可在校对中查看。')
      if(plan.shortened) warnings.push(plan.shortened+' 个音符为换指提前离键，声音保留至原时值。')
      if(song.source==='MIDI' && !warnings.length){toast('已载入 '+song.notes.length+' 个音符');return}
      const estimate=song.source==='MIDI' || song.by==='PDF 内嵌 MIDI'?'':'自动识别可能出现错音或漏音，建议试听并校对。'
      open('演奏已生成',`<div class="feedback success"><i data-lucide="circle-check"></i>
        <div><h3 id="read-title"></h3><p>${song.notes.length} 个音符　·　${timecode(song.length)}　·　${song.source}</p></div></div>
        <div class="notices">${[estimate,...warnings].filter(Boolean).map(()=>'<p></p>').join('')}</div>
        <div class="actions"><button id="review" class="secondary">校对音符</button><button id="done" class="accent">进入演奏室</button></div>`)
      $('read-title').textContent=song.title
      const paragraphs=document.querySelectorAll('.notices p')
      ;[estimate,...warnings].filter(Boolean).forEach((m,i)=>paragraphs[i].textContent=m)
      $('done').onclick=dismiss
      $('review').onclick=review
    }catch(e){
      if(task.signal.aborted)return
      if(/\.pdf$/i.test(file.name)){
        console.warn('Pianora · 导入未完成',e)
        fail(e instanceof Error&&/[\u4e00-\u9fff]/.test(e.message)?e.message:'乐谱处理失败，请尝试分段导入或切换识谱方式。',()=>fileDialog(file,apply,review,again))
      }else if(/\.mp4$/i.test(file.name)&&e instanceof RangeError){
        fail(message(e),()=>fileDialog(file,apply,review,again))
      }else fail(message(e),again)
    }
  }
  if(/\.pdf$/i.test(file.name)){
    open('识别 PDF 乐谱',`<p class="file-info" id="source-name"></p>
      <p class="helper">优先读取内嵌 MIDI 或制谱软件的音符。扫描谱会在本机逐行识别，首次需下载约 87 MB 模型。按谱面顺序演奏。</p>
      <form id="pdf-params">
        <label class="row-field">每分钟拍数（BPM）<input type="number" id="bpm" placeholder="自动" min="24" max="260" step="1"></label>
        <p class="helper">留空时读取开头的四分音符速度记号。未标注或使用图像识别时按 80 BPM 演奏。</p>
        <label class="row-field">起始页<input type="number" id="pdf-first" min="1" step="1" placeholder="1"></label>
        <label class="row-field">结束页<input type="number" id="pdf-last" min="1" step="1" placeholder="末页"></label>
        <label class="row-field">识谱方式<select id="pdf-method"><option value="auto">自动选择</option><option value="optical">图像识别</option></select></label>
        <label class="read-keys"><input type="checkbox" id="pdf-roll" checked>双手无法同时按全和弦时，让低音稍微先弹</label>
        <div class="actions"><button class="secondary" id="cancel" type="button">取消</button><button type="submit" class="accent">开始识谱</button></div>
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
    open('识别 MP4 演奏',`<p class="file-info" id="source-name"></p>
      <form id="audio-params">
        <label class="audio-option">
          <input type="radio" name="audio-mode" value="piano" id="mode-piano" checked>
          <span><b>钢琴精细识别</b><small>适合钢琴独奏、快速音阶及和弦。首次下载约 21 MB，整曲处理可能需要几分钟。</small></span>
        </label>
        <label class="audio-option">
          <input type="radio" name="audio-mode" value="quick" id="mode-quick">
          <span><b>快速识别</b><small>适合快速试听旋律，密集和弦与弱音可能有遗漏。</small></span>
        </label>
        <label class="read-keys"><input type="checkbox" id="read-score" checked>跟随画面中的钢琴谱分手（支持黑白翻页谱）</label>
        <label class="read-keys"><input type="checkbox" id="read-keys" checked>用固定的双色 88 键键盘辅助分手</label>
        <div class="field-grid">
          <label>起点（分:秒）<input id="clip-from" placeholder="0:00" autocomplete="off"></label>
          <label>终点（分:秒）<input id="clip-to" placeholder="视频末尾" autocomplete="off"></label>
        </div>
        <p class="helper">每段最长 15 分钟，也可输入秒数。谱面与录音对齐后按声部分手，其他部分按音轨估计。播放和导出默认保留原声。</p>
        <p id="clip-error" role="alert"></p>
        <div class="actions"><button class="secondary" id="cancel" type="button">取消</button><button type="submit" class="accent">开始识别</button></div>
      </form>`)
    $('source-name').textContent=file.name
    $('cancel').onclick=dismiss
    $('audio-params').onsubmit=e=>{
      e.preventDefault()
      const start=clipTime(field('clip-from').value),end=clipTime(field('clip-to').value)
      if(Number.isNaN(start)||Number.isNaN(end)||end!==undefined&&end<=(start??0)){
        $('clip-error').textContent='请填写有效的起止时间，终点需晚于起点。例如 1:30.5 或 90.5。'
        return
      }
      if(end!==undefined&&end-(start??0)>900){
        $('clip-error').textContent='所选片段超过 15 分钟，请缩短时间范围。'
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
  open('导出视频',`<p class="file-info" id="file-name"></p>
    <form id="render-form">
      <div class="field-grid">
        <label>清晰度<select id="quality"><option value="720">高清 720p</option><option value="1080">全高清 1080p</option><option value="2160">4K 超高清 2160p</option></select></label>
        <label>帧率<select id="fps"><option value="30">30 FPS</option><option value="60">60 FPS · 流畅</option><option value="24">24 FPS</option></select></label>
        <label>起点（秒）<input id="from" type="number" value="0" step=".001" min="0" max="${song.length}" required></label>
        <label>终点（秒）<input id="to" type="number" value="${song.length.toFixed(3)}" step=".001" min=".1" max="${song.length.toFixed(3)}" required></label>
      </div>
      <label class="row-field">画面采样<select id="sampling"><option value="standard">标准 · 清晰定格</option><option value="fine">精细 · 5 次采样</option></select></label>
      <label class="row-field">视频格式<select id="format" disabled><option>检测中…</option></select></label>
      <p class="helper" id="render-info"></p>
      <p role="alert" id="render-error"></p>
      <div class="actions"><button type="button" id="cancel" class="secondary">取消</button><button type="submit" class="accent" disabled id="start-render"><i data-lucide="film"></i>开始导出</button></div>
    </form>`)
  $('file-name').textContent=song.title
  const select=$<HTMLSelectElement>('format'),start=button('start-render'),quality=$<HTMLSelectElement>('quality')
  const from=field('from'),to=field('to'),fps=$<HTMLSelectElement>('fps'),sampling=$<HTMLSelectElement>('sampling')
  const width=()=>Number(quality.value)*16/9
  const info=()=>{
    const source=piano.voice==='original'?'MP4 原声':piano.voice==='light'?'轻量钢琴':'三角钢琴'
    $('render-info').textContent=source+' · 当前演奏速度 '+rate+'×，预计视频时长 '+timecode(Math.max(0,(to.valueAsNumber-from.valueAsNumber)/rate)||0)+'。'+
      (fps.value==='60'?'60 帧适合观察快速换指，导出所需时间更长。':'')+(quality.value==='2160'?'4K 使用精细采样，需要较多显存。建议先试导出几秒。':sampling.value==='fine'?'精细模式会柔化快速动作，渲染耗时约为标准模式的 5 倍。':'保留当前镜头及钢琴音轨。')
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
      if(width()>Math.min(max,stage.renderer.capabilities.maxTextureSize))throw Error('图形设备不支持该尺寸，请降低分辨率。')
      const {formats}=await import('../export')
      const available=await formats(height*16/9,height,frameRate)
      if(!current())return
      const chosen=select.value
      select.replaceChildren(...available.map(kind=>new Option(
        kind==='mp4'?'MP4 · H.264 / AAC':'WebM · VP9 / Opus',kind)))
      if(available.includes(chosen))select.value=chosen
      if(!available.length) throw Error('该设备不支持当前编码设置。请降低帧率或分辨率，或使用新版 Chrome / Edge。')
      start.disabled=select.disabled=false
      $('render-error').textContent=''
    }catch(e){
      if(current()){
        select.replaceChildren(new Option('不可用',''))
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
    if((settings.to-settings.from)/rate<.1-1e-10){$('render-error').textContent='请检查起止时间，导出片段至少需要 0.1 秒。';return}
    start.disabled=true
    const format=select.value
    const task=new AbortController()
    const label=safeName(song.title)+' - Pianora.'+format
    const update=progress('正在导出',label,'准备音轨与画面',()=>task.abort())
    $('detail').textContent='正在本机逐帧渲染。请保持当前页面打开。'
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
        update(fraction,fraction===1?'合并音画':fraction<.04?'渲染画面':'渲染画面 · 预计剩余 '+timecode(estimate))
      })
      if(task.signal.aborted)return
      const url=URL.createObjectURL(result)
      open('视频已生成',`<video id="preview" playsinline controls></video>
        <p class="helper">${settings.width} × ${settings.height}　·　${settings.fps} FPS　·　${(result.size/1048576).toFixed(1)} MB</p>
        <div class="actions"><button class="secondary" id="return">完成</button>
        <a class="accent" id="download"><i data-lucide="download"></i>保存视频</a></div>`,()=>{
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
