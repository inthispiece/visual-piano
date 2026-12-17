import { clamp, keyOf, smooth, type Side } from './score'
import { combinations, sign, span, chordSpan, spread } from './layout'
import type { Limb, Strike } from './fingering'

// A legato performance may leave one key down for a few milliseconds after
// the next onset. It must still reserve that finger, but the other fingers
// can pass over it. Long holds remain part of every candidate chord.
export function releasing(n:Strike,t:number){
  return n.lift<=t+Math.min(.043,.37*(t-n.at))+.000001
}

// A short unlabelled line should not be handed to the other wrist and back
// at every thumb turn. Score the centre of each continuous monophonic run.
export function followLine(notes:Strike[]){
  const solo=(i:number)=>!notes[i].hint && !(notes[i+1]?.at-notes[i].at<.02 || notes[i].at-notes[i-1]?.at<.02)
  for(let i=0;i<notes.length;){
    if(!solo(i)){++i; continue}
    const first=i
    let lo=notes[i].midi,hi=lo,total=lo
    for(++i;i<notes.length && solo(i);i++){
      const a=notes[i-1],b=notes[i]
      const min=Math.min(lo,b.midi),max=Math.max(hi,b.midi)
      if(b.at-a.at>.342 || b.at-a.off>.22 || !releasing(a,b.at) ||
        Math.abs(b.x-a.x)>.093 || max-min>40)break
      lo=min;hi=max
      total+=b.midi
    }
    if(i-first>=3){
      const side=total/(i-first)>=59.5?'R':'L'
      for(let k=first;k<i;k++)notes[k].melodicSide=side
    }
  }
}

type Frame = {
  time:number
  held:Strike[]
  onset:Strike[]
  ordered:Strike[]
  choices:Shape[]
}

type Shape = {
  digits:number[]
  attack:number[]
  cost:number
  centre:number
  id:number
}

type Path = {
  price:number
  last:(Strike|undefined)[]
  shape:Shape
  link:Link
}
type Link = {digits:number[], parent:Link|null}

// Construct a lattice of playable shapes. A sustained voice is shared by
// all successive frames. An edge can only join shapes agreeing on its finger.
function frames(line:Strike[],side:Side) {
  const dir=sign(side)
  let previous:Strike[]=[]
  const groups:Frame[]=[]
  for(let i=0;i<line.length;){
    const time=line[i].group
    const onset:Strike[]=[]
    while(i<line.length && line[i].group===time)onset.push(line[i++])
    const held=previous.filter(n=>!releasing(n,time))
    const ordered=[...held,...onset].sort((a,b)=>dir*(a.x-b.x))
    previous=ordered
    groups.push({time,held,onset,ordered,choices:[]})
  }
  return groups
}

// Relative scale degrees, so the same advice applies to either direction
// and any octave. These are costs, not hard assignments. A chord or an
// occupied finger always takes priority over a textbook pattern.
function scaleForm(root:number,minor:boolean,side:Side) {
  if(side==='R'){
    if(root===5)return '1234123'
    if(root===1)return minor?'3412312':'2312341'
    if(root===3)return '3123412'
    if(root===6)return minor?'3412312':'2341231'
    if(root===8)return '3412312'
    if(root===10)return '4123123'
    return '1231234'
  }
  if(root===6)return '4321321'
  if(root===11)return '1321432'
  if(root===3 && minor)return '2143213'
  if(root===10 && minor)return '2132143'
  return keyOf(root+60).black?'3214321':'1432132'
}

