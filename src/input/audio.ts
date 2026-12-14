import { clamp, type Note } from '../music/score'

const rate=22050
const limit=15*60
const tooLong='MP4 音轨超过 15 分钟，请截取音乐片段后再导入。'

// Read only audio packets from the MP4 container when the browser offers WebCodecs.
export async function mono(file:File,signal:AbortSignal,report:(progress:number)=>void) {
  const {Input,BlobSource,MP4,AudioBufferSink}=await import('mediabunny')
  const input=new Input({source:new BlobSource(file),formats:[MP4]})
  const abort=()=>input.dispose()
  signal.addEventListener('abort',abort,{once:true})
  const noAudio='找不到音轨。请选用带钢琴声音的 MP4。'
  try{
    const track=await input.getPrimaryAudioTrack()
    if(!track) throw Error(noAudio)
    const duration=await track.computeDuration()
    if(duration>limit+.1) throw Error(tooLong)
    if(await track.canDecode() && duration>0){
      const sink=new AudioBufferSink(track)
      const pcm=new Float32Array(Math.ceil(duration*rate))
      for await (const {buffer,timestamp,duration:span} of sink.buffers()){
        signal.throwIfAborted()
        const a=Math.max(0,Math.round(timestamp*rate)), b=Math.min(pcm.length,Math.round((timestamp+span)*rate))
        for(let c=0;c<buffer.numberOfChannels;c++){
          const channel=buffer.getChannelData(c)
          for(let j=a;j<b;j++){
            const t=clamp((j/rate-timestamp)*buffer.sampleRate,0,channel.length-1)
            const k=t|0
            pcm[j]+=(channel[k]+((channel[k+1]??channel[k])-channel[k])*(t-k))/buffer.numberOfChannels
          }
        }
        report(b/pcm.length)
      }
      return pcm
    }
  }catch(e){
    signal.throwIfAborted()
    if(e instanceof Error && [tooLong,noAudio].includes(e.message)) throw e
  }finally{signal.removeEventListener('abort',abort);input.dispose()}
  if(file.size>220*1024*1024) throw Error('此浏览器不能分段解码该音轨。请在新版 Edge 或 Chrome 中打开，或先压缩视频。')
  // Safari and some older browser versions expose AAC in Web Audio only.
  let audio:AudioBuffer
  try{
    const context=new OfflineAudioContext(1,1,rate)
    audio=await context.decodeAudioData(await file.arrayBuffer())
  }catch{ throw Error('无法解码 MP4 音轨。请使用带 AAC 音频的 MP4 视频。') }
  signal.throwIfAborted()
  if(audio.duration>limit) throw Error(tooLong)
  const output=new Float32Array(audio.length)
  for(let i=0;i<audio.numberOfChannels;i++){
    const arr=audio.getChannelData(i)
    for(let j=0;j<output.length;++j)output[j]+=arr[j]/audio.numberOfChannels
  }
  return output
}

export const frameSamples=256
export const windowSamples=43844
export const overlap=16
export const stride=172-2*overlap

export function transcribe(onsets:Float32Array,tones:Float32Array,seconds:number){
  const result:Note[]=[]
  const size=Math.floor(tones.length/88)
  const toTime=(k:number)=>clamp((k-1.3)*frameSamples/rate,0,seconds)
  for(let key=0;key<88;key++){
    const onset=(k:number)=>onsets[k*88+key]||0
    const active=(k:number)=>tones[k*88+key]||0
    let from=-1,end=0,peak=0,attack=0
    const finish=()=>{
      if(from<0 || end-from<3 || (peak<.35 && attack<.58))return
      const at=toTime(from)
      const tail=toTime(end+1)
      if(tail-at<.045)return
      result.push({midi:key+21,velocity:clamp(peak*.49+attack*.4+.06,.24,.95),at,
        off:Math.min(tail,at+Math.max(.08,(tail-at)*.91)),tail})
    }
    for(let i=0;i<size;i++){
      const a=onset(i),v=active(i)
      const hit=a>.43 && a>=onset(i-1) && a>onset(i+1)
      const inferred=v>.51 && v-active(i-4)>.30 && Math.max(onset(i-1),a,onset(i+1))>.25
      if(hit && from>=0 && i-from>=6){finish();from=-1}
      if(from<0 && (hit||inferred)){
        from=i;end=i;peak=v;attack=a
      }
      if(from<0)continue
      if(v>.27){end=i;peak=Math.max(peak,v)}
      if(i-end>6){finish();from=-1}
    }
    finish()
  }
  // A ringing piano string often produces a brief, weaker detection one
  // octave above the attack. Suppress only short, low-confidence companions.
  const notes=result.sort((a,b)=>a.at-b.at || a.midi-b.midi)
  const filtered:Note[]=[]
  for(let i=0;i<notes.length;){
    const start=i
    while(i<notes.length && notes[i].at-notes[start].at<.016)i++
    const group=notes.slice(start,i)
    const time=group.length>1 && group[0].at!==0 ? group[Math.floor(group.length/2)].at:group[0].at
    for(const n of group){
      if(n.velocity<.54 && n.tail-n.at<.155 &&
        group.some(other=>other.velocity>n.velocity+.17 && other.tail-other.at>.16)) continue
      filtered.push({...n,at:time})
    }
  }
  return filtered
}
