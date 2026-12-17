import { clamp, keyOf, mix, smooth, upper, timingOf, type Note, type Side, type Song } from './score'
import { bases, combinations, inner, outer, sign, span, chordSpan, spread } from './layout'
import { prepareMotion, type Track } from './trajectory'
import { traceVoices } from './voices'
import { followLine, longTravel, phrases, releasing } from './sequence'

export { anchor, wrists, type Palm } from './trajectory'
export { bases, insetFor, lengths, pads, sides, sign, spread } from './layout'

export interface Strike extends Note {
  side: Side
  finger: number // zero is thumb, -1 means this note exceeds human reach
  group:number
  lift: number
  x: number
  // Keys the same voice needs to reach before this note is released.
  extension?: [low:number,high:number]
  melodicSide?: Side
  // The written split would reverse the wrists or require a jump
  // the hand cannot make before its next attack.
  handoff?: boolean
  nextX?:number
  close?:number
  reserve?:Record<Side,number>
  attack:number
  release:number
  inset?:number
}
export function fingerConflict(n:Strike){
  return n.finger>=0 && n.preferred!==undefined && n.finger+1!==n.preferred
}
export type Anchor = {at:number,x:number,depth:number,last:number}
export type Limb = { side:Side, anchors:Anchor[], fingers:Strike[][], held:Strike[], track?:Track, lateral?:Float32Array[] }
export type Plan = {
  song:Song, strikes:Strike[], L:Limb, R:Limb, byKey: Strike[][],
  unassigned:number, shortened:number
}
type Fit = {cost:number, x:number, depth:number, fingers:number[], keep:Strike[], add:Strike[]}

function limb(side: Side):Limb {
  return {side, anchors:[], fingers:Array.from({length:5},()=>[]), held:[]}
}

// A live MIDI performance can put both hands on one track. A held upper
// note should leave the left hand free for a descending line, even if the
// very first chord costs less to split. Also budget for the next leap.
function reserveForPhrase(notes:Strike[],index:number){
  const n=notes[index]
  const until=Math.min(2.2,Math.max(n.off-n.at,.34))
  let left=0,right=0,lowerLine=0,upperLine=0
  for(let j=index+1;j<Math.min(notes.length,index+48);j++){
    const next=notes[j],dt=next.at-n.at
    if(dt>until)break
    if(dt<.036)continue
    const dx=next.x-n.x,distance=Math.abs(dx)
    const leap=132*Math.max(0,distance-.164-dt*1.27)
    const held=n.off-next.at>.025 && dt>.12 ? 13*smooth((distance-.10)/.09) : 0
    if(dx>0 && next.hint!=='L'){
      right=Math.max(right,leap,held)
      upperLine+=held
    }else if(dx<0 && next.hint!=='R'){
      left=Math.max(left,leap,held)
      lowerLine+=held
    }
  }
  if(left || right)return {L:left+Math.min(16,lowerLine*.22),R:right+Math.min(16,upperLine*.22)}
}

// Do not route a quick chord change through the opposite thumb while
// it is still returning from a nearby key in a single-track recording.
function crossingCost(hand:Limb,x:number,at:number) {
  let cost=0
  for(const line of hand.fingers){
    const last=line.at(-1)
    if(!last || last.lift<at-.135) continue
    const over=(x-last.x)*sign(hand.side)
    const room=Math.max(at-last.lift, .28*(at-last.at))
    cost=Math.max(cost,Math.min(15,(over+.032-.68*room)*135))
  }
  return cost
}