function regularRun(notes:Strike[],side:Side,advice:Map<Strike,number>){
  const up=notes[1].midi>notes[0].midi
  const line=up?notes:notes.slice().reverse()
  const root=line[0].midi%12
  const matches=(intervals:number[])=>line.every((n,j)=>
    n.midi-line[0].midi===12*Math.floor(j/intervals.length)+intervals[j%intervals.length])
  const suggest=(i:number,d:number)=>advice.set(line[i],d-1)
  // Chromatic: use a longer finger on black keys. Split the consecutive
  // white pairs E-F and B-C instead of dragging the thumb along the row.
  if(line.every((n,j)=>n.midi===line[0].midi+j)){
    for(const [i,n] of line.entries()){
      const index=i-sign(side)
      const pair=line[index] && !keyOf(line[index].midi).black
      suggest(i,keyOf(n.midi).black?3:pair?2:1)
    }
    return true
  }
  if(line.length>=7 && (matches([0,4,7])||matches([0,3,7]))){
    // A repeated broken triad turns on a white key when available.
    const black=line.slice(0,3).map(n=>keyOf(n.midi).black)
    const standard=!black[0] || (black[1] && black[2])
    const series=standard ? (side==='R'?'123':black[1]?'132':'142')
      :black[1] ? (side==='R'?'231':'321')
      :black[2] ? (side==='R'?'412':'214') : (side==='R'?'212':'421')
    for(let i=0;i<line.length;i++){
      const outer=side==='L'?i===0:i===line.length-1
      const end=outer && i%3===0
      let finger=+series[i%3]
      if(end && standard)finger=5
      if(!standard && !black[1] && !black[2] && side==='R' && i>0 && i%3===0)finger=4
      suggest(i,finger)
    }
    return true
  }
  const major=matches([0,2,4,5,7,9,11])
  if(!major && !matches([0,2,3,5,7,8,11]) && !matches([0,2,3,5,7,8,10]))return false
  const pattern=scaleForm(root,!major,side)
  for(let i=0;i<line.length;i++){
    const outer=side==='L'?i===0:i===line.length-1
    const end=outer && i%7===0 && !keyOf(line[i].midi).black
    const endFinger=side==='L' && root===11 || side==='R' && root===5 ? 4 : 5
    suggest(i,end?endFinger:+pattern[i%7])
  }
  return true
}

// Broken chords can repeat an octave away while turning back a few
// steps at each thumb change. A monotone scale detector misses these.
// Learn the direction and grip from two neighbouring figures.
function octaveFigures(groups:Frame[],side:Side,advice:Map<Strike,number>){
  for(let i=0;i+7<groups.length;i++){
    const part=groups.slice(i,i+8)
    if(part.some((g,k)=>g.onset.length!==1||g.held.length||k&&g.time-part[k-1].time>.26))continue
    const notes=part.map(g=>g.onset[0])
    const delta=notes[4].midi-notes[0].midi,dir=Math.sign(delta)
    if(Math.abs(delta)!==12)continue
    const pitches=notes.map(n=>n.midi*dir)
    if(pitches[3]-pitches[0]<13||pitches[3]-pitches[0]>19)continue
    if(pitches.some((m,k)=>(k%4!==0&&m<=pitches[k-1])||
       k>=4&&Math.abs(m-pitches[k-4]-12)>1))continue
    for(let j=0;j<8;j++){
      const k=dir===sign(side)?j%4:3-j%4
      const d=k===0?0:k===1?1:k===2?3:4
      advice.set(notes[j],d)
    }
  }
}

function patterns(groups:Frame[],side:Side){
  const advice=new Map<Strike,number>()
  const single=(i:number)=>groups[i].onset.length===1 && !groups[i].held.length
  const note=(i:number)=>groups[i].onset[0]
  for(let i=0;i<groups.length-1;){
    if(!single(i)){i++;continue}
    const dir=Math.sign(note(i+1).x-note(i).x)
    let j=i
    while(j+1<groups.length && single(j+1) && note(j+1).at-note(j).at<(dir?.43:.15)
      && Math.sign(note(j+1).x-note(j).x)===dir){
      const spacing=note(j+1).at-note(j).at
      if(j>i && spacing>.18 && spacing>1.94*(note(j).at-note(j-1).at) && note(j+1).at-note(j).lift>.065)break
      j++
    }
    if(dir && j-i>=5){
      // A pickup or a resolution outside the pattern shouldn't invalidate
      // the whole run. Try the longest unbroken interior first.
      const line=groups.slice(i,j+1).map(g=>g.onset[0])
      let matched=false
      for(let trim=0;!matched && trim<=3 && line.length-trim>=6;trim++){
        for(let k=0;k<=trim && !matched;k++){
          matched=regularRun(line.slice(k,line.length-trim+k),side,advice)
        }
      }
    }
    if(!dir && j-i>=2){
      const pair=keyOf(note(i).midi).black?'32':'321'
      for(let k=i;k<=j;++k)advice.set(note(k),+pair[(k-i)%pair.length]-1)
    }
    i=Math.max(i+1,j)
  }
  octaveFigures(groups,side,advice)
  return advice
}

