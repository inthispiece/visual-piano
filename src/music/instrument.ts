import { clamp, pitch, timingOf, type Note, type Song } from './score'

export type Voice='grand'|'light'|'original'
const velocities=[1,3,5,7,9,11,13,16]
const thresholds=[.22,.32,.42,.52,.625,.74,.875]
const tune=[10,13,11,-3,-9,-9,-11,-7,-4,0,-6,-3,-3,-6,-3,0,-4,-8,-8,-5,-7,-8,-12,-13,-12,-17,-17,-27,-38,-38]
export const root=(midi:number)=>3*Math.round(midi/3)
export const rateOf=(midi:number,concert:boolean)=>2**((midi-root(midi)+(concert?tune[(root(midi)-21)/3]*.005:0))/12)
export const layer=(v:number)=>velocities[thresholds.filter(t=>v>=t).length]
export const lightName=(midi:number)=>'piano/'+pitch(root(midi)).replace('♯','s')+'.mp3'
export const sampleName=(midi:number,v:number)=>'grand/'+root(midi)+'-'+layer(v)+'.mp3'
export const releaseName='grand/release.mp3'

export type Stroke={note:Note,v:number,decay:number,release:number}
export function stroke(n:Note,v=n.velocity):Stroke{
  // Longer strings release more slowly. The highest treble strings have
  // no dampers. The physical key-up is independent of the audible decay.
  const decay=n.midi>=89?.59:clamp(.09-(n.midi-60)*.00135,.058,.15)
  return {note:n,v,decay,release:decay*6.8}
}

// Preserve the clock, pedal and dynamics of performed MIDI. For a uniform
// sequencer track, give the top line a little more weight and phrase each
// group. Resolve velocity before selecting the recorded sample layer.
export function performanceOf(song:Song):Stroke[]{
  const {notes}=song
  const range=new Set(notes.map(n=>Math.round(n.velocity*127)))
  const even=range.size<=3&&Math.max(...range)-Math.min(...range)<6&&notes.length>=8
  const shaped=even||timingOf(song)==='notated'
  const autoPedal=shaped&&!notes.some(n=>n.tail-n.off>.06)
  const beat=60/song.bpm
  const result:Stroke[]=[]
  for(let i=0;i<notes.length;){
    let j=i+1,highest=notes[i].midi
    while(j<notes.length&&notes[j].at-notes[i].at<.022){
      highest=Math.max(highest,notes[j].midi);j++
    }
    const t=notes[i].at/beat
    const phrase=.038*Math.sin(t*Math.PI/8-.65)+.018*Math.sin(t*1.68)
    const pulse=Math.abs(t-Math.round(t))<.048?(Math.round(t)%4===0?.036:.012):-.015
    const chord=1/Math.sqrt(1+Math.max(0,j-i-2)*.085)
    for(let k=i;k<j;k++){
      const n=notes[k]
      const emphasis=j-i>1?n.midi===highest?.046:n.midi<highest-10?-.025:-.057:0
      const touch=even?clamp(.54+.64*(n.velocity-.58),.2,.86):n.velocity
      const variation=phrase+pulse+emphasis+.012*Math.sin((i+1)*4.33+n.midi)
      const v=shaped?clamp((touch+variation*(even?1:.46))*chord,.05,.99):n.velocity
      const row=stroke(n,v)
      // A shallow virtual pedal connects legato fragments in printed music
      // and flat sequencer tracks. Keep rests, short articulations, repeated
      // attacks and any explicit sustain markings in the supplied performance.
      if(autoPedal&&n.midi<89&&j<notes.length){
        const next=notes[j]
        const gap=next.at-n.off
        if(gap<.075&&next.midi!==n.midi&&n.off-n.at>.082){
          const semitones=Math.abs(next.midi-n.midi)
          const connected=clamp(1-gap*11)
          const depth=(semitones<2?.027:semitones<4?.073:.108)*connected
          row.decay+=depth*clamp(beat*1.5,.59,1)
          row.release=row.decay*6.8
        }
      }
      result.push(row)
    }
    i=j
  }
  return result
}

export type Track={
  context:BaseAudioContext,bus:GainNode,out:GainNode,limit:DynamicsCompressorNode
}
const rooms=new Map<number,AudioBuffer>()
function room(context:BaseAudioContext){
  const sr=context.sampleRate
  const prior=rooms.get(sr)
  if(prior)return prior
  // Deterministic stereo early reflections and a diffuse, darkening tail.
  // Identical impulses are reused when the offline renderer starts a block.
  const ir=context.createBuffer(2,Math.round(1.55*sr),sr)
  let seed=123456
  const noise=()=>((seed=Math.imul(seed,1664525)+1013904223|0)/2147483648)
  for(let c=0;c<2;c++){
    const data=ir.getChannelData(c)
    let low=0,sum=0
    for(let i=Math.round(.022*sr);i<data.length;i++){
      const t=i/sr
      low+=(noise()-low)*.46/(1+5*t)
      data[i]=low*Math.exp(-3.06*t)
      sum+=data[i]*data[i]
    }
    const gain=.81/Math.sqrt(sum)
    for(let i=0;i<data.length;i++)data[i]*=gain
    const times=c?[.0151,.0226,.031,.0412,.0624]:[.0117,.0197,.0279,.0395,.053]
    times.forEach((t,i)=>{data[Math.round(t*sr)]+=[.34,-.28,.23,.17,-.13][i]})
  }
  rooms.set(sr,ir)
  return ir
}

export function mixBus(context:BaseAudioContext,concert:boolean):Track{
  const bus=context.createGain(),out=context.createGain(),limit=context.createDynamicsCompressor()
  bus.connect(out)
  if(concert){
    const wet=context.createGain(),filter=context.createBiquadFilter(),reverb=context.createConvolver()
    wet.gain.value=.31
    filter.type='highpass'
    filter.frequency.value=140
    filter.Q.value=-3
    reverb.normalize=false
    reverb.buffer=room(context)
    bus.connect(filter).connect(reverb).connect(wet).connect(out)
  }
  limit.threshold.value=concert?-8:-10
  limit.knee.value=12
  limit.ratio.value=4
  limit.attack.value=.004
  limit.release.value=.18
  out.connect(limit).connect(context.destination)
  return {context,bus,out,limit}
}
