import { type Note, score, type Song } from '../music/score'
import { fromMidi } from './midi'
import { mono, pianoRate, quickRate, type AudioMode, type Clip } from './audio'
import type { Evidence, VisualOptions } from './overlay'
import type { Token } from './notation'

export type SheetOptions={first?:number,last?:number,optical?:boolean,roll?:boolean,autoTempo?:boolean}

export type ImportOptions=SheetOptions&VisualOptions&Clip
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

export async function readSong(file:File,bpm:number,report:Progress,signal:AbortSignal,mode:AudioMode='piano',options:ImportOptions={}):Promise<Song>{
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
    },mode==='piano'?pianoRate:quickRate,options)
    const offset=options.start!==undefined||options.end!==undefined?options.start??0:undefined
    const recording={file,offset,duration:samples.length/(mode==='piano'?pianoRate:quickRate)}
    const picture=options.readKeys!==false||options.readScore!==false
    let keys=0,track=0,label='定位钢琴音符',kind=''
    const update=()=>{
      if(signal.aborted)return
      const show=keys>0&&keys<1
      const value=picture ? .78*track+.22*keys : track
      report(.12+.875*value,show?label+' · '+kind+' '+Math.round(keys*100)+'%':label)
    }
    const visual=async():Promise<Evidence>=>{
      const empty:Evidence={lights:[],pages:[]}
      if(!picture)return empty
      try{
        const {readOverlay}=await import('./overlay')
        return await readOverlay(file,recording.duration,signal,(v,k)=>{keys=v;kind=k;update()},options)
      }catch(e){
        signal.throwIfAborted()
        console.warn('Pianora · 已回退到听音识别',e)
        return empty
      }finally{keys=1;update()}
    }
    const listening=request<Note[]>(analyse(),{kind:'audio',mode,pcm:samples},[samples.buffer],signal,
      (v,t)=>{track=v;label=t;update()}).then(notes=>({notes}),error=>({error}))
    const [result,{lights,pages}]=await Promise.all([listening,visual()])
    signal.throwIfAborted()
    const original={title,source:'MP4' as const,recording,bpm:120}
    if('error' in result){
      if(lights.length<16)throw result.error
      return score({...original,by:'MP4 分色键盘',notes:lights.map(({at,off,midi,hint})=>({
        at,off,tail:off,midi,hint,velocity:.58
      })),notices:['音轨识别未完成，已按画面分手。连续亮起的同音可能需要补上重复击键。']})
    }
    const notices:string[]=[]
    let notes=result.notes,by=mode==='piano'?'MP4 钢琴转录':'MP4 快速转录'
    if(lights.length){
      const {combineKeyboard}=await import('./keyboard')
      const combined=combineKeyboard(result.notes,lights)
      if(combined){
        const repeat=combined.repeated?'，并按音轨补入 '+combined.repeated+' 次同键连打':''
        notes=combined.notes
        by='MP4 原声 · 分色键盘'
        notices.push('已用视频中的两种亮键颜色区分左右手'+repeat+'。')
      }
    }
    if(pages.length){
      report(.996,'把录音与上下谱表对齐')
      const {followScore}=await import('./follow')
      signal.throwIfAborted()
      const match=followScore(notes,pages)
      if(match){
        notes=match.notes
        by='MP4 原声 · 同步谱面'
        const detail=[match.tagged?'按声部为 '+match.tagged+' 个音符安排左右手':'',
          match.confirmed?match.confirmed+' 个音符的分手与亮键颜色一致':''].filter(Boolean)
        notices.unshift('已对齐 '+match.rows+' 行钢琴谱，'+detail.join('，')+'。')
        const omitted=[match.partials&&match.partials+' 个疑似泛音',match.repeats&&match.repeats+' 次疑似重复起音',
          match.doublings&&match.doublings+' 个重复音型中疑似多出的音'].filter(Boolean)
        if(omitted.length)notices.push('对照谱面排除了 '+omitted.join('、')+'，MP4 原声不变。')
      }else if(notes.some(n=>!n.hint))notices.push('画面中的五线谱与录音未能可靠对齐，本段未采用谱面分手。')
    }
    return score({...original,by,notes,notices})
  }finally{
    worker?.terminate()
  }
}