function shapes(group:Frame,side:Side,advice:Map<Strike,number>){
  const {ordered,choices,onset}=group
  const orient=sign(side)
  const width=Math.abs(ordered.at(-1)!.x-ordered[0].x)
  const fresh=onset.map(n=>ordered.indexOf(n))
  for(const [id,digits] of combinations[ordered.length].entries()){
    let cost=0,centre=0
    for(const [i,n] of ordered.entries()){
      const d=digits[i]
      if(i){
        const dist=Math.abs(n.x-ordered[i-1].x)
        const a=digits[i-1]
        if(dist>chordSpan(a,d,ordered[i-1].midi,n.midi,onset.length)+1e-6){cost=Infinity;break}
        const expected=spread[d]-spread[a]
        cost+=Math.abs(dist-expected)*(dist<expected?13:22)
        if(a===3 && dist>.035)cost+=1.5
        if(a===2 && d===3 && dist>.029)cost+=1.7
      }
      const reach=spread[d]+(d===0?-.56:d===4?.44:0)*Math.max(0,width-.113)
      centre+=n.x-orient*reach
      if(!fresh.includes(i))continue
      if(n.close!==undefined)cost+=smooth((.128-n.close)/.096)*[0,1.6,4.6,7,9][d]
      // An explicit edition takes priority over a common scale form, but
      // a locked voice or an impossible reach still rules out the shape.
      if(n.preferred!==undefined){
        if(n.preferred!==d+1)cost+=72
      }else{
        const preferred=advice.get(n)
        if(preferred!==undefined && preferred!==d)cost+=4.25
      }
      if(keyOf(n.midi).black)cost+=[1.5,.06,0,.11,.72][d]
      cost+=[.15,.02,0,.08,.21][d]
    }
    if(!Number.isFinite(cost))continue
    centre/=ordered.length
    cost+=Math.max(0,Math.abs(centre)-.567)*56+Math.max(0,-orient*centre-.033)*6
    // A sixth between index and little finger can look inexpensive if a
    // middle voice splits it into two smaller intervals. Price the whole
    // span too. Let a free thumb take the lower note, even on a black key.
    if(digits[0]>0)cost+=9*smooth((width-.095)/.034)
    if(width>.141){
      if(digits.at(-1)!==4)cost+=width>.161?6:1.15
    }
    choices.push({digits,attack:fresh.map(k=>digits[k]),centre,cost,id})
  }
}

// Physical free time is measured from the last release by this particular
// digit, even when other voices or rests intervene. A 2 ms gap on a legato
// line is not a 200 ms window for moving a finger.
function reuse(prev:Strike|undefined,n:Strike){
  if(!prev || prev.midi===n.midi)return 0
  const gap=n.at-prev.lift
  if(gap>.31)return 0
  const dist=Math.hypot(n.x-prev.x,keyOf(n.midi).front-keyOf(prev.midi).front)
  const needed=Math.min(.235,.033+dist*.62)
  const shortage=Math.max(0,1-gap/needed)
  const recovery=Math.max(0,needed+.035-(n.at-prev.at))
  return 33*(1-smooth((gap-.03)/.054))+Math.min(250,shortage*shortage*27)
    +Math.min(240,recovery*1150)
}

function melody(prev:Strike,a:number,n:Strike,b:number,dir:number) {
  const dx=(n.x-prev.x)*dir
  const dist=Math.abs(dx),d=Math.abs(b-a)
  const step=Math.sign(dx)*(b-a)
  const interval=n.at-prev.at
  const quick=1-smooth((interval-.135)/.24)
  const connected=1-smooth((n.at-prev.lift-.018)/.18)
  if(!dx){
    const repeat=1-smooth((interval-.112)/.066)
    return a===b?repeat*5.6:Math.abs(d-1)*.92+.83*(1-repeat)
  }
  // Interval preference depends on the geometry, not just MIDI numbers.
  if(!step)return 1.8+62*quick+connected*5
  if(step>0){
    const reach=span(Math.min(a,b),Math.max(a,b))
    const ideal=spread[Math.max(a,b)]-spread[Math.min(a,b)]
    const strain=Math.max(0,dist-reach)
    const octave=smooth((dist-.126)/.033)
    const turn=(a===0 || b===0) && Math.max(a,b)===4
    return (turn?0:octave*(a*b===0?2.87:8))+(.35+.65*connected)*(Math.abs(dist-ideal)*20+
      Math.max(0,d-1-(dist-.021)/.026)*1.1+strain*152+
      ((a===3 && b===4 || a===4 && b===3) && dist>.036?2:0))
  }
  if(a===0||b===0){
    const thumb=a===0?prev:n
    const black=keyOf(thumb.midi).black
    const pass=[0,1.8,.72,.98,4.5][d]
    if(d===4)return (39+dist*148)*Math.max(quick,connected)
    return (.13+.87*connected)*(pass+(black?2.1:0)+Math.max(0,dist-.028)*188)
  }
  return (44+dist*104)*Math.max(quick,.05+.95*connected)
}

