import { type Note, score, type Song } from '../music/score'
import { fromMidi } from './midi'
import { mono, pianoRate, quickRate, type AudioMode } from './audio'
import type { Token } from './notation'

export type SheetOptions={first?:number,last?:number,optical?:boolean}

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

export async function readSong(file:File,bpm:number,report:Progress,signal:AbortSignal,mode:AudioMode='piano',options:SheetOptions={}):Promise<Song>{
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
  let worker:Worker|undefined
  const analyse=()=>worker??=new Worker(new URL('./analyse.worker.ts',import.meta.url),{type:'module'})
  try{
    if(/\.pdf$/i.test(file.name)){
      if(file.size>128*1024*1024)throw new Error('PDF 超过 128 MB，请分段导入。')
      report(.001,'打开 PDF 乐谱')
      try{
        const {pdf}=await import('./pdf')
        return await pdf(file,title,bpm,signal,report,options,(rows,progress)=>
          request<{lines:Token[][],skipped:number[]}>(analyse(),{kind:'sheet',rows},rows.map(a=>a.buffer),signal,progress))
      }catch(e){
        signal.throwIfAborted()
        if(e instanceof Error&&/[\u4e00-\u9fff]/.test(e.message))throw e
        console.warn('Pianora · PDF',e)
        throw new Error('未能加载 PDF 阅读组件。请检查网络，刷新后重新导入。',{cause:e})
      }
    }
    report(.002,'读取 MP4 音轨')
    let last=-1
    const samples=await mono(file,signal,v=>{
      const tick=Math.floor(v*100)
      if(last!==tick){last=tick;report(.12*v,'读取 MP4 音轨')}
    },mode==='piano'?pianoRate:quickRate)
    const notes=await request<Note[]>(analyse(),{kind:'audio',mode,pcm:samples},[samples.buffer],signal,
      (v,t)=>report(.12+.88*v,t))
    return score({title,source:'MP4',by:mode==='piano'?'MP4 钢琴转录':'MP4 快速转录',bpm:120,notes})
  }finally{
    worker?.terminate()
  }
}
