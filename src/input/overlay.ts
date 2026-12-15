import { aligned, detectKeyboard, KeyTracker, type Keyboard, type Marked } from './keyboard'

// A general video has no reliable visual hand labels. Only consider a
// 52-white-key diagram which is stationary in at least two separated frames.
export async function readOverlay(file:File,duration:number,signal:AbortSignal,report:(v:number)=>void):Promise<Marked[]>{
  if(typeof VideoDecoder==='undefined'||typeof OffscreenCanvas==='undefined')return []
  const {Input,BlobSource,MP4,VideoSampleSink}=await import('mediabunny')
  const input=new Input({source:new BlobSource(file),formats:[MP4]})
  const abort=()=>input.dispose()
  signal.addEventListener('abort',abort,{once:true})
  try{
    const track=await input.getPrimaryVideoTrack()
    if(!track||!await track.canDecode())return []
    // Readback only needs a few KB. A hardware frame otherwise forces some
    // browsers to synchronise and copy the entire texture twice per frame.
    const sink=new VideoSampleSink(track,{hardwareAcceleration:'prefer-software'})
    const frames:Keyboard[]=[]
    const w=960,h=Math.round(w*track.displayHeight/track.displayWidth)
    if(h<50||h>2000)return []
    const canvas=new OffscreenCanvas(w,h)
    const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:true})
    if(!ctx)return []
    let grid:Keyboard|undefined
    for(const t of [Math.min(duration*.19,2),Math.min(duration*.48,8),duration*.72]){
      signal.throwIfAborted()
      const sample=await sink.getSample(t)
      if(!sample)continue
      try{
        sample.draw(ctx,0,0,w,h)
        const hit=detectKeyboard(ctx.getImageData(0,0,w,h))
        if(hit){
          grid=frames.find(f=>aligned(f,hit))
          if(grid)break
          frames.push(hit)
        }
      }finally{sample.close()}
    }
    if(!grid)return []
    const reader=new KeyTracker(grid)
    canvas.height=2
    let tick=-1,last=0,direct=true
    const strip=new Uint8Array(8*track.displayWidth)
    for await(const sample of sink.samples()){
      try{
        signal.throwIfAborted()
        const {displayWidth:sw,displayHeight:sh,timestamp:t}=sample
        if(t>duration+.05)break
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
        if(p!==tick){tick=p;report(clampProgress(t/duration))}
        last=t+sample.duration
      }finally{sample.close()}
    }
    return reader.finish(Math.min(duration,last))
  }finally{
    signal.removeEventListener('abort',abort)
    input.dispose()
  }
}
const clampProgress=(p:number)=>Math.max(0,Math.min(1,p))
