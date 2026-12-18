import { $, field, icons } from './dom'
import { clamp, keys, pitch, timecode, type Song } from '../music/score'
import type { Strike } from '../music/fingering'
import { artists, highlight, views, type Appearance } from '../stage/stage'
import { rooms } from '../stage/room'
import { t, type Key } from '../i18n'

type Selection='artist'|'room'|'view'
const switches=['highlight','depth','labels'] as const
const groups={artist:'artists',room:'rooms',view:'views'}

export function settings(change:(option:Selection,value:number)=>void, effects:(name:typeof switches[number],v:boolean)=>void){
  const fill=(kind:Selection,choices:readonly Key[])=>{
    const el=$(groups[kind])
    for(const [i,name] of choices.entries()){
      const b=document.createElement('button')
      const camera=['camera','hand','rows-2','scan','film'][i]
      if(kind==='view' && i===4){
        b.className='director'
        b.dataset.title='directorTitle'
      }
      b.classList.toggle('choice',kind!=='view')
      const label=`<span data-i18n="${name}"></span>`
      b.innerHTML=kind==='view'?`<i data-lucide="${camera}"></i>${label}`:
        `<span class="thumb"><img draggable="false" src="${import.meta.env.BASE_URL}gallery/${kind}${i}.webp?v=thumb4" alt=""><span class="tick"><i data-lucide="check"></i></span></span>${label}`
      b.onclick=()=>change(kind,i)
      el.append(b)
    }
  }
  fill('artist',artists)
  fill('room',rooms.map(r=>r.name))
  fill('view',views)
  for (const name of switches) field(name).onchange=()=>effects(name,field(name).checked)
  icons()
}
export function display(state:Appearance){
  for(const option of Object.keys(groups) as Selection[]){
    Array.from($(groups[option]).children).forEach((b,i)=>b.setAttribute('aria-pressed',String(i===state[option])))
  }
  for (const id of switches)field(id).checked=state[id]
  $('keys').classList.toggle('lit',state.highlight)
}

export function keyboard(audition:(midi:number)=>void){
  const buttons=keys.map(k=>{
    const b=document.createElement('button')
    b.className=k.black?'black':'white'
    b.dataset.midi=String(k.pitch)
    b.style.left=(100*((k.x+.611)/1.222-(k.black?.0058:1/104)))+'%'
    b.title=pitch(k.pitch)
    b.setAttribute('aria-label',t('playKey',{pitch:b.title}))
    b.tabIndex=k.pitch===60?0:-1
    if(k.pitch%12===0)b.textContent=b.title
    b.onclick=()=>audition(k.pitch)
    b.onkeydown=e=>{
      if(!['ArrowLeft','ArrowRight'].includes(e.key))return
      e.stopPropagation();e.preventDefault()
      const index=clamp(k.pitch-21+(e.key==='ArrowRight'?1:-1),0,87)
      b.tabIndex=-1
      buttons[index].tabIndex=0
      buttons[index].focus()
      audition(index+21)
    }
    $('keys').append(b)
    return b
  })
  let active:number[]=[],signature=''
  return (notes:Strike[])=>{
    const next=notes.map(n=>n.side+n.midi).join('.')
    if(next===signature) return
    signature=next
    for(const i of active) buttons[i].classList.remove('active')
    active=[]
    const panel=$('pressed')
    panel.replaceChildren()
    for(const n of notes){
      const i=n.midi-21
      const key=buttons[i]
      key.classList.add('active')
      key.style.setProperty('--hand',highlight[n.side])
      active.push(i)
      const ref=document.createElement('span')
      ref.style.color=highlight[n.side]
      ref.textContent=pitch(n.midi)
      panel.append(ref)
    }
  }
}

