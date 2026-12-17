import type { Note, Side } from '../music/score'
import { playableHints } from '../music/voices'
import type { Head, ScorePage, StaffRow } from './staff-picture'

type Chord={at:number,notes:Note[]}
type Column={heads:Head[],unit:number,row:number}
type Match={note:Note,head:Head,value:number}
type Link={index:number,column:number,matches:Match[],single:boolean}
const other=(hand:Side):Side=>hand==='R'?'L':'R'
const direction=(hand:Side)=>hand==='R'?1:-1
const abs=Math.abs

function columns(rows:StaffRow[]){
  const out:Column[]=[]
  for(const [row,{unit,heads}] of rows.entries()){
    for(const h of heads){
      const prev=out.at(-1)
      if(prev&&prev.row===row&&h.x-prev.heads[0].x<=unit*.8)prev.heads.push(h)
      else out.push({row,unit,heads:[h]})
    }
  }
  return out
}

function attacks(notes:Note[]){
  const out:Chord[]=[]
  for(const n of notes){
    const prev=out.at(-1)
    if(!prev||n.at-prev.at>=.035)out.push({at:n.at,notes:[n]})
    else prev.notes.push(n)
  }
  for(const g of out)g.notes.sort((a,b)=>a.midi-b.midi)
  return out
}

// No need to trust an accidental or read an 8va bracket at video
// resolution. Only the sounding pitch comes from the recording. Reward a
// matching written degree, tolerate an accidental and a displaced octave.
const degrees=[0,2,4,5,7,9,11]
function natural(step:number,clef:Side){
  const d=(clef==='R'?34:22)+step // middle rule B4 / D3
  return 12*(1+Math.floor(d/7))+degrees[d%7]
}
function agreement(midi:number,h:Head,clef=h.side){
  const delta=midi-natural(h.step,clef)
  const distance=abs(delta)
  let cost=distance
  if(h.step*delta>=0)cost=Math.min(cost,abs(distance-12)+.39)
  // A stave can change clef without changing hands.
  cost=Math.min(cost,abs(midi-natural(h.step,other(clef)))+.54)
  if(cost>1.59)return 0
  const certainty=h.solid?(h.beam?1:h.stem?.86:.62):.54
  return (3.3-cost*1.1)*certainty
}

// A chord is one time step. Avoid matching every member to the same
// notehead, or interpreting a slightly rolled attack as a page change.
function chordMatch(g:Chord,c:Column){
  const pairs:Match[]=[]
  for(const note of g.notes)for(const head of c.heads){
    const value=agreement(note.midi,head)
    if(value>0)pairs.push({note,head,value})
  }
  if(pairs.length<2)return pairs
  const result:Match[]=[]
  for(const pair of pairs.sort((a,b)=>b.value-a.value)){
    if(!result.some(a=>a.note===pair.note||a.head===pair.head))result.push(pair)
  }
  return result
}

// Sequence alignment with free audio margins. The page turn only gives a
// time window, not a metronome. Skipped columns/attacks absorb ties, rests,
// ornaments, ringing strings and transcription errors without shifting
// every subsequent note. Work on one page at a time to bound memory.
function align(groups:Chord[],cols:Column[],partial=false){
  const count=groups.length,width=cols.length+1
  if(count<5||width<6||count*width>650000)return []
  const path=new Uint8Array((count+1)*width)
  let prev=new Float32Array(width),now=new Float32Array(width)
  const skip=cols.map(c=>c.heads.some(h=>h.solid)?.48:.12)
  if(!partial)for(let j=1;j<width;j++)prev[j]=prev[j-1]-skip[j-1]
  let best=-Infinity,end=count,last=width-1
  for(let i=1;i<=count;i++){
    for(let j=1;j<width;j++){
      const g=groups[i-1],c=cols[j-1],k=i*width+j
      let score=prev[j]-.44
      path[k]=1
      const pass=now[j-1]-skip[j-1]
      if(pass>score){score=pass;path[k]=2}
      const shift=partial?0:abs(i/count-j/cols.length)
      if(shift<.44){
        const matches=chordMatch(g,c)
        if(matches.length){
          const value=matches.reduce((v,m)=>v+m.value,0)
          const total=prev[j-1]+value-.97-shift*2.85
          if(total>score){score=total;path[k]=3}
        }
      }
      now[j]=score
    }
    if(!partial&&now[last]>best){best=now[last];end=i}
    const swap=prev;prev=now;now=swap
  }
  // A clip can begin and end mid-page. Select the best ending column
  // without charging for the unplayed suffix.
  if(partial)for(let j=1;j<width;j++)if(prev[j]>prev[last])last=j
  const links:Link[]=[]
  for(let i=end,j=last;i&&j;){
    const dir=path[i*width+j]
    if(dir===3)links.push({index:i-1,column:j-1,matches:chordMatch(groups[i-1],cols[j-1]),
      single:cols[j-1].heads.length===1})
    if(dir!==2)i--
    if(dir!==1)j--
  }
  return links.reverse()
}

