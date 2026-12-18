import { t, UserError } from '../i18n'
import { lightName, releaseName, sampleName, type Stroke } from './instrument'

export type Samples={attacks:Map<string,AudioBuffer>,release?:AudioBuffer}
export class Bank{
  private readonly cache=new Map<string,AudioBuffer>()
  private readonly pending=new Map<string,Promise<AudioBuffer>>()
  private readonly compressed=new Map<string,ArrayBuffer>()
  private bytes=0
  private warned=false
  constructor(private notify:(message:string)=>void){}

  private get(key:string,context:BaseAudioContext){
    const stored=this.cache.get(key)
    if(stored){
      this.cache.delete(key)
      this.cache.set(key,stored)
      return Promise.resolve(stored)
    }
    const hit=this.pending.get(key)
    if(hit)return hit
    const job=this.read(key,context).finally(()=>this.pending.delete(key))
    this.pending.set(key,job)
    return job
  }

  private async read(key:string,context:BaseAudioContext){
    let bytes=this.compressed.get(key)
    if(!bytes){
      const r=await fetch(import.meta.env.BASE_URL+key,{signal:AbortSignal.timeout(18000)})
      if(!r.ok)throw new UserError(t('loadSamples'))
      bytes=await r.arrayBuffer()
    }
    const data=await context.decodeAudioData(bytes.slice(0))
    this.compressed.set(key,bytes)
    // Short windows are pinned by the caller. Bound the decoded cache even
    // when a long arrangement eventually visits every key at every level.
    this.cache.set(key,data)
    this.bytes+=data.length*data.numberOfChannels*4
    while(this.bytes>128*1024*1024&&this.cache.size>1){
      const [old,buffer]=this.cache.entries().next().value!
      this.cache.delete(old)
      this.bytes-=buffer.length*buffer.numberOfChannels*4
    }
    return data
  }

  async prepare(rows:Stroke[],concert:boolean,context:BaseAudioContext,cancelled=()=>false):Promise<Samples>{
    const attacks=new Map<string,AudioBuffer>(),keys=new Map<string,number>()
    for(const {note,v} of rows)keys.set(concert?sampleName(note.midi,v):lightName(note.midi),note.midi)
    const jobs=[...keys.keys()]
    const result:Samples={attacks}
    if(concert&&keys.size)jobs.push(releaseName)
    let cursor=0
    const load=async()=>{
      while(cursor<jobs.length&&!cancelled()){
        const key=jobs[cursor++]
        try{
          const data=await this.get(key,context)
          if(key===releaseName)result.release=data
          else attacks.set(key,data)
        }catch{
          if(cancelled())return
          if(!concert)throw new UserError(t('sampleNetwork'))
          if(!this.warned){
            this.warned=true
            this.notify(t('sampleFallback'))
          }
          if(key===releaseName)continue
          const fallback=lightName(keys.get(key)!)
          const audio=await this.get(fallback,context).catch(()=>{throw new UserError(t('sampleNetwork'))})
          attacks.set(fallback,audio)
        }
      }
    }
    await Promise.all(Array.from({length:Math.min(jobs.length,7)},load))
    return result
  }
}