// Keep the same hand for a quick line. Parallel octaves have two
// independent voices even though each pair also fits one outstretched
// hand. These preferences may yield to a held note or an explicit hint.
function preferVoices(L:Limb,R:Limb,events:Strike[],line:Strike[],i:number){
  const [lo,hi]=events,prev=line[i-events.length-1],at=lo.group
  let parallel=false
  if(events.length===1 && prev && !lo.hint && !prev.hint && prev.finger>=0 &&
    lo.melodicSide && prev.melodicSide && at-prev.at<.14 && Math.abs(prev.x-lo.x)<.077){
    lo.melodicSide=prev.side
  }else if(events.length===2 && !lo.hint && !hi.hint && hi.x-lo.x>.121){
    const l=L.anchors.at(-1),r=R.anchors.at(-1)
    const established=l && r && l.at===r.at && at-l.at<.176 &&
      Math.abs(lo.x-l.x)<.14 && Math.abs(hi.x-r.x)<.14
    const a=line[i],b=line[i+1],c=line[i+2]
    const pair=b && a.at-at<.175 && b.at-a.at<.016 && (!c || c.at-a.at>=.016) &&
      Math.abs(a.midi-b.midi)===12 && Math.abs(lo.x-Math.min(a.x,b.x))<.095
    parallel=hi.midi-lo.midi===12 && !!(pair || established)
    if(established || parallel){
      lo.melodicSide='L'
      hi.melodicSide='R'
    }
  }
  for(const n of events){
    if(n.hint)continue
    const low=crossingCost(R,n.x,n.at)+(parallel && n===hi?5:0)
    const high=crossingCost(L,n.x,n.at)+(parallel && n===lo?5:0)
    if(low || high)n.reserve={L:low+(n.reserve?.L??0),R:high+(n.reserve?.R??0)}
  }
}

function futureCost(n:Strike,side:Side,digit:number){
  let cost=n.hint && n.hint!==side?22:n.melodicSide && n.melodicSide!==side?10:0
  cost+=n.reserve?.[side]??0
  // Give successive notes in the same line a natural direction of travel.
  if(n.nextX!==undefined){
    const distance=(n.nextX-n.x)*sign(side)
    const space=distance>0?4-digit:digit
    const wanted=clamp((Math.abs(distance)-.006)/.04,0,4)
    cost+=Math.max(0,wanted-space)*1.45
  }
  if(!n.extension || n.hint!==side) return cost
  const [inner,outer]=side==='R'?n.extension:[n.extension[1],n.extension[0]]
  const deficit=Math.max(0,Math.abs(inner-n.x)-span(0,digit))+
    Math.max(0,Math.abs(outer-n.x)-span(digit,4))
  if(deficit>.0001)cost+=Math.min(9,3+deficit*110)
  if(Math.abs(inner-n.x)>.147 && digit<4)cost+=1.6
  if(Math.abs(outer-n.x)>.147 && digit>0)cost+=1.6
  return cost
}

