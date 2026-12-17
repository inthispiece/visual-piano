import { clamp, keyOf, type Note, type Side } from './score'
import type { Strike } from './fingering'

type Region={left:number,right:number,at:number,until:number}
type Step={start:number,split:number,prev?:Step}
type Route={cost:number,left?:Region,right?:Region,path?:Step}

type VoiceNote=Pick<Strike,'x'|'at'|'off'|'hint'|'melodicSide'|'preferred'>

function region(keys:VoiceNote[]):Region|undefined{
  if(!keys.length)return
  return {left:keys[0].x,right:keys.at(-1)!.x,at:keys[0].at,
    until:Math.min(...keys.map(k=>k.off))}
}
const middle=(r:Region)=>(r.left+r.right)*.5
const width=(r:Region)=>r.right-r.left
function transition(prev:Region|undefined,now:Region|undefined,sign:number){
  if(!now)return 0
  const center=middle(now),span=width(now)
  const home=Math.max(0,-sign*center-.03)*8
  const stretch=Math.max(0,span-.165)*42
  if(!prev)return home+stretch+Math.abs(center-sign*.13)*7
  const dt=Math.max(.01,now.at-prev.at)
  const change=Math.abs(center-middle(prev))
  const jump=Math.max(now.right-prev.left,prev.right-now.left)
  const excess=Math.max(0,jump-.151-dt*.63)
  const close=Math.max(0,change-.104)
  const gap=clamp(now.at-prev.until,0,dt)
  const hurry=1-clamp((dt-.08)/.48)
  // A hand can release early, yet the palm still needs time to move.
  // Penalise improbable leaps in both directions, including the return.
  return home+stretch+change*(26*hurry+5)+close*hurry*25+excess*(89+105*hurry)+
    Math.max(0,jump-.21-gap*1.2)*15
}

// The left hand cannot approach from the bass if the right one has
// just played far to its left. Budget time to clear both wrists, even
// when the two contacts do not overlap on paper.
function crossing(low:Region|undefined,high:Region|undefined){
  if(!low||!high)return 0
  const span=low.right-high.left
  if(span<.016)return 0
  const first=low.at<high.at?low:high
  const dt=Math.abs(low.at-high.at)
  const travel=Math.max(dt*.19,first.at+dt-first.until)
  return Math.max(0,span+.079-1.08*travel)*220
}

// Anticipate the next chord before splitting an unlabeled transcription.
// Keep several recent locations for the resting hand. A purely local split
// may lend a thumb to the melody just before that hand has to hit a bass
// octave. Explicit assignments and the physical chord fit remain decisive.
function routes<T extends VoiceNote>(line:T[],staff:boolean,aligned=false){
  let paths:Route[]=[{cost:0}]
  const groups:T[][]=[]
  for(let cursor=0;cursor<line.length;){
    const t=line[cursor].at,onset:T[]=[]
    while(cursor<line.length&&line[cursor].at-t<(staff?.016:.036))onset.push(line[cursor++])
    onset.sort((a,b)=>a.x-b.x)
    groups.push(onset)
    const choices:Route[]=[]
    for(let k=Math.max(0,onset.length-5);k<=Math.min(onset.length,5);k++){
      const low=region(onset.slice(0,k)),high=region(onset.slice(k))
      if(low&&width(low)>.214||high&&width(high)>.214)continue
      let base=0
      if(low&&high){
        const gap=high.left-low.right
        base+=.65+Math.max(0,.092-gap)*23
      }
      for(const [i,n] of onset.entries()){
        const side:Side=i<k?'L':'R'
        if(n.hint&&n.hint!==side)base+=aligned?17:staff&&!n.preferred?5.8:45
        else if(n.melodicSide&&n.melodicSide!==side)base+=.95
      }
      for(const prior of paths){
        const left=low??prior.left,right=high??prior.right
        let cost=prior.cost+base+transition(prior.left,low,-1)+transition(prior.right,high,1)
        if(staff)cost+=crossing(low,prior.right)+crossing(prior.left,high)
        if(left&&right){
          const idle=Math.max(t-left.at,t-right.at)
          cost+=Math.max(0,left.right-right.left+.018)*72*(1-clamp((idle-.03)/.29))
        }
        choices.push({cost,left,right,path:{prev:prior.path,start:groups.length-1,split:k}})
      }
    }
    if(!choices.length)continue
    paths=[]
    for(const p of choices.sort((a,b)=>a.cost-b.cost)){
      if(paths.some(q=>p.left===q.left&&p.right===q.right))continue
      paths.push(p)
      if(paths.length===10)break
    }
  }
  return {groups,path:paths[0].path}
}

