import { type Note, score, type Song } from '../music/score'
import { fromMidi } from './midi'
import { mono, pianoRate, quickRate, type AudioMode } from './audio'
import { notation, type Token } from './notation'
import { extractLines } from './staves'

export type Progress = (value:number,label:string)=>void

function request<T>(worker:Worker,input:object,transfer:Transferable[],signal:AbortSignal,report:Progress){
  signal.throwIfAborted()
  return new Promise<T>((resolve,reject)=>{
    const abort=()=>reject(new DOMException('取消导入','AbortError'))
    signal.addEventListener('abort',abort,{once:true})
    const clear=()=>signal.removeEventListener('abort',abort)
    worker.onerror=()=>{clear();reject(new Error('无法启动本地识别，请检查浏览器版本和网络。'))}
    worker.onmessage=({data})=>{
      if(data.type==='progress'){report(data.value,data.label);return}
      clear()
      if(data.type==='error'){
        console.warn('Pianora',data.detail)
        reject(new Error(data.message))
      } else resolve(data.result)
    }
    worker.postMessage({...input,base:new URL(import.meta.env.BASE_URL,document.baseURI).href},transfer)
  })
}

async function pdf(file:File,title:string,bpm:number,worker:Worker,signal:AbortSignal,report:Progress){
  report(.005,'打开 PDF 乐谱')
  const [pdfjs, {default:workerPath}]=await Promise.all([import('pdfjs-dist'),import('pdfjs-dist/build/pdf.worker.min.mjs?url')])
  pdfjs.GlobalWorkerOptions.workerSrc=workerPath
  signal.throwIfAborted()
  const task=pdfjs.getDocument({data:await file.arrayBuffer(),useSystemFonts:true,stopAtErrors:false})
  const stop=()=>{void task.destroy()}
  signal.addEventListener('abort',stop,{once:true})
  try{
    const doc=await task.promise
    const attachments=await doc.getAttachments()
    for(const entry of Object.values(attachments??{})){
      if(/\.midi?$/i.test(entry.filename) && entry.content){
        const original=fromMidi(entry.content,title)
        return {...original,source:'PDF' as const,by:'PDF 内嵌 MIDI'}
      }
    }
    const all:Token[][]=[]
    const missing:number[]=[]
    for(let k=1;k<=doc.numPages;k++){
      signal.throwIfAborted()
      const message='第 '+k+' / '+doc.numPages+' 页'
      report((k-1)/doc.numPages,message+' · 定位五线谱')
      const page=await doc.getPage(k)
      const unit=page.getViewport({scale:1})
      const viewport=page.getViewport({scale:Math.min(2100/unit.width,3500/unit.height)})
      const canvas=document.createElement('canvas')
      canvas.width=Math.ceil(viewport.width)
      canvas.height=Math.ceil(viewport.height)
      await page.render({canvas,viewport,canvasContext:canvas.getContext('2d',{willReadFrequently:true})!}).promise
      signal.throwIfAborted()
      const rows=extractLines(canvas)
      canvas.width=canvas.height=1
      page.cleanup()
      if(!rows.length){missing.push(k);continue}
      const results=await request<Token[][]>(worker,{kind:'sheet',rows},rows.map(a=>a.buffer),signal,
        (v,m)=>report((k-1+v)/doc.numPages,message+' · '+m))
      if(!results.some(line=>line.some(tok=>tok[0]>=58 && tok[0]<159))) missing.push(k)
      all.push(...results)
    }
    if(!all.length)throw new Error('未找到清晰的五线谱。请使用正向、完整的钢琴谱 PDF，暂不支持简谱。')
    const warnings=missing.length?['第 '+missing.join('、')+' 页未识别到可演奏音符。']:[]
    return notation(all,title,bpm,warnings)
  }catch(e){
    if(e instanceof Error && e.name==='PasswordException') throw new Error('PDF 设有密码，请使用可直接打开的文件。')
    if(e instanceof Error && e.name==='InvalidPDFException') throw new Error('PDF 无法打开，请检查文件是否完整。')
    throw e
  } finally {
    signal.removeEventListener('abort',stop)
    await task.destroy().catch(()=>{})
  }
}

export async function readSong(file:File,bpm:number,report:Progress,signal:AbortSignal,mode:AudioMode='piano'):Promise<Song>{
  const title=file.name.replace(/\.[^.]+$/,'') || '未命名曲目'
  if(!file.size) throw new Error('文件是空的，请重新选择。')
  if(/\.midi?$/i.test(file.name)){
    if(file.size>32*1024*1024) throw new Error('MIDI 文件过大，请按曲目分段导入。')
    report(.1,'解析音符、速度和踏板')
    const body=await file.arrayBuffer()
    signal.throwIfAborted()
    return fromMidi(new Uint8Array(body),title)
  }
  if(!/\.(pdf|mp4)$/i.test(file.name))throw new Error('支持 .mid、.midi、.mp4、.pdf 文件。')
  const worker=new Worker(new URL('./analyse.worker.ts',import.meta.url),{type:'module'})
  try{
    if(/\.pdf$/i.test(file.name)){
      if(file.size>128*1024*1024)throw new Error('PDF 超过 128 MB，请分段导入。')
      return await pdf(file,title,bpm,worker,signal,report)
    }
    report(.002,'读取 MP4 音轨')
    let last=-1
    const samples=await mono(file,signal,v=>{
      const tick=Math.floor(v*100)
      if(last!==tick){last=tick;report(.12*v,'读取 MP4 音轨')}
    },mode==='piano'?pianoRate:quickRate)
    const notes=await request<Note[]>(worker,{kind:'audio',mode,pcm:samples},[samples.buffer],signal,
      (v,t)=>report(.12+.88*v,t))
    return score({title,source:'MP4',by:mode==='piano'?'MP4 钢琴转录':'MP4 快速转录',bpm:120,notes})
  }finally{
    worker.terminate()
  }
}