// Try every ordered fingering, keeping held fingers locked. When a leap demands
// it, prefer releasing a nearly-finished note over breaking a new chord.
function fit(h:Limb, incoming:Strike[], at:number):Fit[] {
  const previous=h.anchors.at(-1)
  const orient=sign(h.side)
  const fits:Fit[]=[]
  if(incoming.length>5) return fits
  if(incoming.length>1 && incoming[incoming.length-1].x-incoming[0].x>.214) return fits
  const idle=previous?at-previous.at:5
  const near=previous?.x??orient*.135
  const previousContacts=h.fingers.map(line=>line.at(-1))
    .filter((n):n is Strike=>!!n && n.lift<=at && n.lift>at-.093)
  const movementCost=(x:number)=>Math.abs(x-near)*mix(58,6,clamp(idle/.75))
  for(let mask=0;mask<(1<<h.held.length);++mask){
    const keep:Strike[]=[]
    let cost=0
    for(let j=0;j<h.held.length;++j){
      const n=h.held[j]
      if(mask&(1<<j)) keep.push(n)
      else cost+=(n.hint?13:4)+Math.min(n.hint?16:6,(n.lift-at)*21)+Math.max(0,.08-(at-n.at))*240
    }
    if(keep.length+incoming.length>5) continue
    if(!incoming.length && !keep.length){
      fits.push({x:near,cost,depth:0,fingers:[],keep,add:incoming})
      continue
    }
    const all=[...keep,...incoming].sort((a,b)=>(a.midi-b.midi)*orient)
    const range=Math.abs(all[all.length-1].x-all[0].x)
    if(range>.214) continue
    let best: Fit|undefined
    for (const digits of combinations[all.length]){
      let x=0,depth=0,penalty=cost, ok=true
      for(let i=0;i<all.length;i++){
        const n=all[i],d=digits[i]
        if(n.finger!==-1 && d!==n.finger){ ok=false;break }
        if(i){
          const distance=Math.abs(n.x-all[i-1].x)
          if(distance>chordSpan(digits[i-1],d,all[i-1].midi,n.midi,incoming.length)){ok=false;break}
          const neutral=spread[d]-spread[digits[i-1]]
          penalty+=Math.abs(distance-neutral)*30
        }
        // The thumb and little finger can open further in octaves.
        const target = spread[d]+(d===0?-.48:d===4?.37:0)*Math.max(0,range-.113)
        x+=n.x-orient*target
        if(keyOf(n.midi).black){
          depth=Math.max(depth,d===0?.049:.038)
          penalty+=d===0?1.6:d===4?.49:0
        }
      }
      if(!ok) continue
      x/=all.length
      x=clamp(x,-.585,.585)
      penalty+=movementCost(x)+Math.max(0,Math.abs(x-near)-.118-idle*.92)*125+Math.max(0,-orient*x-.025)*25
      for(let i=0;i<all.length;i++){
        const n=all[i],d=digits[i]
        const gap=Math.abs(n.x-(x+orient*bases[d]))
        penalty+=gap*gap*370
        if(n.finger<0){
          const prev=h.fingers[d].at(-1)
          penalty+=Math.abs(d-2)*.18+futureCost(n,h.side,d)
          // Minimise how far the palm has to travel while the previous
          // notes are still under the fingers (e.g. a chain of octaves).
          for(const contact of previousContacts){
            const dx=(n.x-contact.x)*orient
            const allowed=dx>0?span(contact.finger,d):span(d,contact.finger)
            const strain=Math.max(0,Math.abs(dx)-Math.max(.028,allowed)-.7*(at-contact.lift))
            penalty+=strain*63
          }
          if(prev && at-prev.at<.22){
            penalty+=Math.min(3.8,Math.abs(n.x-prev.x)*55)
            if(prev.midi===n.midi) penalty-=.84
          }
        }
      }
      if(!best || penalty<best.cost) {
        const fingers=incoming.map(n=>digits[all.indexOf(n)])
        best={x,depth,cost:penalty,fingers,keep,add:incoming}
      }
    }
    if(best) fits.push(best)
  }
  // Return the best alternative for each distinct set of sustained contacts.
  return fits.sort((a,b)=>a.cost-b.cost)
}

function assign(left:Limb,right:Limb,events:Strike[],at:number,respectHands:boolean) {
  let best=Infinity,changes=Infinity
  let solution:[Fit,Fit]|undefined
  for(let split=Math.max(0,events.length-5);split<=Math.min(5,events.length);split++){
    // Prefer a feasible written split *before* comparing movement costs.
    // With pedal, the previous five notes may all still be ringing. Their
    // combined release cost must never send the next run to the idle hand.
    const changed=respectHands?events.reduce((count,n,i)=>
      count+Number(!!n.hint&&!n.handoff&&n.hint!==(i<split?'L':'R')),0):0
    if(changed>changes)continue
    const lo=fit(left,events.slice(0,split),at)
    const hi=fit(right,events.slice(split),at)
    for(const l of lo) {
      if(changed===changes&&l.cost>=best+2) break
      for(const r of hi){
        let cost=l.cost+r.cost
        if(changed===changes&&cost>=best) break
        if(l.add.length+l.keep.length && r.add.length+r.keep.length){
          const end=Math.max(...l.keep.map(n=>n.x),l.add.at(-1)?.x??-1)
          const start=Math.min(...r.keep.map(n=>n.x),r.add[0]?.x??1)
          if(end>=start) continue
          cost+=Math.max(0,.10-(r.x-l.x))*100
        }
        if(changed<changes||cost<best){ changes=changed;best=cost;solution=[l,r] }
      }
    }
  }
  return solution
}