// An unrelated accompaniment can contain plenty of matching pitches.
// Require consecutive attacks to follow consecutive *written intervals*
// in the same voice. Count the unused audio and visible columns too.
function consistent(groups:Chord[],cols:Column[],links:Link[],partial=false){
  if(!links.length)return false
  const played=partial?cols.slice(links[0].column,links.at(-1)!.column+1):cols
  const written=played.filter(c=>c.heads.some(h=>h.solid)).length
  const length=Math.max(written,groups.length)
  let last:Link|undefined,steps=0,direct=0,count=0
  for(const link of links){
    const found=link.matches.filter(m=>m.head.solid)
    if(!found.length)continue
    count++
    if(found.some(m=>abs(m.note.midi-natural(m.head.step,m.head.side))<=1))direct++
    const prev=last
    last=link
    if(!prev||link.index!==prev.index+1||
        cols.slice(prev.column+1,link.column).some(c=>c.heads.some(h=>h.solid)))continue
    if(found.some(m=>prev.matches.some(p=>{
      const a=p.head,b=m.head
      if(!a.solid||a.side!==b.side)return false
      const played=m.note.midi-p.note.midi
      const written=natural(b.step,b.side)-natural(a.step,a.side)
      const delta=abs(played-written)
      return delta<=1||abs(delta-12)<=1&&Math.max(abs(a.step),abs(b.step))>5
    })))steps++
  }
  if(partial)return steps>=5&&count>=length*.68&&steps>=length*.45
  return steps>=3&&count>=length*.46&&(steps>=length*.29||steps>=length*.22&&direct>=count*.74)
}

function moving(row:StaffRow):Side|undefined{
  const voices=(side:Side)=>{
    let last=-Infinity,weight=0
    for(const h of row.heads){
      if(h.side!==side||!h.solid||h.x-last<.85*row.unit)continue
      last=h.x
      weight+=h.beam?1:h.stem?.6:.3
    }
    return weight
  }
  const r=voices('R'),l=voices('L')
  const solid=row.heads.filter(h=>h.solid)
  const shared=solid.filter((h,i)=>i&&h.side!==solid[i-1].side&&h.x-solid[i-1].x<row.unit*.8)
  const ratio=shared.length<solid.length*.06?1.58:2
  if(Math.max(r,l)>=6&&Math.max(r,l)>Math.min(r,l)*ratio+.45)return r>l?'R':'L'
}

// Both staves may carry treble clefs (or both bass). One altered
// note alone is ambiguous. Several matching heads on the same staff
// confirm the other clef without swapping the hand that owns the line.
function confirmClefs(links:Link[]){
  const matches=links.flatMap(link=>link.matches)
  for(const side of ['L','R'] as const){
    const stems=matches.filter(m=>m.head.side===side&&m.head.solid&&m.head.stem)
    const same=stems.filter(m=>abs(m.note.midi-natural(m.head.step,other(side)))<=1)
    if(same.length>=5&&same.length>=stems.length*.8&&new Set(same.map(m=>m.head.step)).size>=3){
      for(const m of same)m.value=agreement(m.note.midi,m.head,other(side))
    }
  }
}

