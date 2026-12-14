import { clamp, type Note } from '../music/score'

export const quickRate=22050
export const pianoRate=16000
export type AudioMode='piano'|'quick'
const limit=15*60
const tooLong='MP4 音轨超过 15 分钟，请截取音乐片段后再导入。'

// Read only audio packets from the MP4 container when the browser offers WebCodecs.
export async function mono(file:File,signal:AbortSignal,report:(progress:number)=>void,rate=quickRate) {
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
  const toTime=(k:number)=>clamp((k-1.3)*frameSamples/quickRate,0,seconds)
  for(let key=0;key<88;key++){
    const onset=(k:number)=>onsets[k*88+key]||0
    const active=(k:number)=>tones[k*88+key]||0
    let from=-1,end=0,peak=0,attack=0,threshold=.28
    const average=(start:number,stop:number)=>{
      start=Math.max(0,start)
      stop=Math.min(size,stop)
      let sum=0
      for(let k=start;k<stop;k++)sum+=active(k)
      return sum/Math.max(1,stop-start)
    }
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
      // Resonance often triggers another onset peak. Compare the sustained
      // energy either side of it before ending a perfectly good held note.
      if(a>.56 && a>=onset(i-1) && a>onset(i+1) && (from<0 || i-from>=5)){
        const mass=average(i,i+8)
        const rise=mass-(i<4?0:average(i-7,i-2))
        if((a>.72 && mass>.375 && rise>-.075) || (a>.81 && mass>.315 && rise>.12)
          || (a>.895 && mass>.32) || (mass>.6 && rise>.32)){
          finish()
          from=i;end=i;peak=v;attack=a
          threshold=Math.max(.26,mass*.55)
        }
      }
      if(from<0)continue
      if(v>threshold){end=i;peak=Math.max(peak,v)}
      if(i-end>6){finish();from=-1}
    }
    finish()
  }
  // Align near-simultaneous detections, preserving deliberately rolled chords.
  const notes=result.sort((a,b)=>a.at-b.at || a.midi-b.midi)
  const filtered:Note[]=[]
  for(let i=0;i<notes.length;){
    const start=i
    while(i<notes.length && notes[i].at-notes[start].at<.016)i++
    const group=notes.slice(start,i)
    const time=group.length>1 && group[0].at!==0 ? group[Math.floor(group.length/2)].at:group[0].at
    for(const n of group)filtered.push({...n,at:time})
  }
  return filtered
}
