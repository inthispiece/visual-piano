import * as ort from 'onnxruntime-web/wasm'
import wasm from '../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm?url'
import { unzipSync } from 'fflate'
import { frameSamples, overlap, quickRate, stride, transcribe, windowSamples, type AudioMode } from './audio'
import { hop, logMel, pianoNotes, type Prediction } from './piano'
import type { Token } from './notation'
import { closeOttava } from './bracket'

ort.env.wasm.numThreads=1
ort.env.wasm.wasmPaths={wasm:new URL(wasm,self.location.href).href}
ort.env.logLevel='error'
type Session=ort.InferenceSession
let encoder:Session,decoder:Session
let base=''
const post=(message:object)=>self.postMessage(message)
const update=(value:number,label:string)=>post({type:'progress',value,label})

async function bytes(file:string,start:number,scale:number) {
  const url=new URL('models/'+file,base).href
  const cached=await self.caches?.open('pianora-models-617-v1').catch(()=>null)
  const match=await cached?.match(url).catch(()=>null)
  if(match) return new Uint8Array(await match.arrayBuffer())
  const response=await fetch(url)
  if(!response.ok || !response.body || response.headers.get('Content-Type')?.includes('text/html'))
    throw new Error('无法载入识别模型，请确认网络正常。自建版本需先运行 npm run models。')
  const total=Number(response.headers.get('content-length'))
  const reader=response.body.getReader()
  const chunks:Uint8Array[]=[]
  let size=0,tick=-1
  for(;;){
    const {done,value}=await reader.read()
    if(done) break
    size+=value.length;chunks.push(value)
    const fraction=total?size/total:.5
    if(Math.floor(fraction*80)!==tick){
      tick=Math.floor(fraction*80)
      update(start+scale*fraction,'正在载入'+(file.includes('homr')?'乐谱':'声音')+'识别模型')
    }
  }
  const result=new Uint8Array(size)
  let j=0
  for(const chunk of chunks){ result.set(chunk,j);j+=chunk.length }
  if(file.startsWith('homr-') && size!==(file.includes('encoder')?48274504:38458614))
    throw new Error('识谱模型下载不完整，请再试一次。')
  if(file.startsWith('piano-') && size!==20492588)
    throw new Error('钢琴模型下载不完整，请再试一次或选择快速识别。')
  await cached?.put(url,new Response(result)).catch(()=>{})
  return result
}

async function load(file:string,start:number,scale:number) {
  const content=await bytes(file,start,scale)
  const data=file.endsWith('.zip')?Object.values(unzipSync(content))[0]:content
  return ort.InferenceSession.create(data,{executionProviders:['wasm'],graphOptimizationLevel:'all'})
}

async function quick(pcm:Float32Array,peak:number){
  const session=await load('basic-pitch.onnx',0,.065)
  const frames=Math.ceil(pcm.length/frameSamples)
  const onsets=new Float32Array(88*frames)
  const tones=new Float32Array(88*frames)
  const chunk=new Float32Array(windowSamples)
  for(let frame=0;frame<frames;frame+=stride){
    const offset=(frame-overlap)*frameSamples
    chunk.fill(0)
    const gain=peak<.13?.23/peak:1
    for(let j=Math.max(0,-offset);j<windowSamples && j+offset<pcm.length;j++) chunk[j]=pcm[j+offset]*gain
    const inputs={[session.inputNames[0]]:new ort.Tensor('float32',chunk,[1,windowSamples,1])}
    const data=await session.run(inputs)
    const end=88*(overlap+Math.min(stride,frames-frame))
    const copy=(values:Float32Array,key:string)=>{
      const raw=data[key].data as Float32Array
      values.set(raw.subarray(88*overlap,end),88*frame)
    }
    copy(onsets,'StatefulPartitionedCall:2')
    copy(tones,'StatefulPartitionedCall:1')
    update(.07+.92*Math.min(1,(frame+stride)/frames),'正在识别音高与节奏')
  }
  return transcribe(onsets,tones,pcm.length/quickRate)
}

