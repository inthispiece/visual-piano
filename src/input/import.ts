import { isUserError, joinList, ModelError, t, UserError } from '../i18n'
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
    const abort=()=>reject(new DOMException(t('cancel'),'AbortError'))
    signal.addEventListener('abort',abort,{once:true})
    const clear=()=>signal.removeEventListener('abort',abort)
    worker.onerror=()=>{clear();reject(new ModelError(t('workerStart')))}
    worker.onmessage=({data})=>{
      if(data.type==='progress'){
        const eta=data.seconds===undefined?'':' · '+t('eta',{seconds:data.seconds})
        report(data.value,t(data.key,data.values)+eta)
        return
      }
      clear()
      if(data.type==='error'){
        console.warn('Pianora',data.detail)
        const Issue=data.model?ModelError:UserError
        reject(new Issue(t(data.key)))
      } else resolve(data.result)
    }
    worker.postMessage({...input,base:new URL(import.meta.env.BASE_URL,document.baseURI).href},transfer)
  })
}

export async function readSong(file:File,bpm:number,report:Progress,signal:AbortSignal,mode:AudioMode='piano',options:ImportOptions={}):Promise<Song>{
  const title=file.name.replace(/\.[^.]+$/,'') || t('untitled')
  if(!file.size) throw new UserError(t('emptyFile'))
  if(/\.midi?$/i.test(file.name)){
    if(file.size>32*1024*1024) throw new UserError(t('midiSize'))
    report(.1,t('midiProgress'))
    const body=await file.arrayBuffer()
    signal.throwIfAborted()
    return fromMidi(new Uint8Array(body),title)
  }
  if(!/\.(pdf|mp4)$/i.test(file.name))throw new UserError(t('unsupported'))
  let worker:Worker|undefined
  const analyse=()=>worker??=new Worker(new URL('./analyse.worker.ts',import.meta.url),{type:'module'})
  try{
    if(/\.pdf$/i.test(file.name)){
      if(file.size>128*1024*1024)throw new UserError(t('pdfSize'))
      report(.001,t('pdfOpen'))
      try{
        const {pdf}=await import('./pdf')
        return await pdf(file,title,bpm,signal,report,options,(rows,progress)=>
          request<{lines:Token[][],skipped:number[]}>(analyse(),{kind:'sheet',rows},rows.map(a=>a.buffer),signal,progress))
      }catch(e){
        signal.throwIfAborted()
        if(isUserError(e))throw e
        console.warn('Pianora · PDF',e)
        throw new UserError(t('pdfUnavailable'),{cause:e})
      }
    }
    report(.002,t('readAudio'))
    let last=-1
    const samples=await mono(file,signal,v=>{
      const tick=Math.floor(v*100)
      if(last!==tick){last=tick;report(.12*v,t('readAudio'))}
    },mode==='piano'?pianoRate:quickRate,options)
    const offset=options.start!==undefined||options.end!==undefined?options.start??0:undefined
    const recording={file,offset,duration:samples.length/(mode==='piano'?pianoRate:quickRate)}
    const picture=options.readKeys!==false||options.readScore!==false
    let keys=0,track=0,label=t('locatePiano'),kind=''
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
      })),notices:[t('audioFallback')]})
    }
    const notices:string[]=[]
    let notes=result.notes,by=mode==='piano'?'MP4 钢琴转录':'MP4 快速转录'
    if(lights.length){
      const {combineKeyboard}=await import('./keyboard')
      const combined=combineKeyboard(result.notes,lights)
      if(combined){
        notes=combined.notes
        by='MP4 原声 · 分色键盘'
        notices.push(t('colorUsed'))
        if(combined.repeated)notices.push(t('repeatAdded',{count:combined.repeated}))
      }
    }
    if(pages.length){
      report(.996,t('alignScore'))
      const {followScore}=await import('./follow')
      signal.throwIfAborted()
      const match=followScore(notes,pages)
      if(match){
        notes=match.notes
        by='MP4 原声 · 同步谱面'
        const detail=[match.tagged&&t('tagged',{count:match.tagged}),
          match.confirmed&&t('confirmed',{count:match.confirmed})].filter(Boolean)
        notices.unshift(t('aligned',{count:match.rows,details:joinList(detail)}))
        const omitted=[match.partials&&t('partialCount',{count:match.partials}),
          match.repeats&&t('echoCount',{count:match.repeats}),
          match.doublings&&t('doubleCount',{count:match.doublings})].filter(Boolean)
        if(omitted.length)notices.push(t('removed',{details:joinList(omitted)}))
      }else if(notes.some(n=>!n.hint))notices.push(t('unaligned'))
    }
    return score({...original,by,notes,notices})
  }finally{
    worker?.terminate()
  }
}