export function longTravel(d:number,f:number,dx:number){
  const distance=Math.abs(dx)
  const space=Math.abs(f-d)
  if(distance<1e-5)return 0
  const allowance=dx*(f-d)>0?span(Math.min(d,f),Math.max(d,f)):-.016*space
  return Math.max(0,distance-allowance)
}

function advance(path:Path,shape:Shape,group:Frame,prev:Frame,dir:number){
  const prior=path.shape
  const dt=group.time-prev.time
  const distance=Math.abs(shape.centre-prior.centre)
  const travel=1-smooth((dt-.096)/.36)
  let cost=shape.cost+distance*(5+travel*9)
  for(const [i,n] of group.onset.entries()){
    const d=shape.attack[i]
    const chord=group.onset.length>1 || prev.onset.length>1
    cost+=reuse(path.last[d],n)*(chord && dt>.165?.29:1)
    if(d>0)for(let f=1;f<5;f++){
      const other=path.last[f]
      if(!other || f===d || other.midi===n.midi || n.at-other.lift>.16)continue
      const travel=longTravel(f,d,(n.x-other.x)*dir)
      if(travel>.008){
        const remaining=.017+travel*.63-(n.at-other.lift)
        cost+=Math.min(35,Math.max(0,remaining)*148)
      }
    }
    // Keep a common tone on the same finger across adjacent chords when
    // possible. Widely separated long fingers cannot exchange one key
    // without trapping the fingers in between.
    if(d>0)for(let f=1;f<5;f++){
      const other=path.last[f]
      if(!other || other.midi!==n.midi || n.at-other.lift>.12 || f===d)continue
      const separation=Math.abs(f-d)
      const tight=1-smooth((n.at-other.lift-.042)/.078)
      cost+=((separation-1)**2*8+smooth((n.at-other.at-.135)/.085)*2.6)*tight
    }
    // Keep hands on stationary harmonies. When the line returns to the
    // same pitch after an ornament, favour the same pair of fingers.
    if(path.last[d]?.midi===n.midi && dt<.43)cost-=.34
    for(const [j,a] of prev.onset.entries()){
      const f=prior.attack[j]
      if((d===0)!==(f===0)&&dir*(n.x-a.x)*(d-f)<0){
        // A thumb turns under the middle row, never past the little
        // finger. A black key needs extra clearance under a white-key
        // neighbour. Apply this to chord changes as well as single notes.
        const outer=Math.max(d,f),thumb=d?a:n
        const free=n.at-a.lift
        const tight=1-smooth((free-.037)/.097)
        const black=keyOf(thumb.midi).black
        if(outer===4)cost+=tight*34
        else if(black)cost+=tight*(outer===1?10:4.1)
      }
      if(group.onset.length===1 && prev.onset.length===1){
        cost+=melody(a,f,n,d,dir)
      }else if(a.midi===n.midi){
        if(f!==d)cost+=1.2
      }else if(f!==d){
        const separation=(n.x-a.x)*dir
        const legal=(d-f)*separation>0
        const reachable=legal?span(Math.min(d,f),Math.max(d,f)):0
        const jump=Math.max(0,Math.abs(separation)-reachable)
        cost+=(legal?0:f*d===0?1:19)*(1-smooth((n.at-a.lift)/.13))
          +Math.max(0,jump-.017-Math.max(0,n.at-a.lift)*.85)*62
      }
    }
  }
  return path.price+cost
}

