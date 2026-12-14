import hand from './hand.json' with {type:'json'}
import { clamp, keyOf, mix, smooth, upper, type Note, type Side, type Song } from './score'

export const sides: Side[] = ['L','R']
export const sign = (s: Side) => s==='L'?-1:1
export const spread = [-.061,-.025,0,.025,.052] // rest offsets from palm centre
export const pads = hand.radius
export const bases = hand.knuckle
export const lengths = hand.length
const whiteInset=[.016,.029,.034,.029,.021]
const blackInset=[.015,.024,.029,.022,.015]
export function insetFor(midi:number,finger:number) {
  return (keyOf(midi).black?blackInset:whiteInset)[finger]
}

export interface Strike extends Note {
  side: Side
  finger: number // zero is thumb, -1 means this note exceeds human reach
  lift: number
  x: number
  // Keys the same voice needs to reach before this note is released.
  extension?: [low:number,high:number]
  melodicSide?: Side
  nextX?:number
  attack:number
  release:number
  inset?:number
}
export type Anchor = {at:number,x:number,depth:number,last:number}
type Limb = { side:Side, anchors:Anchor[], fingers:Strike[][], held:Strike[] }
export type Plan = {
  song:Song, strikes:Strike[], L:Limb, R:Limb, byKey: Strike[][],
  unassigned:number, shortened:number
}
type Fit = {cost:number, x:number, depth:number, fingers:number[], keep:Strike[], add:Strike[]}

function limb(side: Side):Limb {
  return {side, anchors:[], fingers:Array.from({length:5},()=>[]), held:[]}
}

const combinations = Array.from({length:6},(_,count)=>{
  const out:number[][]=[]
  for(let m=0;m<32;m++){
    const digits=[0,1,2,3,4].filter(i=>m&(1<<i))
    if(digits.length===count) out.push(digits)
  }
  return out
})

// The large thumb-index gap in particular is useful for broken octaves.
function span(first:number,last:number){
  const delta=last-first
  if(!delta)return 0
  if(first===0)return Math.min(.214,.071+.036*delta)
  if(delta===1)return first===2?.062:.073
  return .035*delta+.027
}