function commit(h:Limb,fit:Fit,at:number){
  for(const n of h.held){
    if(!fit.keep.includes(n)) n.lift=Math.max(n.at+.002,at-Math.min(.045,(at-n.at)*.35))
  }
  h.held=fit.keep
  if(!fit.add.length) return
  fit.add.forEach((n,i)=>{
    n.side=h.side
    n.finger=fit.fingers[i]
    h.fingers[n.finger].push(n)
    h.held.push(n)
  })
  h.anchors.push({at,x:fit.x,depth:fit.depth,last:Math.max(...h.held.map(n=>n.lift))})
}

// A pedal can leave every step of a scale sounding until the next chord.
// Reserve contact time before the finger search, not after it has been
// forced into an awkward grip. Do not shorten the recording or MIDI.
function releaseRuns(strikes:Strike[],side:Side){
  const line=strikes.filter(n=>n.hint===side)
  for(let i=0;i<line.length;){
    const start=i++
    while(i<line.length){
      const a=line[i-1],b=line[i],dt=b.at-a.at
      if(dt<.036||dt>.18||a.midi===b.midi||Math.abs(a.x-b.x)>.17)break
      i++
    }
    if(i-start<5)continue
    for(let j=start;j<i-1;j++){
      const n=line[j],next=line[j+1]
      if(n.at-line[j-1]?.at<.036||n.preferred)continue
      const step=next.at-n.at
      if(n.off-next.at>step*.6)n.lift=Math.min(n.lift,next.at+step*.13)
    }
  }
}

