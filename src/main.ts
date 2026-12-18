import { Stage, defaults } from './stage/stage'
import { shutter } from './stage/camera'
import { arrange, type Plan } from './music/fingering'
import { clamp, score, upper } from './music/score'
import { demo, library, waltz } from './music/library'
import { Piano } from './music/sound'
import type { Voice } from './music/instrument'
import { $, button, control, field, message, modal, toast } from './ui/dom'
import { display, draggable, keyboard, settings, Timeline } from './ui/desk'
import { fileDialog, libraryDialog, help, exportDialog, examples } from './ui/dialogs'
import { editor } from './ui/editor'
import { setupLanguage } from './ui/language'
import { trackCredit, trackTitle } from './ui/track'
import { t } from './i18n'

const piano=new Piano(toast,at=>{time=at;pause()})
const voice=$<HTMLSelectElement>('voice')
const timeline=new Timeline()
const canvas=$<HTMLCanvasElement>('stage')
const player=$('player')
let stage:Stage|undefined
let plan:Plan
let time=0, rate=1, repeat=false
let rendering=false, loading=false, loaded=false
let version=0,request=0, volume=.78
let manualKey=0
let audition:Plan|undefined
let frame=0, invalid=true, requestedRoom=0, requestedArtist=0
let settle=0, refinement=0
// Direct links can cue the built-in demo. Never accept file paths or remote
// media via the URL and leave playback under the visitor's control.
const entry=new URLSearchParams(location.search)
const view=['side','hands','overhead','wide','auto'].indexOf(entry.get('view')??'')
const cue=Number(entry.get('t'))
const style={...defaults,view:view<0?defaults.view:view,labels:entry.get('labels')==='1'}
const rates=[.5,.75,1,1.25,1.5,2]
const initialRate=Number(entry.get('rate'))
if(rates.includes(initialRate))rate=initialRate
const keysShow=keyboard(midi=>{
  if(!plan||rendering)return
  pause()
  audition=arrange(score({title:'试听',by:'',source:'MIDI',bpm:120,
    notes:[{midi,at:0,off:.54,tail:.63,velocity:.75,hint:midi<60?'L':'R'}]}))
  invalidate()
  manualKey=window.setTimeout(()=>{audition=undefined;invalidate()},560)
  void piano.audition(midi).catch(e=>toast(message(e)))
})

function playingButton(){
  control('play',loading?'LoaderCircle':piano.playing?'Pause':'Play',
    t(loading?'cancelLoad':piano.playing?'pause':'play'),loading)
  player.classList.toggle('is-playing',piano.playing)
}
function enable(){
  button('play').disabled=!plan||rendering
  button('edit').disabled=!plan||rendering
  button('export').disabled=!loaded||!plan||rendering||requestedArtist!==style.artist||stage?.room.index!==style.room
  button('import').disabled=rendering
  voice.disabled=rendering||!plan
}
function invalidate(){
  clearTimeout(settle)
  cancelAnimationFrame(refinement)
  canvas.removeAttribute('data-resolved')
  invalid=true
  if(!frame && !rendering)frame=requestAnimationFrame(draw)
}
// Once the transport and camera settle, refine fine lines without combining
// different instants of the gesture. One sample per animation frame keeps
// input responsive. Normal playback and all seeks cancel the pending work.
function refine(still:Stage,score:Plan,t:number){
  const samples=shutter(score,t,still.style.view,0,t,t)
  let index=0
  const sample=()=>{
    if(rendering||invalid||!loaded||piano.playing||audition||scrubbing)return
    still.render(score,t,samples[index++])
    if(index<samples.length)refinement=requestAnimationFrame(sample)
    else canvas.setAttribute('data-resolved','')
  }
  settle=window.setTimeout(()=>{refinement=requestAnimationFrame(sample)},140)
}
// Reduce the cost of the reflection and lens passes only while the
// transport is running. Leave room for slow devices without reducing the
// sampling rate of the hand solver, labels, paused frames or encodes.
let lastFrame=0,preview=2,samples:number[]=[]
function previewQuality(){
  const now=performance.now()
  const ms=now-lastFrame
  lastFrame=now
  if(ms>1 && ms<180)samples.push(ms)
  if(samples.length>=21){
    const median=samples.sort((a,b)=>a-b)[10]
    if(median>40)preview=3
    else if(median>30 && preview===1)preview=2
    else if(median<20 && preview>1)preview--
    samples=[]
  }
  return preview
}
function draw(){
  frame=0
  if(rendering||!plan)return
  if(piano.playing){
    time=piano.time
    if(time>=plan.song.length-.001){
      pause()
      if(repeat){time=0;void play()}
    }
  }
  if(piano.playing || invalid){
    timeline.render(time)
    const active=audition??plan,at=audition ? .03 : time
    if(loaded && stage){
      stage.live=piano.playing?previewQuality():loading?preview:0
      const states=stage.render(active,at)
      keysShow(states.flatMap(s=>s?.active?[s.n]:[]))
      if(!piano.playing&&!loading&&!audition&&!scrubbing)refine(stage,active,at)
    }else keysShow(active.strikes.filter(n=>n.at<=at && n.lift>at))
  }
  invalid=false
  if(piano.playing)frame=requestAnimationFrame(draw)
}
function resize(){
  if(rendering)return
  if(stage && loaded){
    const density=Math.min(devicePixelRatio||1,1.8,2048/Math.max(canvas.clientWidth,1))
    stage.resize(canvas.clientWidth*density,canvas.clientHeight*density)
  }
  if(plan)timeline.resize(plan.song)
  invalidate()
}
new ResizeObserver(resize).observe($('screen'))
new ResizeObserver(resize).observe($('wave'))
window.addEventListener('resize',resize)

