import { clamp, pitch, upper, type Note, type Song } from './score'

const sampleKey=(midi:number)=>3*Math.round(midi/3)
const sampleName=(midi:number)=>pitch(midi).replace('♯','s')+'.mp3'
const release=.46
type Track = {context:BaseAudioContext, bus:GainNode,limit:DynamicsCompressorNode}

function mixBus(context:BaseAudioContext):Track {
  const bus=context.createGain()
  const limit=context.createDynamicsCompressor()
  limit.threshold.value=-10
  limit.knee.value=12
  limit.ratio.value=4
  limit.attack.value=.004
  limit.release.value=.18
  bus.connect(limit).connect(context.destination)
  return {context,bus,limit}
}

export class Piano {
  private buffers=new Map<number,Promise<AudioBuffer>>()
  private decoded=new Map<number,AudioBuffer>()
  private audio?:AudioContext
  private track?:Track
  private voices=new Set<AudioBufferSourceNode>()
  private volume=.78
  private refTime=0
  private refSong=0
  private position=0
  private rate=1
  private next=0
  private live?:Song
  private timer?:number
  private generation=0

  private async prepare(notes:Note[],context:BaseAudioContext){
    const keys=new Set(notes.map(n=>sampleKey(n.midi)))
    await Promise.all([...keys].map(async midi=>{
      if(!this.buffers.has(midi)){
        const sample=fetch(import.meta.env.BASE_URL+'piano/'+sampleName(midi))
          .then(response=>{
            if(!response.ok) throw new Error()
            return response.arrayBuffer()
          }).then(data=>context.decodeAudioData(data))
          .then(buffer=>{this.decoded.set(midi,buffer);return buffer})
          .catch(()=>{this.buffers.delete(midi);throw new Error('钢琴采样载入失败，请检查网络后重试。')})
        this.buffers.set(midi,sample)
      }
      return this.buffers.get(midi)
    }))
  }

  private note(track:Track,n:Note,start:number,seek:number,speed:number){
    const {context,bus}=track
    const sampled=sampleKey(n.midi)
    const buffer=this.decoded.get(sampled)!
    const factor=2**((n.midi-sampled)/12)
    const offset=Math.max(0,(seek-n.at)/speed)
    const when=Math.max(start,start+(n.at-seek)/speed)
    const duration=(n.tail-n.at)/speed
    if(offset*factor>=buffer.duration || offset>=duration+release) return
    const head=context.createBufferSource()
    head.buffer=buffer
    head.playbackRate.value=factor
    const gain=context.createGain()
    const v=n.velocity
    const peak=.72*v**1.04 * clamp(1+(n.midi-56)*.008,.76,1.28)
    const level=peak*Math.exp(-Math.max(0,offset-duration)*12)
    gain.gain.setValueAtTime(offset>.01?.00001:level,when)
    gain.gain.linearRampToValueAtTime(level,when+.006)
    const off=when+Math.max(.007,duration-offset)
    gain.gain.setValueAtTime(level,off)
    gain.gain.exponentialRampToValueAtTime(.00001,off+release)
    const filter=context.createBiquadFilter()
    filter.type='lowpass'
    filter.frequency.value=clamp(1600+v*v*11200+Math.max(0,n.midi-59)*90,1400,19000)
    filter.Q.value=-2
    const pan=context.createStereoPanner()
    pan.pan.value=clamp((n.midi-63)/126,-.35,.35)
    head.connect(filter).connect(gain).connect(pan).connect(bus)
    if(context===this.audio){
      this.voices.add(head)
      head.addEventListener('ended',()=>this.voices.delete(head),{once:true})
    }
    head.start(when,offset*factor+.004)
    head.stop(off+release+.001)
  }

  private context() {
    if(!this.audio) {
      this.audio=new AudioContext({latencyHint:'interactive'})
      this.track=mixBus(this.audio)
      this.track.bus.gain.value=this.volume
    }
    return this.audio
  }

