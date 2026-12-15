import { writeMidi, type MidiEvent } from 'midi-file'
import { clamp, score, type Note, type Song } from '../music/score'

type Event = {tick:number; cmd:number; channel:number; a:number; b:number; track:number}
// Optional FF 7F sequencer metadata, scoped to one track, tick, channel
// and note. Ordinary MIDI software ignores it and plays the usual notes.
const fingering=[0x7d,...Array.from('Pianora',c=>c.charCodeAt(0)),1]
const invalid = () => new Error('MIDI 文件不完整或格式异常，请检查原文件。')

// Bound every variable-length field by its track. Parse running status before merging
// tracks, so a tempo meta-event on track 0 governs both hands.
function events(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  if (bytes.length<14 || view.getUint32(0)!==0x4d546864) throw invalid()
  const type=view.getUint16(8), count=view.getUint16(10), div=view.getUint16(12)
  if (type>1) throw new Error('请将独立片段的 MIDI 保存为标准格式 0 或 1。')
  if (!div || count>2048 || !count || view.getUint32(4)<6) throw invalid()
  let pos = 8+view.getUint32(4)
  const list:Event[]=[]
  for (let tr=0; tr<count; ++tr) {
    if (pos+8>bytes.length || view.getUint32(pos)!==0x4d54726b) throw invalid()
    const end=pos+8+view.getUint32(pos+4)
    pos+=8
    if(end>bytes.length) throw invalid()
    const read = () => {
      if (pos>=end) throw invalid()
      return bytes[pos++]
    }
    const len = () => {
      let value=0
      for (let i=0;i<4;i++){
        const v=read()
        value=value*128+(v&127)
        if(!(v&128)) return value
      }
      throw invalid()
    }
    let tick=0, run=0
    const push = (cmd:number, channel=0, a=0, b=0) => {
      if (list.length>1000000) throw new Error('MIDI 事件过多，请按段导入。')
      list.push({tick,cmd,channel,a,b,track:tr})
    }
    while(pos<end) {
      tick+=len()
      let status=read()
      if (status<128) {
        if (!run) throw invalid()
        status=run
        --pos
      }
      if(status===255) {
        const meta=read(), size=len()
        if(pos+size>end) throw invalid()
        if(meta===81 && size===3) push(81,0,(bytes[pos]<<16)+(bytes[pos+1]<<8)+bytes[pos+2])
        if(meta===127 && size===fingering.length+3 && fingering.every((v,j)=>bytes[pos+j]===v)){
          const k=pos+fingering.length,c=bytes[k],note=bytes[k+1],code=bytes[k+2]
          if(c<16 && note<128 && code<16 && (code&7)>0 && (code&7)<=5)push(127,c,note,code)
        }
        pos+=size
        if (meta===47) break
      } else if (status===240 || status===247) {
        run=0
        const size=len()
        pos+=size
        if(pos>end) throw invalid()
      } else {
        run=status
        const cmd=status>>4, channel=status&15, a=read(), b=cmd===12||cmd===13?0:read()
        if (cmd===15 || a>127 || b>127) throw invalid()
        if (cmd===8 || cmd===9 || cmd===12 || (cmd===11 && [64,120,121,123].includes(a))) push(cmd,channel,a,b)
      }
    }
    push(0)
    pos=end
  }
  return { list:list.sort((a,b)=>a.tick-b.tick),div }
}