export function arrange(song:Song):Plan {
  const L=limb('L'),R=limb('R')
  const timing=timingOf(song)
  const recorded=timing==='transcribed',played=timing==='played'
  const strikes:Strike[]=song.notes.map(n=>({...n, x:keyOf(n.midi).x,
    group:n.at,side:n.hint??(n.midi<60?'L':'R'), finger:-1,lift:n.off,attack:.017,release:.016}))
  const byKey:Strike[][]=Array.from({length:88},()=>[])
  if(recorded){
    releaseRuns(strikes,'L')
    releaseRuns(strikes,'R')
  }
  followLine(strikes)
  const staff=song.source==='PDF'||timing==='notated'&&song.source!=='示范曲'
  if(recorded||staff)traceVoices(strikes,staff)
  // Reserve open fingers before a sustained bass or melody note, so the
  // subsequent octave can be played without moving a finger already held.
  for(const [i,n] of strikes.entries()){
    for(let j=i+1;j<Math.min(strikes.length,i+15);++j){
      const other=strikes[j]
      if(other.at-n.at>.44)break
      if(other.at-n.at<.016 || other.hint!==n.hint) continue
      if(Math.abs(other.x-n.x)<.184)n.nextX=other.x
      break
    }
    if(!n.hint){
      if(played)n.reserve=reserveForPhrase(strikes,i)
      continue
    }
    // A two-colour transcription identifies the performing hand even
    // during a leap. Pay for moving that hand before giving the note to
    // the other one. A physically impossible grip can still yield.
    if(recorded)n.reserve={L:n.hint==='R'?85:0,R:n.hint==='L'?85:0}
    let low=n.x,high=n.x
    for(let j=i+1;j<Math.min(strikes.length,i+48);++j){
      const other=strikes[j]
      if(other.at>n.off-.018) break
      if(other.hint!==n.hint)continue
      if(Math.max(high,other.x)-Math.min(low,other.x)>.214)continue
      low=Math.min(low,other.x)
      high=Math.max(high,other.x)
    }
    if(low!==high)n.extension=[low,high]
  }
  for(let i=0;i<strikes.length;){
    const at=strikes[i].at, prev=strikes[i-1], events:Strike[]=[]
    // A pedal-heavy recording can leave a single onset just before a
    // wide two-hand chord. If only one hand could keep that note within
    // reach of the new shape, consider it when splitting the chord. Do
    // not quantise its actual strike, or group a run of separated notes.
    let rolledUntil=at
    if(recorded && strikes[i+1] && strikes[i+1].at-at<.09 && strikes[i+1].at-at>=.036){
      const landing=strikes[i+1].at
      const cluster=strikes.slice(i+1,i+11).filter(n=>n.at-landing<.024)
      const low=Math.min(...cluster.map(n=>n.x)),high=Math.max(...cluster.map(n=>n.x))
      if(cluster.length>=3 && high-low>.24 && strikes[i].x>low && strikes[i].x<high &&
         Math.max(strikes[i].x-low,high-strikes[i].x)>.215 &&
         new Set([strikes[i].midi,...cluster.map(n=>n.midi)]).size===cluster.length+1)
        rolledUntil=cluster.at(-1)!.at
    }
    while(i<strikes.length && !events.some(n=>n.midi===strikes[i].midi)){
      const dt=strikes[i].at-at
      // Audio onsets are quantised in analysis hops. Two far-apart keys
      // within a few hops are a rolled chord, not a one-hand leap.
      // The hands may land several milliseconds apart. Include a whole
      // second cluster in the split, even if its last note crosses 36 ms.
      if(played && dt>=.016 && dt<.036 && events.some(n=>Math.abs(n.x-strikes[i].x)>.215)){
        rolledUntil=strikes[i].at+.016-1e-6
      }
      if(strikes[i].at>rolledUntil && dt>=(recorded?.036:.016) && !(recorded && dt<.067 &&
        events.some(n=>Math.abs(n.x-strikes[i].x)>.222)))break
      const n=strikes[i++]
      n.group=at
      events.push(n)
      byKey[n.midi-21].push(n)
    }
    L.held=L.held.filter(n=>!releasing(n,at))
    R.held=R.held.filter(n=>!releasing(n,at))
    events.sort((a,b)=>a.midi-b.midi)
    if(events.length===1 && !events[0].hint && !events[0].melodicSide){
      const n=events[0]
      if(prev && prev.finger>=0 && at-prev.off<.17 && at>=prev.off-.028 &&
        Math.abs(n.x-prev.x)<.108 && (prev.side==='R'?n.midi>=52:n.midi<=67)){
        n.melodicSide=prev.side
      }else if(!L.held.length && !R.held.length){
        // A single unlabelled melody around middle C can start on either
        // side. Use the direction of the phrase to avoid a later crossover.
        let total=n.midi,count=1
        for(let j=i;j<Math.min(i+5,strikes.length);j++){
          if(strikes[j].at-at>1.8 || strikes[j+1]?.at-strikes[j].at<.016)break
          total+=strikes[j].midi
          ++count
        }
        n.melodicSide=total/count>=60?'R':'L'
      }
    }
    if(played)preferVoices(L,R,events,strikes,i)
    if(staff)for(const n of events){
      if(n.preferred)continue
      const l=crossingCost(R,n.x,n.at),r=crossingCost(L,n.x,n.at)
      if(l||r)n.reserve={L:(n.reserve?.L??0)+l*2.2,R:(n.reserve?.R??0)+r*2.2}
    }
    const resolve=(group:Strike[])=>assign(L,R,group,at,staff||recorded)
    let answer=resolve(events)
    while(!answer && events.length){
      // An impossible cluster keeps all pitches audible. Never fabricate an extra finger.
      if(events.length<=11){
        let best=Infinity
        for(let j=0;j<events.length;++j){
          const candidate=resolve(events.filter((_,k)=>j!==k))
          if(!candidate)continue
          const cost=candidate[0].cost+candidate[1].cost+events[j].velocity*12+
            (j===0 || j===events.length-1?6:0)
          if(cost<best){answer=candidate;best=cost}
        }
        if(answer)break
      }
      let weakest=Infinity,ix=0
      for(const [j,n] of events.entries()){
        const importance=n.velocity+(j===0 || j===events.length-1?.3:0)
        if(importance<weakest){weakest=importance;ix=j}
      }
      events.splice(ix,1)
      answer=resolve(events)
    }
    if(answer){commit(L,answer[0],at); commit(R,answer[1],at)}
  }
  for(const [i,n] of strikes.entries()){
    if(n.finger<0)continue
    for(let j=Math.max(0,i-12);j<Math.min(strikes.length,i+13);j++){
      const k=strikes[j]
      if(k.side===n.side || k.finger<0 || Math.abs(k.at-n.at)>.48)continue
      const away=Math.max(0,n.at-k.lift,k.at-n.lift)
      const distance=Math.abs(k.x-n.x)+.48*away
      if(distance<.127)n.close=Math.min(distance,n.close??1)
    }
  }
  for(const h of [L,R]){
    phrases(h,!played)
    // Reserve the travel of the entire wrist as well as each individual
    // digit, particularly on sustained bass octaves inferred from audio.
    const line=h.fingers.flat().sort((a,b)=>a.at-b.at)
    const dir=sign(h.side)
    for(let i=0;i<line.length;i++){
      const n=line[i],d=n.finger
      for(let j=i+1;j<line.length && j<i+32;j++){
        const next=line[j],f=next.finger,dt=next.at-n.at
        if(next.at-n.lift>.32)break
        if(n.group===next.group || d===f)continue
        const dx=(next.x-n.x)*dir
        const travel=Math.max(dx+inner[d]-outer[f],-dx+inner[f]-outer[d])
        // Audio transcriptions often sustain a whole arpeggio up to the
        // pedal change. Free a resonating outside note in time for the
        // return, instead of stretching all five digits across both chords.
        if(recorded && dt>.23 && n.off-n.at>.30 && travel>.016){
          const through=smooth((Math.abs(dx)-.112)/.087)
          const flight=Math.min(.246,.041+travel*.83+.057*through)
          n.lift=Math.min(n.lift,next.at-Math.min(flight,dt*.65))
        }
        // A raised black-key thumb cannot pass beneath a long finger
        // resting on a white key in front of it. Clear that key first.
        if((staff||recorded)&&dx*(f-d)<0&&d*f===0&&dt>.065&&next.at-n.lift<.064&&
          keyOf(d?next.midi:n.midi).black&&!keyOf(d?n.midi:next.midi).black){
          n.lift=Math.min(n.lift,next.at-Math.min(.086,dt*.54))
        }
        if(dx*(f-d)<0 && d*f>0 && dt>.052 && next.at-n.lift<.055){
          // A lower long finger cannot pass through a higher one in a
          // chord change. Raise it before the other finger comes through.
          const give=Math.min(.145,.078+.46*Math.abs(dx),dt*.65)
          n.lift=Math.min(n.lift,next.at-give)
        }
        if(d>0 && f>0 && dt>.05){
          // An outer finger cannot stay glued to a key while the next
          // one reaches a whole octave farther. Reserve motion for the
          // pair, even when the wrist alone could seem to reach both.
          const gap=next.at-n.lift
          const travel=longTravel(d,f,dx)
          const need=.017+travel*.63
          if(travel>.035 && gap<need-.003)n.lift=Math.min(n.lift,next.at-Math.min(need,dt*.65))
        }
        if(travel<.026 || dt<.057)continue
        const duration=Math.min(.306,.013+.76*travel)
        n.lift=Math.min(n.lift,Math.max(next.at-duration,n.at+Math.min(.042,dt*.35)))
      }
    }
    for(const finger of h.fingers) for(let i=1;i<finger.length;++i){
      const n=finger[i-1],next=finger[i]
      // A pair of legato chords may need six or more fingers in one
      // hand. Leave a real flight for the returning digits and report any
      // early release. off/tail and the original audio never move.
      const travel=Math.hypot(n.x-next.x,keyOf(n.midi).front-keyOf(next.midi).front)
      const window=travel<.0001?.001:Math.min(.195,.046+.68*travel,(next.at-n.at)*.62)
      n.lift=Math.max(n.at+.001,Math.min(n.lift,next.at-window))
    }
  }
  // When a transcription asks the other hand to arrive inside the
  // previous chord, allow the old inner finger to withdraw first.
  for(let i=0;i<strikes.length;i++){
    const a=strikes[i]
    if(a.finger<0)continue
    for(let j=i+1;j<strikes.length && j<=i+48;j++){
      const b=strikes[j]
      if(b.at-a.lift>.12)break
      if(a.side===b.side || b.finger<0 || a.group===b.group)continue
      const crossed=sign(a.side)*(b.x-a.x)
      if(crossed<.018)continue
      const gap=Math.min(.124,.059+crossed*.71,(b.at-a.at)*.58)
      a.lift=Math.min(a.lift,b.at-gap)
    }
  }
  for(const line of byKey)substitutions(line)
  // Keep a pad on the key until its spring has returned, and land it
  // before the next key starts moving. Reserve a flight between the two
  // contacts even when different keys alternate on the same finger.
  for(const hand of [L,R])for(const line of hand.fingers){
    for(let i=1;i<line.length;i++){
      const a=line[i-1],b=line[i]
      if(a.midi===b.midi)continue
      const available=b.at-a.lift
      a.release=Math.min(a.release,available*.13)
      b.attack=Math.min(b.attack,available*.21)
    }
  }
  prepareMotion(L,R,song.length)
  return {song,strikes,L,R,byKey,unassigned:strikes.filter(n=>n.finger<0).length,
    shortened:strikes.filter(n=>n.lift<n.off-.001).length}
}