function pause(){
  if(stage)stage.live=0
  lastFrame=0
  samples=[]
  clearTimeout(manualKey)
  audition=undefined
  ++version
  if(piano.playing)time=piano.time
  piano.stop()
  loading=false
  playingButton()
  invalidate()
}
async function play(){
  if(!plan||rendering)return
  if(audition)pause()
  if(time>=plan.song.length-.005)time=0
  const ticket=++version
  loading=true
  playingButton()
  // Allocate live shadow, mirror and index buffers while samples load,
  // before the first audible notes of a fast opening.
  invalidate()
  try{
    await piano.start(plan.song,time,rate)
  }catch(e){if(ticket===version)toast(message(e))}
  finally{if(ticket===version){loading=false;playingButton();invalidate()}}
}
function toggle(){
  if(piano.playing||loading)pause()
  else void play()
}
function move(to:number,keep=false){
  if(!plan||rendering)return
  const active=(piano.playing||loading)&&keep
  if(piano.playing||loading||audition)pause()
  time=clamp(to,0,plan.song.length)
  timeline.render(time)
  invalidate()
  if(active)void play()
}
function step(direction:number){
  if(!plan)return
  const end=plan.strikes
  const i=upper(end,time+(direction>0?.031:-.027),n=>n.at)+(direction>0?0:-1)
  const dest=i<0?0:i>=end.length?plan.song.length:end[i].at+.007
  move(dest,piano.playing)
}
function songLabels(){
  const title=plan?trackTitle(plan.song):t('elise')
  $('title').textContent=title
  if(plan)$('composer').textContent=trackCredit(plan.song)
  $('songs').title=title+' · '+t('changeSong')
}
function setPlan(newPlan:Plan,at=0){
  ++request
  pause()
  const old=plan?.song
  plan=newPlan
  const original=$<HTMLOptionElement>('recording')
  original.hidden=original.disabled=!plan.song.recording
  if(plan.song.recording&&plan.song.recording!==old?.recording){
    piano.voice='original'
  }else if(piano.voice==='original'){
    const notes=plan.song.notes
    if(!plan.song.recording)piano.voice='grand'
    else if(notes.length!==old.notes.length||notes.some((n,i)=>{
      const a=old.notes[i]
      return n.midi!==a.midi||Math.abs(n.at-a.at)>.001||Math.abs(n.tail-a.tail)>.001||
        Math.abs(n.off-a.off)>.001||Math.round(n.velocity*127)!==Math.round(a.velocity*127)
    })){
      piano.voice='grand'
      toast(t('notesChanged'))
    }
  }
  voice.value=piano.voice
  songLabels()
  time=clamp(at,0,plan.song.length)
  timeline.resize(plan.song)
  enable()
  invalidate()
}
function edit(){
  if(rendering||!plan)return
  pause()
  editor(plan,time,piano,setPlan)
}
function chooseFile(f:File){
  if(rendering)return
  pause()
  ++request
  fileDialog(f,setPlan,edit,choose)
}
function choose(){
  if(rendering)return
  pause()
  libraryDialog(setPlan,plan?.song??waltz(),chooseFile)
}