// Visual matches have to form a playable whole. Resolve competing cues
// jointly instead of locking a lone harmonic to a hand that was several
// octaves away just one frame earlier. Leave unsynchronised events alone.
export function playableHints(notes:Note[],hints:Map<Note,Side>){
  const line=notes.map(note=>({note,at:note.at,off:note.off,x:keyOf(note.midi).x,hint:note.hint??hints.get(note)}))
  const {groups,path}=routes(line,false,true)
  for(let step=path;step;step=step.prev){
    const group=groups[step.start]
    for(const [i,{note}] of group.entries()){
      if(hints.has(note))hints.set(note,i<step.split?'L':'R')
    }
  }
}

export function traceVoices(line:Strike[],staff=false){
  if(line.length<3||!staff&&line.every(n=>n.hint))return
  const {groups,path}=routes(line,staff)
  const resolved=new Map<Strike,Side>()
  for(let step=path;step;step=step.prev){
    for(const [i,n] of groups[step.start].entries()){
      const side:Side=i<step.split?'L':'R'
      if(n.hint){
        const pair=groups[step.start]
        if(!staff||n.preferred)continue
        // Clefs in a grand staff follow the notation, and a fast
        // arpeggio can alternate staff without alternating wrists.
        // Follow the planned split through such a reversal.
        let reverse=false,leap=false
        for(let k=Math.max(0,step.start-8);k<Math.min(groups.length,step.start+9);k++){
          const dt=Math.abs(groups[k][0].at-n.at)
          if(k===step.start||dt>.405)continue
          for(const b of groups[k]){
            if(!b.hint)continue
            const span=(b.x-n.x)*(n.hint==='R'?1:-1)
            if(b.hint!==n.hint&&span>.049+dt*.38)reverse=true
            if(b.hint===n.hint&&Math.abs(span)>.203+dt*1.1)leap=true
          }
        }
        if(reverse||leap){
          resolved.set(n,side)
          if(n.hint!==side)n.handoff=true
          n.reserve=side==='L'?{L:0,R:91}:{L:91,R:0}
          continue
        }
        const octave=pair.length===2&&pair[1].midi-pair[0].midi===12&&pair[0].hint===pair[1].hint
        if(octave||n.hint===side&&pair.length===1)
          n.reserve=n.hint==='L'?{L:0,R:23}:{L:23,R:0}
        if(n.hint!==side&&pair.length===1){
          // Let the free hand catch the end of a run if the other must
          // return several octaves in less than one beat.
          let need=26
          for(let k=step.start+1;k<groups.length&&k<step.start+10;k++){
            const dt=groups[k][0].at-n.at
            if(dt>.21)break
            for(const b of groups[k]){
              if(b.hint===n.hint)need=Math.max(need,26+360*(Math.abs(b.x-n.x)-.18-1.04*dt))
            }
          }
          if(need>33)n.handoff=true
          n.reserve=side==='L'?{L:0,R:need}:{L:need,R:0}
        }
        continue
      }
      const confidence=n.melodicSide&&n.melodicSide!==side?8:22
      n.reserve=side==='L'?{L:0,R:confidence}:{L:confidence,R:0}
    }
  }
  // Keep repeated grips together through an immediate staff crossing.
  // Adjacent identical chords still belong to the same phrase.
  if(!resolved.size)return
  for(let i=1;i<groups.length;i++){
    const previous=groups[i-1],now=groups[i]
    if(now.length<2||previous.length!==now.length||now[0].at-previous[0].at>.44||
       !now.every((k,j)=>k.midi===previous[j].midi&&k.hint===previous[j].hint&&!k.preferred))continue
    for(let j=0;j<now.length;j++){
      const side=resolved.get(previous[j])
      if(!side)continue
      now[j].handoff=now[j].hint!==side
      now[j].reserve=side==='L'?{L:0,R:72}:{L:72,R:0}
      resolved.set(now[j],side)
    }
  }
}