// The low end of a beamed treble arpeggio can be engraved on the bass
// staff (and vice versa). A sustained bass octave remains a separate
// voice. Follow the rapid contour into the ledger notes, even below C4.
function followRun(groups:Chord[],links:Map<number,Link>,hand:Side,put:(n:Note,s:Side)=>void){
  const sign=direction(hand),back=other(hand)
  const step=groups.slice(1).map((g,i)=>g.at-groups[i].at).sort((a,b)=>a-b)
  const pulse=step[step.length>>1]
  if(!pulse||pulse>.32)return false
  const lanes=groups.map(({notes,at},i)=>{
    const matches=links.get(i)?.matches??[]
    const front=hand==='R'?notes.slice().reverse():notes
    const octave=front.length>=2&&abs(front.at(-1)!.midi-front.at(-2)!.midi)===12
    const active=matches.find(m=>m.head.solid&&m.head.side===hand)
    const opposite=matches.find(m=>m.head.side===back)
    // A re-articulated octave behind the run is accompaniment. An
    // extra octave over a single moving head is often an overtone.
    const cross=opposite?.head.solid&&!active&&
      !matches.some(m=>m!==opposite&&m.head.side===back)&&
      (notes.length===1||notes.length===2&&!octave||
        matches.some(m=>m.head.side===hand&&m.note!==opposite.note))
    // At the start of a phrase the upper note of a sounding octave
    // can be a pickup over a re-detected, already held bass string.
    const edge=octave&&front.length===2&&opposite?.head.solid&&opposite.note===front[0]&&
      links.get(i)?.single
    const pickup=edge&&groups[i-1]?.notes.some(n=>n.midi===front[1].midi&&n.tail>=at-.04)
    // On the last moving head a sustained lower string can also be
    // re-detected. Look backwards along the printed steps, and require
    // a distinct, held accompaniment attack on the following beat.
    const arrival=edge&&opposite.head.stem&&front[1].velocity<front[0].velocity&&
      groups[i+1]?.at-at<.46&&
      links.get(i+1)?.matches.some(m=>m.head.side===back&&!m.head.solid)&&
      [1,2].every(k=>{
        const prev=links.get(i-k),note=groups[i-k]?.notes[0]
        const closer=k===1?front[0]:groups[i-1].notes[0]
        return prev?.single&&prev.column===links.get(i)!.column-k&&
          groups[i-k].notes.length===1&&prev.matches[0].head.solid&&at-note.at<=pulse*k*1.65&&
          (note.midi-closer.midi)*sign>0
      })
    const doubled=!!(active&&!opposite||cross)&&octave&&notes.length===2
    const lead=active?.note??(cross?opposite.note:front[0])
    const held=opposite&&!opposite.head.solid&&opposite.note===lead
    const before=groups[i-1],after=groups[i+1]
    const slow=before&&after&&at-before.at>pulse*1.36&&after.at-at>pulse*1.32
    const cadence=before&&after&&after.at-at>pulse*3&&opposite&&!opposite.head.beam&&
      lead.off-at>pulse*3&&before.notes.every(n=>(n.midi-lead.midi)*sign>=11)
    const blocked=!active&&(held||!doubled&&!pickup&&!arrival&&octave&&notes.length===2||
      notes.length>2&&!matches.some(m=>m.head.beam)||slow&&!opposite?.head.solid||cadence)
    return {at,front,active,opposite,octave,doubled,lead,matches,blocked,depth:active?0:Infinity}
  })
  if(lanes.filter(g=>g.active).length<groups.length*.24)return false
  // Grow both ways from matched heads. Only cross into the other staff
  // along a connected sequence, never across a bass chord or a pause.
  for(const dir of [1,-1]){
    let last:typeof lanes[number]|undefined
    for(let i=dir>0?0:lanes.length-1;i>=0&&i<lanes.length;i+=dir){
      const g=lanes[i]
      if(!g.active&&!g.blocked&&last&&last.depth<8){
        const dt=abs(g.at-last.at),dx=abs(g.lead.midi-last.lead.midi)
        const beam=g.matches.some(m=>m.head.beam)
        if(dt<=Math.min(.45,pulse*(beam?2.7:2.12))&&dx<=(beam?13:12))
          g.depth=Math.min(g.depth,last.depth+1)
      }
      if(g.depth<Infinity)last=g
    }
  }
  const distance=(i:number,n:Note,dir:number)=>{
    for(let j=i+dir;j>=0&&j<lanes.length;j+=dir){
      if(abs(lanes[j].at-n.at)>Math.min(.7,pulse*5.5))break
      if(lanes[j].depth<Infinity)return (lanes[j].lead.midi-n.midi)*sign
    }
    return Infinity
  }
  for(const [i,g] of lanes.entries()){
    const {front,matches,octave,doubled,active,opposite}=g
    for(const n of front){
      const own=matches.find(m=>m.note===n)
      const behind=abs(front[0].midi-n.midi)
      const paired=octave&&front.slice(-2).includes(n)
      const far=Math.min(distance(i,n,1),distance(i,n,-1))
      if(own?.head.solid&&own.head.side===hand||doubled&&g.depth<Infinity){
        put(n,hand)
      }else if(g.depth<Infinity&&n===g.lead){
        put(n,hand)
      }else if(paired||behind>=14||own&&n!==g.lead&&own.head.side===back){
        put(n,back)
      }else if(!active&&opposite&&front.length>=2&&behind<12&&!opposite.head.beam){
        put(n,back)
      }else if(!active&&far>=(g.blocked?8:14)&&far<Infinity){
        put(n,back)
      }else if(own&&own.value>1.2){
        put(n,own.head.side)
      }else if(n===front[0]&&active){
        put(n,hand)
      }
    }
  }
  return true
}

