import { t, UserError } from './i18n'
import { trackTitle, trackCredit } from './ui/track'
import {
  Output, BufferTarget, AudioBufferSource, CanvasSource, WebMOutputFormat, Mp4OutputFormat,
  canEncodeVideo, canEncodeAudio, Quality
} from 'mediabunny'
import type { Plan } from './music/fingering'
import { shutter } from './stage/camera'
import type { Stage } from './stage/stage'
import type { Piano } from './music/sound'

export interface Movie {
  width:number
  height:number
  fps:24|30|60
  from:number
  to:number
  rate:number
  fine:boolean
}
type Progress=(n:number)=>void

const pictureQuality=(fps:number)=>new Quality(fps===60?.84:'high')

export async function formats(width:number,height:number,frameRate:number){
  if(!window.isSecureContext || !('VideoEncoder' in window && 'AudioEncoder' in window))
    return [] as string[]
  const size={width,height,frameRate,quality:pictureQuality(frameRate)}
  const sound={sampleRate:48000,numberOfChannels:2}
  const [avc,aac,vp9,opus]=await Promise.all([
    canEncodeVideo('avc',size),canEncodeAudio('aac',sound),canEncodeVideo('vp9',size),canEncodeAudio('opus',sound)
  ].map(x=>x.catch(()=>false)))
  return [...(avc&&aac?['mp4']:[]),...(vp9&&opus?['webm']:[])]
}

// Frame time, animation time and audio offsets share a single, deterministic
// source clock. No screen recorder, wall-time pacing, or microphone is used.
export async function renderMovie(stage:Stage,plan:Plan,piano:Piano,movie:Movie,
  format:string,signal:AbortSignal,progress:Progress){
  const {width,height,fps,from,to,rate}=movie
  const seconds=(to-from)/rate
  if(!Number.isFinite(seconds)||seconds<.1-1e-10)throw new UserError(t('timeOrder'))
  // Decimal input such as 0.8 − 0.2 can land just above an integer
  // frame boundary. Do not append an extra frame and its audio block.
  const count=Math.ceil(seconds*fps-1e-8)
  const mp4=format==='mp4'
  const output=new Output({
    format:mp4?new Mp4OutputFormat({fastStart:'reserve'}):new WebMOutputFormat(),
    target:new BufferTarget()
  })
  const prev={width:stage.canvas.width,height:stage.canvas.height}
  const sr=48000
  const block=fps*5
  try{
    stage.resize(width,height)
    const gl=stage.renderer.getContext()
    if(gl.drawingBufferWidth!==width||gl.drawingBufferHeight!==height)
      throw new UserError(t('frameAllocation'))
    const video=new CanvasSource(stage.canvas,{codec:mp4?'avc':'vp9',quality:pictureQuality(fps),keyFrameInterval:2})
    const audio=new AudioBufferSource({codec:mp4?'aac':'opus',quality:new Quality('high')})
    // Reserve the MP4 header up front so viewers can start before the
    // download finishes, without keeping a second set of encoded packets.
    output.addVideoTrack(video,{frameRate:fps,maximumPacketCount:mp4?count+8:undefined})
    output.addAudioTrack(audio,{maximumPacketCount:mp4?Math.ceil(count/fps*sr/768)+16:undefined})
    output.setMetadataTags({title:trackTitle(plan.song),artist:trackCredit(plan.song),
      comment:piano.voice==='original'&&plan.song.recording?'Pianora | Original MP4 audio':
        'Pianora | Piano samples: Salamander Grand Piano by Alexander Holm, CC BY 3.0 https://creativecommons.org/licenses/by/3.0/ | Adapted and mixed'})
    await output.start()
    for(let j=0;j<count;j++){
      signal.throwIfAborted()
      const time=from+rate*j/fps
      if(j%block===0){
        const frames=Math.min(count-j,block)*sr/fps
        const pcm=await piano.offline(plan.song,time,rate,frames,sr)
        signal.throwIfAborted()
        await audio.add(pcm)
      }
      if(stage.renderer.getContext().isContextLost()) throw new UserError(t('graphicsLost'))
      if(movie.fine){
        for(const sample of shutter(plan,time,stage.style.view,rate/fps,from,to)){
          signal.throwIfAborted()
          stage.render(plan,sample.time,sample)
        }
      }else stage.render(plan,time)
      if(gl.isContextLost())throw new UserError(t('graphicsLost'))
      await video.add(j/fps,1/fps)
      progress((j+1)/count)
      if(j%6===0) await new Promise(resolve=>window.setTimeout(resolve,0))
    }
    video.close()
    audio.close()
    signal.throwIfAborted()
    await output.finalize()
    const bytes=output.target.buffer
    if(!bytes?.byteLength) throw new UserError(t('emptyVideo'))
    return new Blob([bytes],{type:mp4?'video/mp4':'video/webm'})
  }finally{
    if(output.state==='started') await output.cancel().catch(()=>{})
    stage.endExposure()
    stage.resize(prev.width,prev.height)
  }
}