voice.onchange=()=>{
  const resume=piano.playing||loading
  pause()
  piano.voice=voice.value as Voice
  if(resume)void play()
}
$('play').onclick=toggle
$('back').onclick=()=>step(-1)
$('next').onclick=()=>step(1)
$('loop').onclick=()=>{
  repeat=!repeat
  $('loop').setAttribute('aria-pressed',String(repeat))
  toast(t(repeat?'loopOn':'loopOff'))
}
let wasPlaying=false,scrubbing=false
const seek=field('seek')
seek.onpointerdown=()=>{
  wasPlaying=piano.playing||loading
  scrubbing=true
  if(wasPlaying)pause()
}
seek.oninput=()=>move(seek.valueAsNumber/1000,!scrubbing)
function release(){
  if(!scrubbing)return
  scrubbing=false
  if(wasPlaying)void play()
  else invalidate()
  wasPlaying=false
}
window.addEventListener('pointerup',release)
window.addEventListener('pointercancel',release)
const list=document.querySelector<HTMLElement>('.speed-list')!
function rateMenu(show=false){
  list.hidden=!show
  button('rate').setAttribute('aria-expanded',String(show))
}
$('rate').onclick=()=>rateMenu(list.hidden)
for(const v of rates){
  const b=document.createElement('button')
  b.textContent=(Number.isInteger(v)?v.toFixed(1):v)+'×'
  if(v===rate)$('rate').textContent=b.textContent
  b.setAttribute('aria-pressed',String(rate===v))
  b.onclick=()=>{
    rateMenu()
    rate=v
    for(const option of list.children)option.setAttribute('aria-pressed',String(option===b))
    $('rate').textContent=b.textContent
    if(piano.playing||loading){pause();void play()}
  }
  list.append(b)
}
document.addEventListener('click',e=>{
  if(!(e.target as Element).closest('.speed-control'))rateMenu()
})
function setVolume(v:number){
  field('volume').value=String(v*100)
  field('volume').style.setProperty('--pct',v*100+'%')
  if(v>0)volume=v
  piano.setVolume(v)
  volumeLabel()
}
function volumeLabel(){
  const audible=field('volume').valueAsNumber>0
  control('mute',audible?'Volume2':'VolumeX',t(audible?'mute':'unmute'))
}
field('volume').oninput=()=>setVolume(field('volume').valueAsNumber/100)
$('mute').onclick=()=>setVolume(field('volume').valueAsNumber?0:volume)

const expanded=()=>!!document.fullscreenElement || player.classList.contains('full-window')
function fullLabel(){
  control('full',expanded()?'Minimize':'Maximize',t(expanded()?'exitFull':'full'))
}
function reflectFull(){
  fullLabel()
  resize()
}
async function full(){
  if(document.fullscreenElement) await document.exitFullscreen()
  else if(player.classList.contains('full-window'))player.classList.remove('full-window')
  else {
    try{await player.requestFullscreen()}
    catch{player.classList.add('full-window')}
  }
  reflectFull()
}
document.addEventListener('fullscreenchange',reflectFull)
$('full').onclick=()=>void full()
$('songs').onclick=()=>{if(expanded())void full();choose()}
$('help').onclick=()=>{pause();help()}
$('edit').onclick=edit
$('export').onclick=()=>{
  if(!loaded||!stage||!plan||rendering)return
  pause()
  exportDialog(stage,plan,piano,rate,v=>{
    rendering=v
    enable()
    if(!v)resize()
  })
}
$('import').onclick=choose
field('file').onchange=()=>{
  const f=field('file').files?.[0]
  field('file').value=''
  if(f)chooseFile(f)
}

const drop=document.querySelector<HTMLElement>('.dropzone')!
window.addEventListener('dragover',e=>{
  if(!e.dataTransfer?.types.includes('Files'))return
  e.preventDefault()
  if(!modal().open&&!rendering)drop.hidden=false
})
window.addEventListener('dragleave',e=>{if(!e.relatedTarget)drop.hidden=true})
window.addEventListener('drop',e=>{
  e.preventDefault()
  drop.hidden=true
  const f=e.dataTransfer?.files[0]
  if(f&&!rendering&&(!modal().open||document.getElementById('browse')))chooseFile(f)
})