// A second onset two octaves above a sounding string may just be a
// partial. It can force the real note onto the other hand. Require an
// isolated *single* head between two matched beamed notes, synchronous
// attacks and a quieter duplicate. Never remove a written/coloured chord.
function overtones(groups:Chord[],links:Map<number,Link>,hints:Map<Note,Side>,skip:Set<Note>){
  const beamed=(i:number)=>links.get(i)?.matches.find(m=>m.head.beam)?.note
  for(let i=1;i+1<groups.length;i++){
    const {notes}=groups[i]
    if(notes.length!==2||notes.some(n=>n.hint||skip.has(n))||!links.get(i)?.single)continue
    const a=beamed(i-1),n=beamed(i),b=beamed(i+1)
    if(!n||!a||!b||hints.get(n)!=='R'||n.at-a.at>.21||b.at-n.at>.21||
        abs(n.midi-a.midi)>12||abs(n.midi-b.midi)>12)continue
    const extra=notes[n===notes[0]?1:0]
    if(abs(n.at-extra.at)>.02||extra.velocity>=n.velocity)continue
    const duplicate=extra.midi===n.midi+24
    const ringing=extra.midi<n.midi-15&&groups.slice(Math.max(0,i-18),i).some(g=>
      g.notes.some(m=>m.midi+24===extra.midi&&m.tail>extra.at&&m.velocity>extra.velocity&&hints.get(m)==='L'))
    if(duplicate||ringing)skip.add(extra)
  }
}

// At a staff change, a second, weaker detection of a still sounding
// string can pull a lone moving note into the other hand. Require three
// consecutive single written heads across the staves, with the same
// beamed voice on either side, and an earlier strike under the pedal.
function pedalEchoes(groups:Chord[],links:Map<number,Link>,hand:Side,hints:Map<Note,Side>,skip:Set<Note>){
  for(let i=2;i+1<groups.length;i++){
    const {notes}=groups[i]
    if(notes.length!==2||notes.some(n=>n.hint||skip.has(n)))continue
    const here=links.get(i),before=links.get(i-1),after=links.get(i+1)
    if(!here?.single||!before?.single||!after?.single||
      before.column!==here.column-1||after.column!==here.column+1)continue
    const a=before.matches[0],m=here.matches[0],b=after.matches[0]
    if(!m.head.solid||!m.head.stem||m.value<2.3||!a.head.beam||!b.head.beam||
      a.head.side===b.head.side||m.head.side===hand||
      [a,m,b].some(x=>hints.get(x.note)!==hand))continue
    const n=m.note,extra=notes.find(t=>t!==n)!
    if((extra.midi-n.midi)*direction(hand)<16||extra.velocity>n.velocity||
      abs(n.at-extra.at)>.02||abs(n.tail-extra.tail)>.04||
      [a,b].some(x=>abs(n.at-x.note.at)>.18||abs(n.midi-x.note.midi)>12))continue
    for(let j=i-2;j>=0&&extra.at-groups[j].at<=.52;j--){
      const prev=links.get(j)?.matches.find(x=>x.note.midi===extra.midi)
      if(!prev)continue
      if(prev.head.beam&&hints.get(prev.note)===hand&&prev.note.velocity>extra.velocity*1.15&&
        abs(prev.note.tail-extra.at)<.015)skip.add(extra)
      break
    }
  }
}