async function precise(pcm:Float32Array,peak:number){
  const model=await load('piano-3c0d3779.onnx',0,.10)
  const frames=Math.ceil(pcm.length/hop)
  const buffer=()=>new Float32Array(frames*88)
  const p:Prediction={onset:buffer(),velocity:buffer(),frame:buffer(),offset:buffer()}
  const chunk=440,margin=65
  const gain=peak<.09?.16/peak:1
  const start=performance.now()
  for(let i=0;i<frames;i+=chunk){
    // Include recurrent context on both sides of an internal cut. Keep
    // only the centre predictions so a held chord crosses chunks once.
    const end=Math.min(i+chunk,frames)
    const a=Math.max(0,i-margin),b=Math.min(frames,end+margin)
    const eta=i===0?'':' · 预计还需 '+Math.ceil((performance.now()-start)/1000*(frames-i)/i)+' 秒'
    update(.11+.87*i/frames,'识别钢琴演奏 '+Math.floor(i/100)+' / '+Math.ceil(frames/100)+' 秒'+eta)
    const mel=new ort.Tensor('float32',logMel(pcm,a,b,gain),[1,1,b-a,229])
    const out=await model.run({mel})
    for(const name of Object.keys(p) as (keyof Prediction)[]){
      const values=out[name].data as Float32Array
      p[name].set(values.subarray((i-a)*88,(end-a)*88),i*88)
    }
  }
  update(.99,'整理和弦与力度')
  return pianoNotes(p,pcm)
}

async function audio(pcm:Float32Array,mode:AudioMode){
  let peak=0
  for(const v of pcm)peak=Math.max(peak,Math.abs(v))
  if(peak<.0003) throw new Error('音轨中没有可听的音乐，请检查原视频。')
  const notes=mode==='quick'?await quick(pcm,peak):await precise(pcm,peak)
  if(!notes.length) throw new Error('没有识别出音符。请换用声音清楚、伴奏较少的钢琴独奏 MP4。')
  return notes
}

const integer=(n:number,shape=[1,1])=>new ort.Tensor('int64',BigInt64Array.of(BigInt(n)),shape)
function top(output:ort.Tensor){
  const a=output.data as Float32Array
  let best=0
  for(let i=1;i<a.length;i++) if(a[i]>a[best]) best=i
  return best
}

async function readSystem(row:Uint8Array){
  const x=Float32Array.from(row,n=>(n/255-.7931)/.1738)
  const input=new ort.Tensor('float32',x,[1,1,256,1280])
  const {output}=await encoder.run({input})
  const part=new ort.Tensor('float32',(output.data as Float32Array).subarray(0,512),[1,1,512])
  const parts=['rhythms','pitchs','lifts','articulations','slurs']
  const stream:Token[]=[]
  const feed:Record<string,ort.Tensor>={context:output}
  parts.forEach((key,i)=>feed[key]=integer(i===0?1:0))
  for(let i=0;i<32;i++) feed['cache_in'+i]=new ort.Tensor('float32',new Float32Array(),[1,8,0,64])
  for(let step=0;step<608;step++){
    feed.cache_len=integer(step,[1])
    const result=await decoder.run(feed)
    const ids=parts.map(name=>top(result['out_'+name]))
    if(ids[0]===2 || ids[0]===0) break
    const position=top(result.out_positions)
    stream.push([ids[0],ids[1],ids[2],position,ids[4]])
    feed.context=part
    parts.forEach((key,i)=>feed[key]=integer(ids[i]))
    for(let i=0;i<32;i++) feed['cache_in'+i]=result['cache_out'+i]
  }
  if(stream.length>=608) throw new Error('谱面过于密集。请裁开谱行或换用更清晰的 PDF。')
  return closeOttava(stream,row)
}

async function sheet(rows:Uint8Array[]){
  if(!encoder)encoder=await load('homr-encoder.zip',0,.16)
  if(!decoder)decoder=await load('homr-decoder.zip',.16,.14)
  const out:Token[][]=[]
  for(const [k,row] of rows.entries()){
    update(.31+.69*k/rows.length,'识别第 '+(k+1)+' / '+rows.length+' 行谱表')
    out.push(await readSystem(row))
  }
  return out
}

self.onmessage=async ({data})=>{
  base=data.base
  try{
    const result=data.kind==='audio'?await audio(data.pcm,data.mode):await sheet(data.rows)
    post({type:'done',result})
  }catch(e){
    const err=e instanceof Error?e.message:String(e)
    post({type:'error',message:/[\u4e00-\u9fff]/.test(err)?err:'识别失败。请用新版浏览器重试，或改用 MIDI。',detail:err})
  }
}
