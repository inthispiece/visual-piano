import { t, UserError } from '../i18n'
import { clamp, type Song } from './score'
import { Bank, type Samples } from './bank'
import { lightName, mixBus, performanceOf, rateOf, root, sampleName, stroke, type Stroke, type Track, type Voice } from './instrument'
import { recordedBlock } from './recording'

const performances=new WeakMap<Song,Stroke[]>()
function performanceFor(song:Song){
  const prior=performances.get(song)
  if(prior)return prior
  const next=performanceOf(song)
  performances.set(song,next)
  return next
}

export class Piano {
  voice:Voice='grand'
  private bank:Bank
  private media?:HTMLAudioElement
  private audio?:AudioContext
  private track?:Track
  private voices=new Set<AudioBufferSourceNode>()
  private volume=.78
  private refTime=0
  private refSong=0
  private position=0
  private rate=1
  private live?:Song
  private timer?:number
  private generation=0

  constructor(private notify:(message:string)=>void=()=>{},private interrupted?:(at:number)=>void){
    this.bank=new Bank(notify)
  }

  private interrupt(reason:string){
    this.stop()
    this.interrupted?.(this.refSong)
    this.notify(reason)
  }

  private remember(head:AudioBufferSourceNode){
    if(head.context!==this.audio)return
    this.voices.add(head)
    head.addEventListener('ended',()=>this.voices.delete(head),{once:true})
  }

  private release(track:Track,buffer:AudioBuffer,when:number,begin:number,slot:number,
      duration:number,volume:number,rate=1){
    const elapsed=Math.max(0,begin-when)
    if(elapsed*rate>=duration||volume<.00015)return
    const node=track.context.createBufferSource(),gain=track.context.createGain()
    node.buffer=buffer
    node.playbackRate.value=rate
    const at=Math.max(begin,when)
    gain.gain.setValueAtTime(0,at)
    gain.gain.linearRampToValueAtTime(volume,at+.004)
    node.connect(gain).connect(track.bus)
    this.remember(node)
    node.start(at,slot+elapsed*rate,duration-elapsed*rate)
  }

  private note(track:Track,row:Stroke,samples:Samples,start:number,seek:number,speed:number){
    const {context,bus}=track,{note:n,v}=row
    const take=samples.attacks.get(sampleName(n.midi,v)),grand=!!take
    const buffer=take??samples.attacks.get(lightName(n.midi))
    if(!buffer)return
    const factor=rateOf(n.midi,grand)
    const attack=start+(n.at-seek)/speed
    const offset=Math.max(0,start-attack),when=Math.max(start,attack)
    const duration=(n.tail-n.at)/speed
    if(grand&&samples.release){
      const held=(n.off-n.at)/speed
      this.release(track,samples.release,attack+held,start,(n.midi-21)*.5,.482,
        .008*(.32+.68*v)*Math.exp(-held*.35))
      if(n.midi<89)this.release(track,samples.release,attack+duration,start,44+2*((root(n.midi)-21)/3),
        1.966,.021*v**1.2*Math.exp(-duration*.93),factor)
    }
    const tail=grand?row.release:.46
    if(offset*factor>=buffer.duration-.005||offset>=duration+tail)return
    const head=context.createBufferSource()
    head.buffer=buffer
    head.playbackRate.value=factor
    const gain=context.createGain()
    const peak=grand?.84*(.08+.92*v**1.38)*clamp(1+(n.midi-60)*.004,.88,1.15)
      :.72*v**1.04*clamp(1+(n.midi-56)*.008,.76,1.28)
    const off=attack+duration
    const tau=grand?row.decay:.046
    const level=(at:number)=>Math.max(.000001,peak*Math.exp(-Math.max(0,at-off)/tau))
    const initial=offset>.001?.000001:level(when)
    const end=off+tail
    const rise=Math.min(end,when+.005)
    gain.gain.setValueAtTime(initial,when)
    gain.gain.linearRampToValueAtTime(level(rise),rise)
    if(off>rise)gain.gain.setValueAtTime(peak,off)
    gain.gain.exponentialRampToValueAtTime(level(end),end)
    gain.gain.linearRampToValueAtTime(0,end+.009)
    if(grand){
      // Stereo microphones already preserve the natural width of the piano.
      head.connect(gain).connect(bus)
    }else{
      const filter=context.createBiquadFilter()
      filter.type='lowpass'
      filter.frequency.value=clamp(1600+v*v*11200+Math.max(0,n.midi-59)*90,1400,19000)
      filter.Q.value=-2
      const pan=context.createStereoPanner()
      pan.pan.value=clamp((n.midi-63)/126,-.35,.35)
      head.connect(filter).connect(gain).connect(pan).connect(bus)
    }
    this.remember(head)
    head.start(when,offset*factor+(grand?0:.004))
    head.stop(end+.01)
  }

  private context() {
    this.audio??=new AudioContext({latencyHint:'interactive'})
    return this.audio
  }

  setVolume(value:number) {
    this.volume=clamp(value,0,1)
    if(this.track)this.track.out.gain.setTargetAtTime(this.volume,this.track.context.currentTime,.016)
    if(this.media)this.media.volume=this.volume
  }