function cameraHint(key:'rotate'|'restoreView'){
  const hint=$('restore').querySelector('span')!
  hint.dataset.i18n=key
  hint.textContent=t(key)
}
function restore(){
  stage?.reset()
  cameraHint('rotate')
  invalidate()
}
function options(){
  display({...style,artist:requestedArtist})
  for(const [i,b] of Array.from($('artists').children).entries())
    b.setAttribute('aria-busy',String(i===requestedArtist && i!==style.artist))
  enable()
}
function update(){
  options()
  if(stage)Object.assign(stage.style,style)
  invalidate()
}
async function artist(i:number){
  requestedArtist=i
  options()
  if(!stage||!loaded||i===style.artist)return
  try{
    await stage.prepareArtist(i)
    if(requestedArtist===i){
      style.artist=i
      update()
    }
  }catch{
    if(requestedArtist===i){
      requestedArtist=style.artist
      options()
      toast(t('artistError'))
    }
  }
}
async function room(i:number){
  requestedRoom=i
  style.room=i
  update()
  if(!stage||!loaded)return
  try{await stage.room.set(i);enable();invalidate()}
  catch(e){
    if(requestedRoom===i){
      style.room=stage.room.index
      update()
      toast(message(e))
    }
  }
}
settings((option,i)=>{
  if(rendering)return
  if(option==='room'){void room(i);return}
  if(option==='artist'){void artist(i);return}
  restore()
  style.view=i
  update()
},(key,v)=>{
  style[key]=v
    if(key==='highlight')options()
  else update()
})
$('reset').onclick=()=>{
  if(rendering)return
  Object.assign(style,defaults)
  voice.value=plan?.song.recording?'original':'grand'
  if(voice.value!==piano.voice)voice.dispatchEvent(new Event('change'))
  requestedArtist=defaults.artist
  restore()
  void room(0)
  toast(t('resetDone'))
}
draggable(canvas,(x,y,zoom)=>{
  if(rendering||!loaded)return
  stage?.adjust(x,y,zoom)
  cameraHint('restoreView')
  invalidate()
},restore)

window.addEventListener('keydown',e=>{
  if(modal().open || rendering || e.altKey || e.metaKey || e.ctrlKey)return
  const tag=(e.target as HTMLElement).tagName
  if(e.key==='Escape'){
    rateMenu()
    if(player.classList.contains('full-window'))void full()
    return
  }
  if(['SELECT','INPUT','TEXTAREA'].includes(tag))return
  if(e.code==='Space' && tag!=='BUTTON'){e.preventDefault();toggle()}
  if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
    e.preventDefault();move(time+(e.key==='ArrowLeft'?-5:5),true)
  }
  if(e.code==='Comma'||e.code==='Period'){
    e.preventDefault()
    // Inspect one 60 Hz pose at a time in score time, independent of rate.
    // Step from the actual playhead, including when pausing mid-run.
    const here=piano.playing?piano.time:time
    move(here+(e.code==='Comma'?-1:1)/60)
  }
  if(e.key.toLowerCase()==='f')void full()
})
let modelProgress:number|undefined
function stageLabels(){
  if(!$('stage-error').hidden)$('stage-error').innerHTML=t('stageError')+examples()
  $('stage-progress').textContent=modelProgress===undefined?t('loadStage'):
    modelProgress<100?t('loadModels',{percent:modelProgress}):t('lighting')
}
function stageFailure(err:unknown){
  console.error(err)
  loaded=false
  enable()
  $('loading').hidden=true
  $('stage-error').hidden=false
  stageLabels()
}
canvas.addEventListener('webglcontextlost',e=>{
  e.preventDefault()
  pause()
  stageFailure(new Error('WebGL context lost'))
})
async function init(){
  display(style)
  const id=request
  const piece=library.findIndex(item=>item.name===entry.get('piece'))
  const song=demo(Math.max(0,piece)).catch(()=>waltz())
  const scene=async()=>{
    try{
      stage=new Stage(canvas)
      await stage.init(p=>{
        modelProgress=p
        stageLabels()
      })
      loaded=true
      if(requestedArtist!==style.artist)void artist(requestedArtist)
      if(style.room!==stage.room.index)await room(style.room)
      update()
      resize()
      enable()
      $('loading').hidden=true
      canvas.classList.add('ready')
    }catch(e){stageFailure(e)}
  }
  void scene()
  const current=await song
  if(!plan || id===request)setPlan(arrange(current),Number.isFinite(cue)?cue:0)
}
setupLanguage(()=>{
  songLabels()
  playingButton()
  volumeLabel()
  fullLabel()
  stageLabels()
})
void init()