export function keyMotion(n:Strike,t:number) {
  // Sounding without a playable contact must never move a physical key.
  if(n.finger<0)return 0
  return smooth((t-n.at+n.attack)/(n.attack*1.26))*(1-smooth((t-n.lift)/n.release))
}
export function keyAt(list:Strike[],t:number){
  const i=upper(list,t,n=>n.at-n.attack)-1
  const n=list[i]
  if(!n || t>n.lift+n.release)return
  // The lower keyboard also reports uncovered notes. The 3D key and the
  // finger label can only respond to a real contact, independent of CC64.
  const active=t>=n.at && t<n.lift
  return {n,press:keyMotion(n,t),active,down:active && n.finger>=0}
}

// On an unbroken repetition, one finger always returns to the same spot.
// A substitution needs room along the key for both pads. Alternating two
// depths blindly would put the thumb behind the index on every other
// 3–2–1 group. Plan three lanes together, preferring the longest fingers
// in the back. Same-finger hammer resets are a single state.
function substitutions(line:Strike[]){
  const rank=[0,2,3,2,1]
  const linked=(i:number)=>i>0 && line[i].at-line[i-1].lift<.092 &&
    line[i-1].finger>=0 && line[i].finger>=0
  for(let i=1;i<line.length;i++){
    const a=line[i-1],b=line[i],gap=Math.max(.0001,b.at-a.lift)
    if(gap<.070){
      a.release=Math.min(a.release,gap*.61)
      b.attack=Math.min(b.attack,gap*.39)
    }
  }
  for(let start=0;start<line.length;){
    let end=start+1
    const groups=[start]
    while(end<line.length && linked(end)){
      const a=line[end-1],b=line[end]
      if(a.finger!==b.finger || a.side!==b.side)groups.push(end)
      end++
    }
    if(groups.length>1){
      const reach=groups.map(i=>rank[line[i].finger])
      const two=new Set(reach).size<=2
      const lanes=two?[.0115,.0355]:[.009,.02675,.039]
      const cost=(k:number,l:number)=>(reach[k]-l*(two?3:1.5))**2*(reach[k]===0?5:1)
      let costs=lanes.map((_,l)=>cost(0,l))
      const via:number[][]=[]
      for(let k=1;k<groups.length;k++){
        const prev:number[]=[]
        costs=lanes.map((_,l)=>{
          let best=Infinity
          for(let p=0;p<lanes.length;p++){
            if(l===p)continue
            const order=(reach[k]-reach[k-1])*(l-p)
            const v=costs[p]+(order<0?8:0)+(Math.abs(l-p)===1?.76:0)
            if(v<best){best=v;prev[l]=p}
          }
          return cost(k,l)+best
        })
        via[k]=prev
      }
      let lane=costs.indexOf(Math.min(...costs))
      for(let k=groups.length-1;k>=0;k--){
        for(let i=groups[k];i<(groups[k+1]??end);i++){
          // Leave room for the overhang of the broad pad just in front
          // of the black keys when two thumbs swap the same white note.
          line[i].inset=line[i].finger===0?Math.min(lanes[lane],.031):lanes[lane]
        }
        if(k)lane=via[k][lane]
      }
    }
    start=end
  }
}