  get playing(){return !!this.live}
  get time(){
    if(!this.live)return this.refSong
    if(this.media){
      const clip=this.live.recording!
      const time=this.media.currentTime-(clip.offset??0)
      return this.media.ended||time>=clip.duration?this.live.length:clamp(time,0,this.live.length)
    }
    if(!this.audio)return this.refSong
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
    if(this.media){
      const node=this.media
      this.media=undefined
      node.pause()
      URL.revokeObjectURL(node.src)
      node.removeAttribute('src')
      node.load()
    }
    const old=this.track
    this.track=undefined
    if(old){
      const at=old.context.currentTime
      old.out.gain.cancelScheduledValues(at)
      old.out.gain.setTargetAtTime(0,at,.005)
      for(const head of this.voices)head.stop(at+.034)
      this.voices.clear()
      window.setTimeout(()=>{old.bus.disconnect();old.out.disconnect();old.limit.disconnect()},120)
    }
  }

  async start(song:Song,from:number,rate:number) {
    this.stop()
    const ticket=this.generation
    if(this.voice==='original'&&song.recording){
      const node=new Audio(URL.createObjectURL(song.recording.file))
      this.media=node
      node.volume=this.volume
      node.playbackRate=rate
      node.preservesPitch=true
      const clip=song.recording
      node.currentTime=(clip.offset??0)+from
      try{
        await node.play()
      }catch{
        if(ticket!==this.generation)return false
        this.stop()
        throw new UserError(t('originalFailed'))
      }
      if(ticket!==this.generation)return false
      this.live=song
      if(clip.offset!==undefined){
        // The render loop can be suspended in a background tab.
        this.timer=window.setInterval(()=>{
          if(node.currentTime>=clip.offset!+clip.duration)node.pause()
        },32)
      }
      node.addEventListener('error',()=>{
        if(ticket===this.generation)this.interrupt(t('originalStopped'))
      },{once:true})
      return true
    }
    const audio=this.context()
    const cancelled=()=>this.generation!==ticket
    const grand=this.voice!=='light'
    await audio.resume()
    if(cancelled())return false
    const rows=performanceFor(song)
    let next=0,through=from
    // Keep the current and upcoming bars decoded. The clock never depends
    // on the number of notes or on the speed of a network request.
    const block=async (seconds:number)=>{
      const until=through+seconds*rate,part:Stroke[]=[]
      while(next<rows.length&&rows[next].note.at<until){
        const row=rows[next++]
        if(row.note.tail+row.release*rate>from)part.push(row)
      }
      const samples=await this.bank.prepare(part,grand,audio,cancelled)
      if(cancelled())return
      if(!this.track){
        this.track=mixBus(audio,grand)
        this.track.out.gain.value=this.volume
        this.refTime=audio.currentTime+.048
      }
      for(const row of part)this.note(this.track,row,samples,this.refTime,from,rate)
      through=until
    }
    await block(3.5)
    if(cancelled())return false
    this.rate=rate
    this.live=song
    this.position=this.refSong=from
    let busy=false,held=false
    const schedule=()=>{
      if(cancelled()||!this.live)return
      const remaining=(through-from)/rate-(audio.currentTime-this.refTime)
      if(busy){
        if(!held&&remaining<.16){
          held=true
          void audio.suspend().catch(()=>{})
        }
        return
      }
      if(next>=rows.length||remaining>5.8)return
      busy=true
      void block(4).then(async()=>{
        if(!cancelled()&&held){held=false;await audio.resume()}
      }).catch(()=>{
        if(cancelled())return
        this.interrupt(t('samplesStopped'))
      }).finally(()=>{busy=false})
    }
    schedule()
    this.timer=window.setInterval(schedule,70)
    return true
  }

  async audition(midi:number){
    this.stop()
    const ticket=this.generation
    const audio=this.context(),grand=this.voice!=='light'
    const row=stroke({at:0,off:.54,tail:.63,velocity:.68,midi})
    await audio.resume()
    const samples=await this.bank.prepare([row],grand,audio,()=>ticket!==this.generation)
    if(ticket!==this.generation)return
    this.track=mixBus(audio,grand)
    this.track.out.gain.value=this.volume
    this.note(this.track,row,samples,audio.currentTime+.012,0,1)
  }

  async offline(song:Song,from:number,rate:number,frames:number,sampleRate=48000){
    if(this.voice==='original'&&song.recording)return recordedBlock(song.recording,from,rate,frames,sampleRate)
    const grand=this.voice!=='light'
    const margin=Math.min(Math.round(from/rate*sampleRate),Math.ceil((grand?1.72:.35)*sampleRate))
    const context=new OfflineAudioContext(2,frames+margin,sampleRate)
    const track=mixBus(context,grand)
    track.out.gain.value=.84
    const start=from-margin*rate/sampleRate
    const end=from+frames*rate/sampleRate
    const rows=performanceFor(song).filter(({note:n,release})=>n.at<end&&n.tail+Math.max(release,2.2)*rate>start)
    const samples=await this.bank.prepare(rows,grand,context)
    for(const row of rows)this.note(track,row,samples,0,start,rate)
    const buffer=await context.startRendering()
    if(!margin)return buffer
    const result=context.createBuffer(2,frames,sampleRate)
    for(let j=0;j<2;j++)result.copyToChannel(buffer.getChannelData(j).subarray(margin),j)
    return result
  }
}
