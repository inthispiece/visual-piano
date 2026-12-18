import { t } from '../i18n'
import { aligned, detectKeyboard, KeyTracker, type Keyboard, type Marked } from './keyboard'
import { PageTracker, scoreBand, type ScorePage } from './staff-picture'

export type VisualOptions={readKeys?:boolean,readScore?:boolean,start?:number}
export type Evidence={lights:Marked[],pages:ScorePage[]}
export async function readOverlay(file:File,duration:number,signal:AbortSignal,
    report:(v:number,kind:string)=>void,options:VisualOptions={}):Promise<Evidence>{
  const empty:Evidence={lights:[],pages:[]}
  if(typeof VideoDecoder==='undefined'||typeof OffscreenCanvas==='undefined')return empty
  const offset=options.start??0
  const {Input,BlobSource,MP4,VideoSampleSink}=await import('mediabunny')
  const input=new Input({source:new BlobSource(file),formats:[MP4]})
  const abort=()=>input.dispose()
  signal.addEventListener('abort',abort,{once:true})
  try{
    const track=await input.getPrimaryVideoTrack()
    if(!track||!await track.canDecode())return empty
    // Readback only needs a few KB. A hardware frame otherwise forces some
    // browsers to synchronise and copy the entire texture twice per frame.
    // Some H.264 profiles can only be decoded by the platform decoder.
    const config=await track.getDecoderConfig()
    const software=config&&await VideoDecoder.isConfigSupported({...config,hardwareAcceleration:'prefer-software'})
      .catch(()=>null)
    const sink=new VideoSampleSink(track,software?.supported?{hardwareAcceleration:'prefer-software'}:{})
    const frames:Keyboard[]=[]
    const w=960,h=Math.round(w*track.displayHeight/track.displayWidth)
    if(h<50||h>2000)return empty
    const canvas=new OffscreenCanvas(w,h)
    const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:true})
    if(!ctx)return empty
    const sw=Math.min(1280,track.displayWidth),sh=Math.round(sw*h/w)
    const sheet=options.readScore===false?null:new OffscreenCanvas(sw,sh)
      .getContext('2d',{alpha:false,willReadFrequently:true})
    let pages:PageTracker|undefined
    let grid:Keyboard|undefined
    for(const t of [Math.min(duration*.19,2),Math.min(duration*.48,8),duration*.32,duration*.72,duration*.91]){
      signal.throwIfAborted()
      const sample=await sink.getSample(offset+t)
      if(!sample)continue
      try{
        if(sheet&&!pages){
          sample.draw(sheet,0,0,sw,sh)
          const band=scoreBand(sheet.getImageData(0,0,sw,sh))
          if(band)pages=new PageTracker(band)
        }
        if(options.readKeys===false||grid){
          if(!sheet||pages)break
          continue
        }
        sample.draw(ctx,0,0,w,h)
        const hit=detectKeyboard(ctx.getImageData(0,0,w,h))
        if(hit){
          grid=frames.find(f=>aligned(f,hit))
          if(grid&&(!sheet||pages))break
          frames.push(hit)
        }
      }finally{sample.close()}
    }
    const kind=t(pages?'readOverlay':'readLights')
    if(!grid){
      if(!pages||!sheet)return empty
      // Seek sparsely for a paginated score. Decode in chronological
      // order so even a long GOP is only decoded once.
      const times=Array.from({length:Math.ceil(duration*4)},(_,i)=>offset+i*.25)
      let index=0,tick=-1
      for await(const sample of sink.samplesAtTimestamps(times)){
        const t=times[index++]-offset
        if(!sample)continue
        try{
          signal.throwIfAborted()
          sample.draw(sheet,0,0,sw,sh)
          pages.read(sheet.getImageData(0,0,sw,sh),t)
          const p=Math.floor(100*t/duration)
          if(p!==tick){tick=p;report(clampProgress(t/duration),kind)}
        }finally{sample.close()}
      }
      return {lights:[],pages:pages.finish(duration)}
    }
    const reader=new KeyTracker(grid)
    canvas.height=2
    let tick=-1,last=0,direct=true,next=0
    const strip=new Uint8Array(8*track.displayWidth)
    for await(const sample of sink.samples(offset,offset+duration)){
      try{
        signal.throwIfAborted()
        const {displayWidth:sw,displayHeight:sh}=sample
        const t=Math.max(0,sample.timestamp-offset)
        if(t>=duration)break
        if(pages&&sheet&&t>=next){
          const {width,height}=sheet.canvas
          sample.draw(sheet,0,0,width,height)
          pages.read(sheet.getImageData(0,0,width,height),t)
          next=t+.23
        }
        // Copy just two scanlines where WebCodecs supports an RGBA region.
        // Rotated, non-square or older decoders use the normal canvas path.
        let copied=false
        if(direct&&sample.rotation===0&&!sample.flip&&sw===sample.visibleRect.width&&sw*8===strip.length){
          const {left:x,top:y,width,height}=sample.visibleRect
          const rect=(v:number)=>({x,y:2*Math.floor((y+v*height)/2),width,height:1})
          try{
            const [black]=await sample.copyTo(strip.subarray(0,sw*4),{format:'RGBA',rect:rect(grid.black)})
            if(black.stride!==4*sw)direct=false
            else{
              await sample.copyTo(strip.subarray(sw*4),{format:'RGBA',rect:rect(grid.white)})
              reader.read({data:strip,width:sw,height:2},t)
              copied=true
            }
          }catch{direct=false}
        }
        if(!copied){
          const height=Math.max(2,Math.round(sh*.004))
          sample.draw(ctx,0,Math.floor(grid.black*sh)-1,sw,height,0,0,w,1)
          sample.draw(ctx,0,Math.floor(grid.white*sh)-1,sw,height,0,1,w,1)
          reader.read(ctx.getImageData(0,0,w,2),t)
        }
        const p=Math.floor(100*t/duration)
        if(p!==tick){tick=p;report(clampProgress(t/duration),kind)}
        last=t+sample.duration
      }finally{sample.close()}
    }
    return {lights:reader.finish(Math.min(duration,last)),pages:pages?.finish(duration)??[]}
  }finally{
    signal.removeEventListener('abort',abort)
    input.dispose()
  }
}
const clampProgress=(p:number)=>Math.max(0,Math.min(1,p))