// Viterbi search with two adjacent chord shapes as the state and the five
// latest releases as history. Collapse equivalent paths before proceeding.
// At most 10 ordered choices per chord, including polyphonic passages.
export function phrases(hand:Limb,allowRelease=false){
  const line=hand.fingers.flat().sort((a,b)=>a.at-b.at || a.x-b.x)
  if(!line.length)return
  const dir=sign(hand.side)
  // A long chord may still be ringing as the next phrase opens an
  // octave away. Plan the release before comparing new shapes so the
  // outer finger can lead that leap instead of forcing a thumb crossover.
  if(allowRelease)for(const [i,a] of line.entries()){
    if(!a.hint||a.preferred)continue
    for(let j=i+1;j<line.length&&line[j].at-a.at<.4;j++){
      const b=line[j],dt=b.at-a.at,distance=Math.abs(b.x-a.x)
      if(a.group===b.group||dt<.04||distance<.213)continue
      const flight=Math.min(dt*.66,.05+(distance-.14)*.86)
      a.lift=Math.min(a.lift,b.at-flight)
      break
    }
  }
  const groups=frames(line,hand.side)
  if(allowRelease)for(let i=1;i<groups.length;i++){
    const prev=groups[i-1],next=groups[i],dt=next.time-prev.time
    if(prev.onset.length<2||next.held.length||dt<.29||next.onset.some(n=>n.preferred))continue
    const distances=prev.onset.map(a=>Math.min(...next.onset.map(b=>Math.abs(b.x-a.x))))
    if(Math.min(...distances)<.145)continue
    for(const [j,a] of prev.onset.entries()){
      if(a.preferred||a.lift-a.at<.25)continue
      const flight=Math.min(dt*.58,.24,.055+.67*(distances[j]-.1))
      a.lift=Math.min(a.lift,next.time-flight)
    }
  }
  const advice=patterns(groups,hand.side)
  let paths:Path[]=[]
  for(const [j,g] of groups.entries()){
    const prev=groups[j-1]
    const retained=g.held.map(n=>[prev.ordered.indexOf(n),g.ordered.indexOf(n)])
    shapes(g,hand.side,advice)
    const next:Path[]=[]
    const push=(shape:Shape,price:number,parent?:Path)=>{
      const last=parent?parent.last.slice():Array<Strike|undefined>(5)
      g.onset.forEach((n,i)=>last[shape.attack[i]]=n)
      next.push({price,shape,last,link:{digits:shape.attack,parent:parent?.link??null}})
    }
    for(const shape of g.choices){
      if(!j){push(shape,shape.cost);continue}
      const best:Path[]=[]
      const prices:number[]=[]
      for(const p of paths){
        if(retained.some(([a,b])=>p.shape.digits[a]!==shape.digits[b]))continue
        const cost=advance(p,shape,g,prev,dir)
        const k=p.shape.id
        if(!best[k] || prices[k]>cost){best[k]=p;prices[k]=cost}
      }
      best.forEach((p,k)=>push(shape,prices[k],p))
    }
    // The preceding hand split itself is a valid path. Keep its assignment
    // if an imported cluster fell outside the representable lattice.
    if(!next.length)return
    paths=next
  }
  const best=paths.reduce((a,b)=>a.price<b.price?a:b)
  let link:Link|null=best.link
  hand.fingers=Array.from({length:5},()=>[])
  for(let i=groups.length-1;i>=0 && link;i--,link=link.parent){
    const digits=link.digits
    for(const [j,n] of groups[i].onset.entries())n.finger=digits[j]
  }
  for(const n of line)hand.fingers[n.finger].push(n)
  // A sustained bass can leave only the thumb available for an entire
  // moving line. Let the sound ring, freeing the hand before the first
  // forced repeated digit. Recompute the whole run once, including turns.
  if(allowRelease){
    let changed=false
    for(let j=1;j<groups.length;j++){
      const g=groups[j],prev=groups[j-1]
      if(g.onset.length!==1||g.time-prev.time>.232)continue
      const b=g.onset[0],a=prev.onset.find(n=>n.finger===b.finger||prev.onset.length===1&&n.finger*b.finger&&
        (b.x-n.x)*(b.finger-n.finger)*dir<0)
      if(!a||a.midi===b.midi||a.preferred||b.preferred||Math.abs(a.x-b.x)>.146)continue
      const support=new Set([...g.held,...prev.held])
      for(const held of support){
        if(held.preferred||g.time-held.at<.092||held.lift<prev.time)continue
        held.lift=Math.max(held.at+.039,a.at-.055)
        changed=true
      }
    }
    if(changed){phrases(hand);return}
  }
  hand.anchors=groups.map(g=>{
    const x=g.ordered.reduce((a,n)=>a+n.x-dir*spread[n.finger],0)/g.ordered.length
    const depth=Math.max(...g.ordered.map(n=>keyOf(n.midi).black?(n.finger===0?.049:.038):0))
    return {x:clamp(x,-.585,.585),depth,at:g.time,last:Math.max(...g.ordered.map(n=>n.lift))}
  })
}
