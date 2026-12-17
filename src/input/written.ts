import type { Note, Side } from '../music/score'

// Both staves may use the same clef. Keep the staff selected by the
// reader, except for short cross-staff fragments over a sustained voice.
// This runs at import only, before any hand edits or chord rolling.
export function writtenHands(notes:Note[],bpm:number){
  const beat=60/bpm
  const held:{L:Note[],R:Note[]}={L:[],R:[]}
  const flow:{note:Note,under:boolean,bass:boolean,treble:boolean}[]=[]
  const changes=new Map<Note,Side>()
  const finish=()=>{
    if(flow.length>=6){
      const right=flow.filter(({note})=>note.hint==='R').length
      const main:Side=right>flow.length/2?'R':'L'
      const count=Math.max(right,flow.length-right)
      if(count>=4&&count>=flow.length*.62){
        // An optical reader can miss a tied chord at a page edge. A
        // continuous run with sustained accompaniment further along it
        // can still identify a short pickup on the neighbouring staff.
        const supported=flow.length>=12&&count>=flow.length*.7&&
          flow.filter(v=>main==='R'?v.bass:v.treble).length>=6
        for(let i=0;i<flow.length;){
          if(flow[i].note.hint===main){i++;continue}
          const start=i
          while(i<flow.length&&flow[i].note.hint!==main)i++
          const part=flow.slice(start,i)
          const edge=start===0||i===flow.length
          const into=part.map(v=>v.note.midi)
          if(start===0)into.push(flow[i].note.midi)
          else into.unshift(flow[start-1].note.midi)
          const sign=(main==='R'?1:-1)*(start===0?1:-1)
          const pickup=supported&&edge&&part.length<=4&&
            into.every((m,j)=>!j||(m-into[j-1])*sign>0)&&
            Math.abs(into.at(-1)!-into[0])>=7
          if(pickup||part.length<=6&&part.every(n=>n.under))
            for(const n of part)changes.set(n.note,main)
        }
      }
    }
    flow.length=0
  }
  for(let i=0;i<notes.length;){
    const from=i,at=notes[i].at
    while(i<notes.length&&notes[i].at-at<.006)i++
    const group=notes.slice(from,i)
    const short=group.filter(n=>n.hint&&!n.preferred&&n.tail-at<=beat*.515&&n.tail-at>=beat*.09)
    for(const hand of ['L','R'] as const){
      held[hand]=held[hand].filter(n=>n.tail>at+.01)
      for(const n of group)if(n.hint===hand&&n.tail-at>beat*.58)held[hand].push(n)
    }
    if(short.length!==1){finish();continue}
    const note=short[0],prev=flow.at(-1)?.note
    const dt=note.tail-note.at
    // Re-articulation shortens a string's previous sustain when we
    // normalise the score. The first attack still belongs to its octave,
    // even if the next attack on the same key starts the other hand's run.
    if(group.some(n=>n.hint===note.hint&&Math.abs(n.midi-note.midi)===12&&n.tail-at>=dt*3)&&
        notes[i]?.midi===note.midi&&Math.abs(notes[i].at-note.tail)<.015){
      finish()
      continue
    }
    if(prev&&(Math.abs(at-prev.tail)>dt*.12||Math.abs(prev.tail-prev.at-dt)>dt*.15||
        Math.abs(prev.midi-note.midi)>12))finish()
    const supports=(side:Side)=>held[side].some(n=>n.midi!==note.midi&&
      n.tail-n.at>=dt*3&&n.tail>=note.tail-.01)
    const bass=supports('L'),treble=supports('R')
    flow.push({note,under:note.hint==='L'?bass:treble,bass,treble})
  }
  finish()
  return changes.size?notes.map(n=>changes.has(n)?{...n,hint:changes.get(n)}:n):notes
}

// A PDF may contain a single-track MIDI without staves. Match ordered
// occurrences of the same pitch, retaining MIDI timing, velocity and pedal.
// Decline the transfer if the attachment is a different arrangement.
export function embeddedHands(performance:Note[],printed:Note[]){
  if(!printed.length||!performance.length)return null
  const first=performance[0].at,last=performance.at(-1)!.at
  const start=printed[0].at,end=printed.at(-1)!.at
  const voices=new Map<number,{notes:Note[],index:number}>()
  for(const n of printed){
    if(!n.hint)continue
    const lane=voices.get(n.midi)??{notes:[],index:0}
    lane.notes.push(n)
    voices.set(n.midi,lane)
  }
  const changes=new Map<Note,Side>()
  let same=0
  for(const n of performance){
    const lane=voices.get(n.midi)
    if(!lane||lane.index>=lane.notes.length)continue
    const t=last===first?start:start+(end-start)*(n.at-first)/(last-first)
    const window=Math.min(2,Math.max(.18,(end-start)*.035))
    const times=lane.notes
    while(lane.index+1<times.length&&Math.abs(times[lane.index].at-t)>Math.abs(times[lane.index+1].at-t))lane.index++
    if(Math.abs(times[lane.index].at-t)>window)continue
    const ref=times[lane.index++]
    if(!n.preferred)changes.set(n,ref.hint!)
    same++
  }
  if(same<Math.max(printed.length,performance.length)*.78)return null
  return performance.map(n=>changes.has(n)?{...n,hint:changes.get(n)}:n)
}