export class Timeline {
  private canvas=$<HTMLCanvasElement>('wave')
  private ctx=this.canvas.getContext('2d')!
  private heights:number[]=[]
  private length=0
  private current=-1
  private indicator=$('seek-indicator')
  private clock=$('current')
  private seek=field('seek')
  private tip=$('hover-time')
  constructor(){
    this.seek.onpointermove=e=>{
      const rect=this.seek.getBoundingClientRect()
      const position=clamp((e.clientX-rect.left)/rect.width)
      this.tip.hidden=false
      this.tip.style.left=position*100+'%'
      this.tip.textContent=timecode(this.length*position)
    }
    this.seek.onpointerleave=this.seek.onpointerup=()=>{this.tip.hidden=true}
  }
  resize(song:Song){
    const w=this.canvas.clientWidth,h=this.canvas.clientHeight
    const dpr=Math.min(2,devicePixelRatio||1)
    this.canvas.width=Math.max(1,Math.round(w*dpr))
    this.canvas.height=Math.max(1,Math.round(h*dpr))
    this.length=song.length
    this.seek.max=String(Math.ceil(this.length*1000))
    $('duration').textContent=timecode(song.length)
    const count=Math.max(8,Math.floor(w/(w>450?4:3)))
    const bars=Array(count).fill(0)
    for(const n of song.notes){
      const ix=Math.min(count-1,Math.floor(n.at*count/song.length))
      bars[ix]+=n.velocity**1.5
      const end=Math.floor(n.off*count/song.length)
      for(let j=ix+1;j<=end && j<bars.length;j++){
        bars[j]+=n.velocity*.33*Math.exp(-(j-ix)*song.length/count*1.6)
      }
    }
    const max=Math.max(1,...bars)
    this.heights=bars.map(x=>.11+.89*Math.pow(x/max,.58))
    this.current=-1
  }
  render(t:number){
    if(this.current===t || !this.length) return
    this.current=t
    this.seek.value=String(Math.round(1000*t))
    const stamp=timecode(t)
    if(stamp!==this.clock.textContent) this.clock.textContent=stamp
    this.seek.setAttribute('aria-valuetext',stamp)
    const pct=t/this.length
    this.indicator.style.left=100*pct+'%'
    const {width:w,height:h}=this.canvas
    const step=w/this.heights.length
    this.ctx.clearRect(0,0,w,h)
    for(let j=0;j<this.heights.length;j++){
      const height=Math.round(h*this.heights[j])
      this.ctx.fillStyle=j<=pct*this.heights.length?'#b7a0f6':'#555564'
      const x=j*step
      this.ctx.beginPath()
      this.ctx.roundRect(x+step*.2,(h-height)/2,step*.6,height,step*.3)
      this.ctx.fill()
    }
  }
}

export function draggable(canvas:HTMLCanvasElement,change:(x:number,y:number,zoom:number)=>void,restore:()=>void){
  const el=$('restore')
  const pointers=new Map<number,[number,number]>()
  const delta=()=>{
    const [a,b]=pointers.values()
    return b?Math.hypot(b[0]-a[0],b[1]-a[1]):0
  }
  const start=(e:PointerEvent)=>{pointers.set(e.pointerId,[e.clientX,e.clientY]);canvas.setPointerCapture(e.pointerId)}
  canvas.onpointerdown=start
  canvas.onpointermove=e=>{
    const prev=pointers.get(e.pointerId)
    if(!prev)return
    const distance=delta()
    pointers.set(e.pointerId,[e.clientX,e.clientY])
    if(distance>0)change(0,0,Math.max(1,delta())/distance)
    else change((prev[0]-e.clientX)*.005,(e.clientY-prev[1])*.004,1)
  }
  canvas.onlostpointercapture=canvas.onpointercancel=canvas.onpointerup=e=>pointers.delete(e.pointerId)
  canvas.addEventListener('wheel',e=>{
    e.preventDefault()
    change(0,0,Math.exp(-e.deltaY*.0011))
  },{passive:false})
  canvas.ondblclick=restore
  el.onclick=restore
}