// When a fast figure repeats an octave away the transcriber can report
// both registers at once. Follow an isolated written head only if a
// second statement of the figure confirms the surrounding intervals.
// Keep printed chords, colour cues, slow passages and ambiguous pairs.
function registerDoubles(groups:Chord[],links:Map<number,Link>,hand:Side,owned:Set<Note>){
  const skip=new Set<Note>()
  if(groups.length<12)return skip
  const headAt=(j:number)=>links.get(j)?.matches.find(m=>m.head.solid&&m.head.stem)
  function votes(index:number,n:Note){
    let best=0
    for(const dir of [-1,1])for(let offset=3;offset<=7;offset++){
      const j=index+dir*offset,other=groups[j]
      if(!other||other.notes.length!==1||abs(n.at-other.at)>.19*offset)continue
      const jump=other.notes[0].midi-n.midi
      if(abs(jump)!==12)continue
      let support=0,alone=0
      for(let k=-3;k<=3;k++){
        if(!k||abs(k)>=offset)continue
        const a=groups[index+k],b=groups[j+k]
        if(!a||!b||abs(a.at-n.at)>.19*abs(k)||abs(b.at-other.at)>.19*abs(k))continue
        if(!a.notes.some(x=>b.notes.some(y=>y.midi-x.midi===jump)))continue
        support++
        if(a.notes.length===1&&b.notes.length===1)alone++
      }
      if(alone>=3)best=Math.max(best,support)
    }
    return best
  }
  for(let i=1;i+1<groups.length;i++){
    const {notes}=groups[i]
    if(notes.length!==2||!owned.has(notes[0])||notes.some(n=>n.hint)||!links.get(i)?.single)continue
    const a=headAt(i-1),b=headAt(i+1),ref=headAt(i)
    if(!ref||!a||!b||!ref.head.beam&&!a.head.beam&&!b.head.beam||
      abs(notes[0].at-notes[1].at)>.032)continue
    const [x,y]=notes.map(n=>votes(i,n))
    if(Math.max(x,y)<3||abs(x-y)<2)continue
    const [n,extra]=x>y?notes:[notes[1],notes[0]]
    const reaches=(key:Note)=>Math.max(abs(a.note.midi-key.midi),abs(b.note.midi-key.midi))
    if(Math.max(x,y)<4&&reaches(extra)<18)continue
    const echo=n===ref.note&&extra.velocity<n.velocity*.83&&abs(n.tail-extra.tail)<.04&&
      [a,b].some(t=>abs(t.note.midi-extra.midi)===12)
    if(abs(extra.midi-n.midi)!==12&&!echo)continue
    const value=agreement(n.midi,ref.head)
    if(!value||reaches(n)>12||[a,b].some(t=>abs(t.note.at-n.at)>.18))continue
    // When a run crosses to the companion staff, only accept an
    // isolated step whose other register cannot reach the next one.
    if(ref.head.side!==hand&&(a.head.side===b.head.side||reaches(extra)<18||extra.velocity>n.velocity))continue
    skip.add(extra)
    if(ref.note!==n)links.set(i,{...links.get(i)!,matches:[{head:ref.head,note:n,value}]})
  }
  return skip
}

type Turn={note:Note,anchors:Note[]}

// Sparse decoding dates a page turn halfway between two video samples.
// A note either side can fall outside its page by half a sample. Only
// reclaim a missing edge if three adjacent attacks on the page confirm
// the line. Never override a match made on the neighbouring page.
function pageEdge(note:Note|undefined,at:number,dir:1|-1,cols:Column[],links:Link[],count:number):Turn|undefined{
  if(!note||note.hint||abs(note.at-at)>.14||links.length<3)return
  const edge=dir===1?links.slice(0,3):links.slice(-3).reverse()
  const first=dir===1?0:count-1
  if(edge.some((link,k)=>link.index!==first+k*dir||link.matches.length!==1))return
  const line=edge.map(l=>l.matches[0]),a=line[0],column=edge[0].column
  if(line.some(m=>m.head.side!==a.head.side||!m.head.stem||!m.head.solid||m.value<1.6))return
  const pulse=abs(line[2].note.at-a.note.at)*.5
  const dt=(a.note.at-note.at)*dir
  if(dt<Math.max(.036,pulse*.48)||dt>Math.min(.85,pulse*1.65))return
  const alternate=other(a.head.side)
  const clef=line.every(m=>abs(natural(m.head.step,alternate)-m.note.midi)<=1)?alternate:a.head.side
  for(let j=column-dir;j>=0&&j<cols.length&&abs(j-column)<=3;j-=dir){
    if(cols[j].row!==cols[column].row)break
    const found=cols[j].heads.some(h=>h.side===a.head.side&&h.stem&&h.solid&&
      agreement(note.midi,h,clef)>1.6&&abs(note.midi-a.note.midi-
        (natural(h.step,clef)-natural(a.head.step,clef)))<=1)
    if(found)return {note,anchors:line.map(m=>m.note)}
  }
}

