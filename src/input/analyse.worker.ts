import * as ort from 'onnxruntime-web/wasm'
import wasm from '../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm?url'
import { unzipSync } from 'fflate'
import { frameSamples, overlap, quickRate, stride, transcribe, windowSamples, type AudioMode } from './audio'
import { hop, logMel, pianoNotes, type Prediction } from './piano'
import type { Token } from './notation'
import { closeOttava } from './bracket'
import type { Key, Values } from '../i18n'

ort.env.wasm.numThreads=1
ort.env.wasm.wasmPaths={wasm:new URL(wasm,self.location.href).href}
ort.env.logLevel='error'
type Session=ort.InferenceSession
let encoder:Session,decoder:Session
let base=''
const post=(message:object)=>self.postMessage(message)
// Send message identifiers and values, not translated text or a second
// copy of the language catalogs, across the worker boundary.
const update=(value:number,key:Key,values?:Values,seconds?:number)=>
  post({type:'progress',value,key,values,seconds})
class Failure extends Error {
  constructor(readonly key:Key,readonly model=false){super(key)}
}

// Treat caches as optional. A truncated entry or a blocked CacheStorage
// must never permanently disable recognition on the next import.
const checks:Record<string,[number,string]>={
  'homr-encoder.zip':[48274504,'788a5a12836a4ec650ce1003f804ca9bcedfef748a2731bae403fd7be950cf89'],
  'homr-decoder.zip':[38458614,'92de68e9e5c83164e23c65b8e07f6ace3cc8df86eac26635bceeed7e6a33c978'],
  'piano-3c0d3779.onnx':[20492588,'3c0d3779ed5db448cfe99c815d54bee771476e3d478b5d31dc9035ded6db0cf9'],
  'basic-pitch.onnx':[230444,'2c3c1d144bfa61ad236e92e169c13535c880469a12a047d4e73451f2c059a0ec']
}
async function valid(file:string,data:Uint8Array<ArrayBuffer>){
  if(data.length!==checks[file][0])return false
  if(!self.crypto?.subtle)return true
  const hash=await crypto.subtle.digest('SHA-256',data)
  return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('')===checks[file][1]
}

async function bytes(file:string,start:number,scale:number){
  const url=new URL('models/'+file,base).href
  let cached:Cache|undefined
  try{
    cached=await self.caches?.open('pianora-models-617-v1')
    const match=await cached?.match(url)
    if(match){
      const data=new Uint8Array(await match.arrayBuffer())
      if(await valid(file,data))return data
      await cached?.delete(url)
    }
  }catch{ /* Private browsing can deny storage access. */ }
  for(const retry of [false,true]){
    try{
      const result=await download(url,file,start,scale,retry)
      if(!await valid(file,result))throw new Failure('modelInvalid',true)
      await cached?.put(url,new Response(result)).catch(()=>{})
      return result
    }catch(e){
      if(!retry)continue
      if(e instanceof Failure)throw e
      throw new Failure(file.startsWith('homr')?'downloadSheet':'downloadAudio',true)
    }
  }
  throw new Failure('modelLoad',true)
}
async function download(url:string,file:string,start:number,scale:number,retry:boolean){
  const response=await fetch(url,{cache:retry?'reload':'default'})
  if(!response.ok || !response.body || response.headers.get('Content-Type')?.includes('text/html'))
    throw new Failure('modelSetup',true)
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
      update(start+scale*fraction,file.includes('homr')?'loadSheet':'loadAudio')
    }
  }
  const result=new Uint8Array(size)
  let j=0
  for(const chunk of chunks){ result.set(chunk,j);j+=chunk.length }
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
    update(.07+.92*Math.min(1,(frame+stride)/frames),'pitchProgress')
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
    const eta=i===0?undefined:Math.ceil((performance.now()-start)/1000*(frames-i)/i)
    update(.11+.87*i/frames,'pianoSeconds',{current:Math.floor(i/100),total:Math.ceil(frames/100)},eta)
    const mel=new ort.Tensor('float32',logMel(pcm,a,b,gain),[1,1,b-a,229])
    const out=await model.run({mel})
    for(const name of Object.keys(p) as (keyof Prediction)[]){
      const values=out[name].data as Float32Array
      p[name].set(values.subarray((i-a)*88,(end-a)*88),i*88)
    }
  }
  update(.99,'chordProgress')
  return pianoNotes(p,pcm)
}

async function audio(pcm:Float32Array,mode:AudioMode){
  let peak=0
  for(const v of pcm)peak=Math.max(peak,Math.abs(v))
  if(peak<.0003) throw new Failure('silent')
  const notes=mode==='quick'?await quick(pcm,peak):await precise(pcm,peak)
  if(!notes.length) throw new Failure('noPiano')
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
  if(stream.length>=608)return null
  return closeOttava(stream,row)
}

async function sheet(rows:Uint8Array[]){
  if(!encoder)encoder=await load('homr-encoder.zip',0,.16)
  if(!decoder)decoder=await load('homr-decoder.zip',.16,.14)
  const lines:Token[][]=[],skipped:number[]=[]
  for(const [k,row] of rows.entries()){
    update(.31+.69*k/rows.length,'readSystem',{index:k+1,total:rows.length})
    const line=await readSystem(row)
    if(line)lines.push(line)
    else skipped.push(k+1)
  }
  return {lines,skipped}
}

self.onmessage=async ({data})=>{
  base=data.base
  try{
    const result=data.kind==='audio'?await audio(data.pcm,data.mode):await sheet(data.rows)
    post({type:'done',result})
  }catch(e){
    const err=e instanceof Error?e.message:String(e)
    post({type:'error',key:e instanceof Failure?e.key:'recognitionError',model:e instanceof Failure&&e.model,detail:err})
  }
}
