import {
  createIcons, createElement, Camera, Check, ChevronDown, ChevronLeft, ChevronRight, CircleCheck,
  CircleHelp, CircleAlert, Download, FileAudio, FileMusic, FileText, FileUp, Film, Focus, Hand, Maximize,
  Headphones, LoaderCircle, Minimize, Music2, Pause, Piano, Play, Plus, Repeat, Rotate3d, RotateCcw, Scan,
  SkipBack, SkipForward, SlidersHorizontal, Sparkles, SquarePen, Trash2, Undo2, Upload, Volume2, VolumeX, X,
  ShieldCheck, Timer, ListMusic, ArrowRight, Eye, Rows2, Monitor, Globe, type IconNode
} from 'lucide'
import { isUserError, t } from '../i18n'

const registry={Camera,Check,ChevronDown,ChevronLeft,ChevronRight,CircleCheck,CircleAlert,CircleHelp,
  Download,FileAudio,FileMusic,FileText,FileUp,Film,Focus,Hand,Maximize,Headphones,LoaderCircle,Minimize,
  Music2,Pause,Piano,Play,Plus,Repeat,Rotate3d,RotateCcw,Scan,SkipBack,SkipForward,SlidersHorizontal,
  Sparkles,SquarePen,Trash2,Undo2,Upload,Volume2,VolumeX,X,ShieldCheck,Timer,ListMusic,ArrowRight,
  Eye,Rows2,Monitor,Globe}
export function icons(){
  createIcons({icons:registry,attrs:{'aria-hidden':'true'}})
}
export function icon(node: IconNode){
  const s=createElement(node)
  s.setAttribute('aria-hidden','true')
  return s
}
export function control(id:string,name:keyof typeof registry,label:string,spin=false) {
  const el=$(id)
  const svg=icon(registry[name])
  svg.classList.toggle('spinning',spin)
  el.replaceChildren(svg)
  el.setAttribute('aria-label',label)
  el.title=label
}
export function $<T extends HTMLElement = HTMLElement>(id:string):T{
  const node=document.getElementById(id)
  if(!node) throw Error('Missing control '+id)
  return node as T
}
export const button=(id:string)=>$<HTMLButtonElement>(id)
export const field=(id:string)=>$<HTMLInputElement>(id)
export const modal=()=> $<HTMLDialogElement>('dialog')
export function message(e:unknown){
  return isUserError(e)?e.message:t('fallbackError')
}

let toastTimer=0
export function toast(text:string){
  const el=$('toast')
  el.hidden=false
  el.textContent=text
  clearTimeout(toastTimer)
  toastTimer=window.setTimeout(()=>{el.hidden=true},4000)
}

let cleanup:(()=>void)|undefined
export function open(title:string,html:string,close?:()=>void,wide=false){
  const dialog=modal()
  cleanup?.()
  cleanup=close
  $('modal-title').textContent=title
  $('content').innerHTML=html
  dialog.classList.toggle('wide-dialog',wide)
  dialog.oncancel=e=>{e.preventDefault();dismiss()}
  dialog.onclick=e=>{
    if(e.target!==dialog)return
    const r=dialog.getBoundingClientRect()
    if(e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom) dismiss()
  }
  $('close').onclick=dismiss
  icons()
  if(!dialog.open) dialog.showModal()
  dialog.scrollTop=0
}
export function dismiss(){
  modal().close()
  cleanup?.()
  cleanup=undefined
  $('content').replaceChildren()
}

export function progress(title:string,name:string,initial:string,abort:()=>void) {
  open(title,`<div class="processing">
      <p id="task-name"></p>
      <div><span id="step"></span><b id="percent">0%</b></div>
      <progress max="1" value="0" id="progress"></progress>
      <p class="helper" id="detail"></p>
      <div class="actions"><button class="secondary" id="cancel">${t('cancel')}</button></div>
    </div>`,abort)
  $('task-name').textContent=name
  $('step').textContent=initial
  $('cancel').onclick=dismiss
  return (value:number,label:string)=>{
    $<HTMLProgressElement>('progress').value=value
    $('percent').textContent=Math.round(value*100)+'%'
    $('step').textContent=label
  }
}

export function fail(text:string,retry?:()=>void) {
  open(t('failed'),`<div class="feedback"><i data-lucide="circle-alert"></i><p id="issue"></p></div>
      <div class="actions"><button class="secondary" id="return">${t('close')}</button>
      ${retry?'<button class="accent" id="retry">'+t('retry')+'</button>':''}</div>`)
  $('issue').textContent=text
  $('return').onclick=dismiss
  if(retry)$('retry').onclick=retry
}
export function save(blob:Blob,name:string){
  const url=URL.createObjectURL(blob)
  const a=document.createElement('a')
  a.href=url
  a.download=name
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(()=>URL.revokeObjectURL(url),60000)
}
