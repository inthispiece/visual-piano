import { t, UserError } from '../i18n'
import { clamp, type Recording } from './score'

type Stereo=[Float32Array,Float32Array]
const silence=(length:number):Stereo=>[new Float32Array(length),new Float32Array(length)]
const decoded=new WeakMap<Recording,AudioBuffer>()

// Read only the part needed for this export block. Using packet timestamps
// also preserves leading silence, encoder priming and gaps in the MP4.
async function slice(source:Recording,start:number,frames:number,sr:number){
  const samples=silence(frames)
  const offset=source.offset??0
  const copy=(buffer:AudioBuffer,timestamp:number)=>{
    const rate=buffer.sampleRate
    timestamp-=offset
    const a=Math.max(0,Math.round((Math.max(0,timestamp)-start)*sr))
    const b=Math.min(frames,Math.round((Math.min(source.duration,timestamp+buffer.duration)-start)*sr))
    for(let c=0;c<2;c++){
      const signal=buffer.getChannelData(Math.min(c,buffer.numberOfChannels-1))
      for(let j=a;j<b;j++){
        const p=clamp((j/sr+start-timestamp)*rate,0,signal.length-1),k=Math.floor(p)
        samples[c][j]=signal[k]+((signal[k+1]??signal[k])-signal[k])*(p-k)
      }
    }
  }
  const prior=decoded.get(source)
  if(prior){copy(prior,0);return samples}
  const {Input,BlobSource,MP4,AudioBufferSink}=await import('mediabunny')
  const input=new Input({source:new BlobSource(source.file),formats:[MP4]})
  try{
    const track=await input.getPrimaryAudioTrack()
    if(track&&await track.canDecode()){
      const sink=new AudioBufferSink(track)
      for await(const {buffer,timestamp} of sink.buffers(Math.max(0,offset+start-.08),offset+start+frames/sr+.05))
        copy(buffer,timestamp)
      return samples
    }
  }catch{ /* Safari may only expose AAC through Web Audio. */ }
  finally{input.dispose()}
  if(source.file.size>220*1024*1024)throw new UserError(t('clipDecode'))
  const ctx=new OfflineAudioContext(2,1,sr)
  const buffer=await ctx.decodeAudioData(await source.file.arrayBuffer())
    .catch(()=>{throw new UserError(t('originalDecode'))})
  decoded.set(source,buffer)
  copy(buffer,0)
  return samples
}

// Waveform-similarity overlap-add for pitch-preserving non-1x export.
// Both channels use the same splice. Re-anchor every second so the bounded
// pre-roll gives identical seams on either side of a five-second block.
export function stretch(x:Stereo,frames:number,rate:number,sr:number,first:number,base:number){
  const hop=Math.round(sr*.02),radius=Math.round(sr*.008)
  const left=Math.floor(first/hop/50)*50
  const start=left===Math.floor(first/hop)&&left>0?left-50:left
  const end=Math.ceil((first+frames)/hop)
  const out=silence(frames)
  let previous=0
  for(let i=start;i<end;i++){
    const center=Math.round(i*hop*rate-base)
    let best=center
    if(i%50!==0){
      const target=previous+hop
      const quality=(p:number)=>{
        let xx=0,yy=0,xy=0
        for(let k=0;k<hop;k+=8){
          const a=x[0][target+k]+x[1][target+k],b=x[0][p+k]+x[1][p+k]
          xx+=a*a;yy+=b*b;xy+=a*b
        }
        return xy/Math.sqrt(1e-16+xx*yy)-.065*((p-center)/radius)**2
      }
      let value=quality(center)
      const consider=(p:number)=>{
        const q=quality(p)
        if(q>value){best=p;value=q}
      }
      for(let delta=-radius;delta<=radius;delta+=6)consider(center+delta)
      const coarse=best
      for(let k=-5;k<=5;k++)consider(coarse+k)
    }
    const offset=i*hop-first
    for(let k=Math.max(0,-offset);k<Math.min(hop,frames-offset);k++){
      const weight=i===0?1:.5-.5*Math.cos(Math.PI*k/hop)
      for(let c=0;c<2;c++){
        const a=x[c][previous+hop+k]??0,b=x[c][best+k]??0
        out[c][offset+k]=a+(b-a)*weight
      }
    }
    previous=best
  }
  return out
}

export async function recordedBlock(source:Recording,from:number,rate:number,frames:number,sr:number){
  const first=Math.round(from*sr/rate)
  const base=rate===1?first:Math.floor((Math.floor(first/sr)-1)*sr*rate)-Math.ceil(.02*sr)
  const length=rate===1?frames:Math.ceil((first+frames)*rate-base+.09*sr)
  const data=await slice(source,base/sr,length,sr)
  const pcm=rate===1?data:stretch(data,frames,rate,sr,first,base)
  const out=new AudioBuffer({length:frames,numberOfChannels:2,sampleRate:sr})
  for(let i=0;i<2;i++)out.getChannelData(i).set(pcm[i])
  return out
}
