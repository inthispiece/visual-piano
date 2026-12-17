import type { Note, Side } from '../music/score'

// Both staves may use the same clef. Keep the staff selected by the
// reader, except for short cross-staff fragments over a sustained voice.
// This runs at import only, before any hand edits or chord rolling.
export function writtenHands(notes:Note[],bpm:number){
  const beat=60/bpm
  const held:{L:Note[],R:Note[]}={L:[],R:[]}
  const flow:{note:Note,under:boolean}[]=[]
  const changes=new Map<Note,Side>()
  const finish=()=>{
    if(flow.length>=6){
      const right=flow.filter(({note})=>note.hint==='R').length
      const main:Side=right>flow.length/2?'R':'L'
      const count=Math.max(right,flow.length-right)
      if(count>=4&&count>=flow.length*.62){
        for(let i=0;i<flow.length;){
          if(flow[i].note.hint===main){i++;continue}
          const start=i
          while(i<flow.length&&flow[i].note.hint!==main)i++
          const part=flow.slice(start,i)
          if(part.length<=6&&part.every(n=>n.under))for(const n of part)changes.set(n.note,main)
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
    if(prev&&(Math.abs(at-prev.tail)>dt*.12||Math.abs(prev.tail-prev.at-dt)>dt*.15||
        Math.abs(prev.midi-note.midi)>12))finish()
    const under=held[note.hint!].some(n=>n.midi!==note.midi&&
      n.tail-n.at>=dt*3&&n.tail>=note.tail-.01)
    flow.push({note,under})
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