export function followScore(notes:Note[],pages:ScorePage[]){
  const input=notes.slice().sort((a,b)=>a.at-b.at||a.midi-b.midi)
  const hints=new Map<Note,Side>()
  const skip=new Set<Note>()
  const edges:Turn[]=[]
  let cursor=0,rows=0,confirmed=0,repeats=0,doublings=0
  // Gather adjoining systems before following a voice. An editor may
  // turn the page one or two notes ahead of the performer.
  const parts:{groups:Chord[],links:Map<number,Link>,hand?:Side}[]=[]
  for(const page of pages){
    const cols=columns(page.rows)
    while(cursor<input.length&&input[cursor].at<page.start)cursor++
    const start=cursor
    while(cursor<input.length&&input[cursor].at<page.end)cursor++
    const all=attacks(input.slice(start,cursor))
    let links=align(all,cols)
    if(!consistent(all,cols,links)){
      if(all.length<8||all.length>cols.length*.82)continue
      links=align(all,cols,true)
      if(!consistent(all,cols,links,true))continue
    }
    let first=0
    for(const [row,r] of page.rows.entries()){
      const linksHere=links.filter(l=>cols[l.column].row===row)
      if(!linksHere.length)continue
      const next=links.find(l=>cols[l.column].row>row)
      const end=next?Math.ceil((linksHere.at(-1)!.index+next.index+1)/2):all.length
      const groups=all.slice(first,end)
      const placed=new Map(linksHere.map(l=>[l.index-first,l]))
      first=end
      confirmClefs(linksHere)
      const reliable=linksHere.filter(l=>l.matches.some(m=>m.value>1.6&&m.head.solid))
      if(reliable.length<Math.max(4,groups.length*.46))continue
      const hand=moving(r)
      parts.push({groups,links:placed,hand})
    }
    const opening=pageEdge(input[start-1],page.start,1,cols,links,all.length)
    const ending=pageEdge(input[cursor],page.end,-1,cols,links,all.length)
    if(opening)edges.push(opening)
    if(ending)edges.push(ending)
  }
  for(const [i,part] of parts.entries()){
    const before=parts[i-1],after=parts[i+1]
    const pad=9
    const left=before?.hand===part.hand&&before?before.groups.slice(-pad):[]
    const right=after?.hand===part.hand&&after?after.groups.slice(0,pad):[]
    const groups=[...left,...part.groups,...right]
    const placed=new Map<number,Link>()
    const owned=new Set(part.groups.flatMap(g=>g.notes))
    const put=(n:Note,s:Side)=>{
      // A separately verified hand colour is an explicit performance
      // cue. The score fills the gaps when both overlays are visible.
      if(!owned.has(n))return
      if(!n.hint)hints.set(n,s)
      else if(n.hint===s)confirmed++
    }
    rows++
    if(part.hand){
      for(let j=0;j<groups.length;j++){
        const k=j-left.length
        const match=k<0?before.links.get(before.groups.length+k):k>=part.groups.length?
          after.links.get(k-part.groups.length):part.links.get(k)
        if(match)placed.set(j,match)
      }
      const doubles=registerDoubles(groups,placed,part.hand,owned)
      const line=doubles.size?groups.map(g=>({...g,notes:g.notes.filter(n=>!doubles.has(n))})):groups
      if(followRun(line,placed,part.hand,put)){
        for(const n of doubles)skip.add(n)
        doublings+=doubles.size
        if(part.hand==='R')overtones(part.groups,part.links,hints,skip)
        const count=skip.size
        pedalEchoes(part.groups,part.links,part.hand,hints,skip)
        repeats+=skip.size-count
        continue
      }
    }
    for(const link of part.links.values())for(const m of link.matches){
      if(m.value>=1.48)put(m.note,m.head.side)
    }
  }
  for(const {note,anchors} of edges){
    const side=hints.get(anchors[0])
    if(side&&!hints.has(note)&&anchors.every(n=>hints.get(n)===side))hints.set(note,side)
  }
  if(!hints.size&&!confirmed)return null
  for(const n of skip)hints.delete(n)
  if(hints.size)playableHints(input.filter(n=>!skip.has(n)),hints)
  const kept=notes.filter(n=>!skip.has(n))
  return {notes:kept.map(n=>hints.has(n)?{...n,hint:hints.get(n)}:n),tagged:hints.size,rows,confirmed,
    partials:skip.size-repeats-doublings,repeats,doublings}
}