  setVolume(value:number) {
    this.volume=clamp(value,0,1)
    if(this.track) this.track.bus.gain.setTargetAtTime(this.volume,this.track.context.currentTime,.016)
  }

  get playing(){return !!this.live}
  get time(){
    if(!this.live || !this.audio) return this.refSong
    const stamp=this.audio.getOutputTimestamp?.()
    // The output position is updated in audio blocks. Interpolate to this
    // display frame; reading only contextTime makes several frames share
    // one pose, followed by a jump on the next audio callback.
    const now=this.audio.currentTime
    const lag=stamp?.performanceTime!==undefined?(performance.now()-stamp.performanceTime)/1000:0
    const played=stamp?.contextTime && Math.abs(now-stamp.contextTime)<.2 && Math.abs(lag)<.15
      ?Math.min(now,stamp.contextTime+lag):now
    const at=this.refSong+(played-this.refTime)*this.rate
    // Revised device latency estimates can move a few milliseconds backwards.
    return this.position=Math.min(this.live.length,Math.max(this.position,at))
  }

  stop(){
    this.refSong=this.time
    this.generation++
    this.live=undefined
    window.clearInterval(this.timer)
    const old=this.track
    if(old && this.voices.size) {
      const at=old.context.currentTime
      old.bus.gain.cancelScheduledValues(at)
      old.bus.gain.setTargetAtTime(0,at,.006)
      for(const head of this.voices) head.stop(at+.034)
      this.voices.clear()
      this.track=mixBus(old.context)
      this.track.bus.gain.value=this.volume
      window.setTimeout(()=>{old.bus.disconnect();old.limit.disconnect()},120)
    }
  }

  async start(song:Song,from:number,rate:number) {
    this.stop()
    const ticket=this.generation
    const audio=this.context()
    await audio.resume()
    await this.prepare(song.notes,audio)
    if(ticket!==this.generation) return false
    this.rate=rate
    this.live=song
    this.position=this.refSong=from
    this.refTime=audio.currentTime+.033
    this.next=upper(song.notes,from,n=>n.at)
    // Resume attacks that are still resonating when seeking into held chords.
    for(let i=0;i<this.next;i++){
      const n=song.notes[i]
      if(n.tail>from) this.note(this.track!,n,this.refTime,from,rate)
    }
    const schedule=()=>{
      const until=from+(audio.currentTime-this.refTime+.42)*rate
      while(this.next<song.notes.length && song.notes[this.next].at<until) {
        const n=song.notes[this.next++]
        if(n.tail<until-.48*rate) continue
        this.note(this.track!,n,this.refTime,from,rate)
      }
    }
    schedule()
    this.timer=window.setInterval(schedule,65)
    return true
  }

  async audition(midi:number){
    this.stop()
    const ticket=this.generation
    const audio=this.context()
    const note={at:0,off:.54,tail:.63,velocity:.75,midi}
    await audio.resume()
    await this.prepare([note],audio)
    if(ticket===this.generation) this.note(this.track!,note,audio.currentTime+.01,0,1)
  }

  // Render only a short slice at a time. Long exports do not require an entire
  // stereo PCM performance in memory. Pre-roll settles filter and compressor state.
  async offline(song:Song,from:number,rate:number,frames:number,sampleRate=48000){
    const margin=from>0?Math.min(Math.round(from/rate*sampleRate),Math.floor(.3*sampleRate)):0
    const context=new OfflineAudioContext(2,frames+margin,sampleRate)
    const track=mixBus(context)
    track.bus.gain.value=.84
    const start=from-margin*rate/sampleRate
    const end=from+frames*rate/sampleRate
    const notes=song.notes.filter(n=>n.at<end && n.tail+release*rate>start)
    await this.prepare(notes,context)
    for(const n of notes) this.note(track,n,0,start,rate)
    const buffer=await context.startRendering()
    if(!margin) return buffer
    const result=context.createBuffer(2,frames,sampleRate)
    for(let j=0;j<2;j++) result.copyToChannel(buffer.getChannelData(j).subarray(margin),j)
    return result
  }
}