function futureCost(n:Strike,side:Side,digit:number){
  let cost=n.hint && n.hint!==side?6.5:n.melodicSide && n.melodicSide!==side?2.2:0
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
      else cost+=3+Math.min(12,(n.lift-at)*18)+Math.max(0,.08-(at-n.at))*240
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
          if(distance>span(digits[i-1],d)){ok=false;break}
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
      penalty+=movementCost(x)+Math.max(0,-orient*x-.025)*25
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

function assign(left:Limb,right:Limb,events:Strike[],at:number) {
  let best=Infinity
  let solution:[Fit,Fit]|undefined
  for(let split=Math.max(0,events.length-5);split<=Math.min(5,events.length);split++){
    const lo=fit(left,events.slice(0,split),at)
    const hi=fit(right,events.slice(split),at)
    for(const l of lo) {
      if(l.cost>=best+2) break
      for(const r of hi){
        let cost=l.cost+r.cost
        if(cost>=best) break
        if(l.add.length+l.keep.length && r.add.length+r.keep.length){
          const end=Math.max(...l.keep.map(n=>n.x),l.add.at(-1)?.x??-1)
          const start=Math.min(...r.keep.map(n=>n.x),r.add[0]?.x??1)
          if(end>=start) continue
          cost+=Math.max(0,.10-(r.x-l.x))*100
        }
        if(cost<best){ best=cost; solution=[l,r] }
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

// The chord solver reserves every held finger. Revisit the stretches in
// between with a five-state shortest path so that a local choice (e.g. a
// little finger before an upward run) does not force an avoidable crossover.
function phrases(hand:Limb){
  const line=hand.fingers.flat().sort((a,b)=>a.at-b.at)
  const orient=sign(hand.side)
  const active:number[]=[]
  let end=-1
  for(const [i,n] of line.entries()){
    if(n.at>=end-.000001 && (!line[i+1]||n.lift<=line[i+1].at+.000001) &&
      n.at-(line[i-1]?.at??-1)>.016 && (line[i+1]?.at??Infinity)-n.at>.016)active.push(i)
    end=Math.max(end,n.lift)
  }
  function transition(p:Strike,a:number,n:Strike,b:number){
    const dx=(n.x-p.x)*orient, dist=Math.abs(dx)
    const open=Math.max(0,n.at-p.lift)
    const shift=1-smooth((open-.031)/.187)
    if(dist<.0001)return a===b?0:.85*shift
    const step=Math.sign(dx)*(b-a)
    const travel=Math.abs(dx-(spread[b]-spread[a]))
    let price=travel*(8+25*shift)
    if(step>0){
      const reach=span(Math.min(a,b),Math.max(a,b))
      price+=shift*(Math.max(0,dist-reach)*81+Math.max(0,step-1-dist/.017)*.6)
    }else if(step===0){
      price+=shift*(4.9+dist*28)
    }else{
      const thumbPass=(a===0||b===0)&&dist<.07
      price+=shift*(thumbPass?1.97+Math.max(0,Math.abs(a-b)-2)*1.8:5.25+dist*36)
    }
    return price
  }
  for(let start=0;start<active.length;){
    let last=start
    while(active[last+1]===active[last]+1 && line[active[last+1]].at-line[active[last]].at<.51) last++
    const run=line.slice(active[start],active[last]+1)
    start=last+1
    if(run.length<4) continue
    const path:number[][]=[]
    let prevCosts:number[]=[]
    for(const [k,n] of run.entries()){
      const row:number[]=[]
      const costs:number[]=[]
      for(let d=0;d<5;d++){
        // Keep the two points adjoining chords fixed.
        if((k===0||k===run.length-1) && d!==n.finger){
          row.push(-1);costs.push(Infinity);continue
        }
        const black=keyOf(n.midi).black
        const local=(n.finger===d?0:.235)+.11*Math.abs(d-2)+
          (black?(d===0?1.27:d===4?.48:0):0)
        let best=k===0?0:Infinity,source=-1
        if(k>0)for(let j=0;j<5;j++){
          const cost=prevCosts[j]+transition(run[k-1],j,n,d)
          if(cost<best){source=j;best=cost}
        }
        row.push(source)
        costs.push(best+local)
      }
      path.push(row)
      prevCosts=costs
    }
    let next=run.at(-1)!.finger
    for(let k=run.length-1;k>=0;k--){
      const n=run[k]
      if(n.finger!==next){
        n.finger=next
        const ix=upper(hand.anchors,n.at+.000001,a=>a.at)-1
        if(ix>=0){
          const a=hand.anchors[ix]
          a.x=clamp(n.x-orient*spread[next],-.585,.585)
          a.depth=keyOf(n.midi).black?(next===0?.049:.038):0
        }
      }
      next=path[k][next]
    }
  }
  hand.fingers=Array.from({length:5},()=>[])
  for(const n of line)hand.fingers[n.finger].push(n)
}

export function arrange(song:Song):Plan {
  const L=limb('L'),R=limb('R')
  const strikes:Strike[]=song.notes.map(n=>({...n, x:keyOf(n.midi).x,
    side:n.hint??(n.midi<60?'L':'R'), finger:-1,lift:n.off,attack:.023,release:.047}))
  const byKey:Strike[][]=Array.from({length:88},()=>[])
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
    if(!n.hint) continue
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
    while(i<strikes.length && strikes[i].at-at<.016 && !events.some(n=>n.midi===strikes[i].midi)){
      const n=strikes[i++]
      events.push(n)
      byKey[n.midi-21].push(n)
    }
    L.held=L.held.filter(n=>n.lift>at)
    R.held=R.held.filter(n=>n.lift>at)
    events.sort((a,b)=>a.midi-b.midi)
    if(events.length===1 && !events[0].hint){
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
    let answer=assign(L,R,events,at)
    while(!answer && events.length){
      // An impossible cluster keeps all pitches audible. Never fabricate an extra finger.
      if(events.length<=11){
        let best=Infinity
        for(let j=0;j<events.length;++j){
          const candidate=assign(L,R,events.filter((_,k)=>j!==k),at)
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
      answer=assign(L,R,events,at)
    }
    if(answer){commit(L,answer[0],at); commit(R,answer[1],at)}
  }
  for(const h of [L,R]){
    phrases(h)
    for(const finger of h.fingers) for(let i=1;i<finger.length;++i){
      const n=finger[i-1]
      n.lift=Math.max(n.at+.001,Math.min(n.lift,finger[i].at-.001))
    }
  }
  for(const line of byKey)for(let i=1;i<line.length;i++){
    const prev=line[i-1],next=line[i]
    const gap=Math.max(.0001,next.at-prev.lift)
    if(gap<.092 && (prev.side!==next.side || prev.finger!==next.finger)){
      // A second finger can approach on a different part of the same key.
      const old=prev.inset??insetFor(prev.midi,prev.finger)
      next.inset=old<.026?.037:.013
    }
    if(gap<.070){
      prev.release=gap*.61
      next.attack=gap*.39
    }
  }
  return {song,strikes,L,R,byKey,unassigned:strikes.filter(n=>n.finger<0).length,
    shortened:strikes.filter(n=>n.lift<n.off-.001).length}
}

export function keyMotion(n:Strike,t:number) {
  return smooth((t-n.at+n.attack)/(n.attack*1.26))*(1-smooth((t-n.lift)/n.release))
}
export function keyAt(list:Strike[],t:number){
  const i=upper(list,t,n=>n.at-n.attack)-1
  const n=list[i]
  // A physical key can still be returning after the end of the note.
  return n && t<=n.lift+n.release ? {n,press:keyMotion(n,t),down:t>=n.at && t<n.lift}:undefined
}
export function anchor(h:Limb,t:number){
  const a=h.anchors
  const dir=sign(h.side)
  if(!a.length) return {x:dir*.214,depth:0,rise:.019,weight:0}
  const i=upper(a,t,n=>n.at)
  const prev=a[Math.max(0,i-1)]
  const next=a[Math.min(i,a.length-1)]
  const gap=next.at-prev.at
  const move=Math.min(.34,.126+Math.abs(next.x-prev.x)*.6)
  const morph=gap>0?smooth((t-Math.max(prev.at,next.at-move))/Math.min(gap,move)):1
  const distance=Math.min(i?Math.max(0,t-prev.last):2,i<a.length?Math.max(0,next.at-t):2)
  const idle=smooth(distance/.44)
  const x=mix(prev.x,next.x,morph)
  return {
    x:mix(x,dir*.174,idle*.78),depth:mix(prev.depth,next.depth,morph)*(1-idle),
    rise:Math.sin(morph*Math.PI)*Math.min(.035,.003+Math.abs(prev.x-next.x)*.11)+idle*.018,
    weight:1-smooth(distance/.165)
  }
}
export type Palm = ReturnType<typeof anchor>
const inner=[-.086,-.061,-.037,-.012,.001]
const outer=[.003,.012,.029,.055,.079]

// Limit the palm trajectory throughout a note, including when the next
// anchor is already pulling it toward a different octave.
function constrain(h:Limb,t:number,palm:Palm) {
  const s=sign(h.side)
  let lo=-.69,hi=.69,contact=0
  for(const [d,line] of h.fingers.entries()){
    const next=upper(line,t,n=>n.at)
    for(let j=Math.max(0,next-1);j<Math.min(next+1,line.length);++j){
      const n=line[j]
      const distance=Math.max(n.at-t-.012,t-n.lift-.008,0)
      if(distance>=.105) continue
      const relax=smooth(distance/.105)
      const radius=relax*.24
      lo=Math.max(lo,s*n.x-outer[d]-radius)
      hi=Math.min(hi,s*n.x-inner[d]+radius)
      // A held black key still needs the palm forward, even if the next
      // strike is near the front edge. Allow lift during the travel phase.
      const depth=keyOf(n.midi).front+(n.inset??insetFor(n.midi,d))
      palm.depth=Math.max(palm.depth,(1-relax)*Math.min(.065,depth-[.009,.024,.030,.024,.009][d]))
      contact=Math.max(contact,1-relax)
    }
  }
  palm.x=s*(lo>hi?(lo+hi)*.5:clamp(palm.x*s,lo,hi))
  palm.rise*=1-.86*contact
}
export function wrists(plan:Plan,t:number){
  const L=anchor(plan.L,t), R=anchor(plan.R,t)
  const overlap=Math.max(0,.118-(R.x-L.x))
  const f=(R.weight+.025)/(R.weight+L.weight+.05)
  L.x-=overlap*f
  R.x+=overlap*(1-f)
  constrain(plan.L,t,L)
  constrain(plan.R,t,R)
  return {L,R}
}