export function fromMidi(bytes: Uint8Array, title: string, pianoOnly=true): Song {
  const {list,div}=events(bytes)
  const notes:Note[]=[]
  const active=new Map<number,Note>()
  const marked=new Map<number,number>()
  const channels=Array.from({length:16},()=>({sustain:false, pending:new Set<Note>(),program:0}))
  let tick=0, now=0, tempo=500000, bpm=0
  const frameRate=256-(div>>8)===29?30000/1001:256-(div>>8)
  if((div&0x8000) && (!(div&255) || ![24,25,29,30].includes(256-(div>>8))))throw invalid()
  const fps=div&0x8000 ? frameRate*(div&255) : 0
  let skipped=0
  const hints=new Map<number, Note[]>()
  const pedalOff = (channel:number) => {
    const state=channels[channel]
    for (const n of state.pending) n.tail=Math.max(n.off,now)
    state.pending.clear()
    state.sustain=false
  }
  const release = (id:number) => {
    const n=active.get(id)
    if(!n) return
    n.off=n.tail=Math.max(n.at+.018,now)
    active.delete(id)
    const state=channels[id>>7]
    if(state.sustain) state.pending.add(n)
  }
  for(const e of list) {
    now+=(e.tick-tick)*(fps?1/fps:tempo/(div*1e6))
    if(tick!==e.tick)marked.clear()
    tick=e.tick
    const {cmd,channel,a,b}=e
    const state=channels[channel]
    const id=channel*128+a
    const mark=e.track*2048+id
    if(cmd===127)marked.set(mark,b)
    else if(cmd===81 && a>0) {
      tempo=a
      if(!bpm || !now) bpm=60000000/tempo
    } else if(cmd===12) state.program=a
    else if(cmd===9 && b>0) {
      if(channel===9 || (pianoOnly && state.program>7)){skipped++;continue}
      release(id)
      const n:Note={at:now,off:now+.3,tail:now+.3,midi:a,velocity:b/127}
      const code=marked.get(mark)
      if(code!==undefined){
        n.preferred=(code&7) as Note['preferred']
        n.hint=code&8?'L':'R'
        marked.delete(mark)
      }
      notes.push(n)
      active.set(id,n)
      if(!hints.has(e.track)) hints.set(e.track,[])
      hints.get(e.track)!.push(n)
    } else if(cmd===8 || cmd===9) release(id)
    else if(cmd===11){
      if(a===64 && b>=64) state.sustain=true
      if((a===64 && b<64) || a===120 || a===121) pedalOff(channel)
      if(a===120 || a===123) for(const k of active.keys()) if((k>>7)===channel) release(k)
    }
  }
  if(!notes.length && pianoOnly && skipped) return fromMidi(bytes,title,false)
  if(!notes.length) throw new Error('这个 MIDI 没有可演奏的音符，鼓轨会被自动忽略。')
  for (const [id,n] of active) {
    n.off=n.tail=Math.max(now,n.at+.22)
    active.delete(id)
  }
  for(let i=0;i<16;i++) pedalOff(i)
  if (hints.size===2) {
    const avg=(ns:Note[])=>ns.reduce((r,n)=>r+n.midi,0)/ns.length
    const tracks=[...hints.values()].sort((a,b)=>avg(a)-avg(b))
    if(avg(tracks[1])-avg(tracks[0])>5) {
      tracks.forEach((ns,idx)=>ns.forEach(n=>n.hint??=idx?'R':'L'))
    }
  }
  const notices=skipped?['已忽略 '+skipped+' 个鼓轨或非钢琴音符。']:[]
  return score({title,by:'本地 MIDI',source:'MIDI',notes,bpm:Math.round(bpm||120),notices})
}

// Flatten tempo changes onto an absolute time axis while preserving real elapsed times.
// Two tracks make the result easy to inspect in a sequencer.
export function toMidi(song:Song, rate=1):Uint8Array<ArrayBuffer> {
  const bpm=clamp(song.bpm,30,270)
  const tempo=Math.round(6e7/bpm)
  const tick=(s:number)=>Math.round(s*1e6*480/tempo/rate)
  const tracks: MidiEvent[][]=[]
  tracks.push([{type:'setTempo', microsecondsPerBeat:tempo, deltaTime:0},{type:'endOfTrack',deltaTime:0}])
  for (const [hand,side] of (['R','L'] as const).entries()) {
    const ev:{tick:number,priority:number,message:MidiEvent}[]=[]
    // Keep dry notes independent from CC64. Each additional channel can
    // model a distinct overlapping pedal release, even after manual edits.
    const lanes=(hand?[3,5,7,11,13,15]:[2,4,6,8,10,12,14]).map(channel=>({channel,until:-1}))
    const pedal=(channel:number,at:number,on:boolean)=>ev.push({
      tick:at,priority:on?1:0,
      message:{channel,deltaTime:0,type:'controller',controllerType:64,value:on?127:0}
    })
    const notes=song.notes.filter(n=>(n.hint??(n.midi<60?'L':'R'))===side).sort((a,b)=>a.off-b.off)
    for(const n of notes) {
      let channel=hand,off=Math.max(tick(n.at)+1,tick(n.off))
      const tail=tick(n.tail)
      if(tail>off){
        const lane=lanes.find(l=>l.until===tail)??lanes.find(l=>l.until<=off)
        if(lane){
          channel=lane.channel
          if(lane.until!==tail){
            pedal(channel,off,true)
            pedal(channel,tail,false)
            lane.until=tail
          }
        }else off=tail
      }
      if(n.preferred){
        const data=[...fingering,channel,n.midi,n.preferred+hand*8]
        ev.push({tick:tick(n.at),priority:2.5,message:{type:'sequencerSpecific',data,deltaTime:0}})
      }
      const params={channel,deltaTime:0,noteNumber:n.midi}
      ev.push({tick:tick(n.at),priority:3,message:{...params,type:'noteOn',velocity:Math.max(1,Math.round(n.velocity*127))}})
      ev.push({tick:off,priority:2,message:{...params,type:'noteOff',velocity:0}})
    }
    let last=0
    const tr=ev.sort((a,b)=>a.tick-b.tick || a.priority-b.priority).map(({tick,message})=>{
      message.deltaTime=tick-last
      last=tick
      return message
    })
    tr.push({type:'endOfTrack',deltaTime:0})
    tracks.push(tr)
  }
  return Uint8Array.from(writeMidi({header:{format:1,numTracks:tracks.length,ticksPerBeat:480},tracks}))
}
