import hand from './hand.json' with {type:'json'}
import { clamp, keyOf, mix, smooth, upper, type Note, type Side, type Song } from './score'

export const sides: Side[] = ['L','R']
export const sign = (s: Side) => s==='L'?-1:1
export const spread = [-.061,-.025,0,.025,.052] // rest offsets from palm centre
export const pads = hand.radius
export const bases = hand.knuckle
export const lengths = hand.length

export interface Strike extends Note {
  side: Side
  finger: number // zero is thumb, -1 means this note exceeds human reach
  lift: number
  x: number
  // Keys the same voice needs to reach before this note is released.
  extension?: [low:number,high:number]
  melodicSide?: Side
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
  if(!n.extension || n.hint!==side) return cost
  const [inner,outer]=side==='R'?n.extension:[n.extension[1],n.extension[0]]
  const deficit=Math.max(0,Math.abs(inner-n.x)-span(0,digit))+
    Math.max(0,Math.abs(outer-n.x)-span(digit,4))
  if(deficit>.0001)cost+=Math.min(9,3+deficit*110)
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

export function arrange(song:Song):Plan {
  const L=limb('L'),R=limb('R')
  const strikes:Strike[]=song.notes.map(n=>({...n, x:keyOf(n.midi).x,
    side:n.hint??(n.midi<60?'L':'R'), finger:-1,lift:n.off}))
  const byKey:Strike[][]=Array.from({length:88},()=>[])
  // Reserve open fingers before a sustained bass or melody note, so the
  // subsequent octave can be played without moving a finger already held.
  for(const [i,n] of strikes.entries()){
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
    if(events.length===1 && !events[0].hint && prev && prev.finger>=0 &&
      at-prev.off<.17 && at>=prev.off-.028 && Math.abs(events[0].x-prev.x)<.108)
      events[0].melodicSide=prev.side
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
    for(const finger of h.fingers) for(let i=1;i<finger.length;++i){
      const n=finger[i-1]
      n.lift=Math.max(n.at+.001,Math.min(n.lift,finger[i].at-.001))
    }
  }
  return {song,strikes,L,R,byKey,unassigned:strikes.filter(n=>n.finger<0).length,
    shortened:strikes.filter(n=>n.lift<n.off-.001).length}
}

export function keyMotion(n:Strike,t:number) {
  return smooth((t-n.at+.023)/.029)*(1-smooth((t-n.lift)/.047))
}
export function keyAt(list:Strike[],t:number){
  let i=upper(list,t+.023,n=>n.at)-1
  if(i>0 && list[i].at>t && list[i-1].lift>=t) --i
  const n=list[i]
  // A physical key can still be returning after the end of the note.
  return n && t<=n.lift+.047 ? {n,press:keyMotion(n,t),down:t>=n.at && t<n.lift}:undefined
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
  const distance=Math.min(Math.max(0,t-prev.last),i<a.length?Math.max(0,next.at-t):2)
  const idle=smooth(distance/.62)
  const x=mix(prev.x,next.x,morph)
  return {
    x:mix(x,dir*.17,idle*.38),depth:mix(prev.depth,next.depth,morph),
    rise:Math.sin(morph*Math.PI)*Math.min(.035,.003+Math.abs(prev.x-next.x)*.11)+idle*.018,
    weight:1-idle
  }
}
export type Palm = ReturnType<typeof anchor>
export function wrists(plan:Plan,t:number){
  const L=anchor(plan.L,t), R=anchor(plan.R,t)
  const overlap=Math.max(0,.118-(R.x-L.x))
  const f=(R.weight+.025)/(R.weight+L.weight+.05)
  L.x-=overlap*f
  R.x+=overlap*(1-f)
  return {L,R}
}
