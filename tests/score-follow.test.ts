import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {arrange} from '../src/music/fingering'
import {score, type Note, type Side} from '../src/music/score'
import {fromMidi,toMidi} from '../src/input/midi'
import {clipRange,clipTime} from '../src/input/audio'
import {followScore} from '../src/input/follow'
import {PageTracker,readStaves,scoreBand,type Head,type Picture,type StaffRow} from '../src/input/staff-picture'
import {embeddedHands,writtenHands} from '../src/input/written'

function note(midi:number,at:number,duration=.1,hint?:Side):Note{
  return {midi,at,off:at+duration*.92,tail:at+duration,velocity:.72,hint}
}

// An artificial black-and-white grand staff with no keyboard, captions,
// playhead, filename or metadata. The first three moving heads are on the
// other staff. The same geometry works in the opposite direction.
const run=[48,55,60,64,60,67,72,76,72,79,84,88,84,79,72,76,72,67,60,64,60,55,48]
const naturals=[0,2,4,5,7,9,11]
function line(keys:number[],hand:Side):StaffRow{
  const heads:Head[]=keys.map((midi,i)=>{
    const side=hand==='R'?(midi<61?'L':'R'):(midi>59?'R':'L')
    const degree=7*(Math.floor(midi/12)-1)+naturals.indexOf(midi%12)
    const step=degree-(side==='R'?34:22)
    return {x:60+i*23,y:(side==='R'?57:140)-step*3,side,step,solid:true,stem:1,strength:1,beam:true}
  })
  return {unit:6,heads}
}
function paint(row:StaffRow):Picture{
  const w=628,h=202,data=new Uint8ClampedArray(w*h*4).fill(255)
  function box(x:number,y:number,width:number,height:number){
    for(let a=y;a<y+height;a++)for(let b=x;b<x+width;b++)data.fill(7,4*(w*a+b),4*(w*a+b)+3)
  }
  for(const middle of [57,140])for(let i=-2;i<=2;i++)box(19,middle+i*6,590,1)
  for(const x of [19,608])box(x,45,1,108)
  for(const {x,y,stem} of row.heads){
    for(let i=-3;i<=3;i++)for(let j=-4;j<=4;j++){
      if(((j+i*.3)/4)**2+(i/3.1)**2<1)box(x+j,y+i,1,1)
    }
    box(x+stem*3,y-21,1,21)
  }
  return {data,width:w,height:h}
}
const times=(keys:number[],start=0)=>keys.map((m,i)=>note(m,start+.19+i*.087+Math.sin(i)*.009,1.26))
const make=(notes:Note[],source:'PDF'|'MP4')=>score({notes,source,by:'',title:'',bpm:150})
const sides=(notes:Note[],source:'PDF'|'MP4')=>arrange(make(notes,source)).strikes.map(n=>n.side)

test('a monochrome page can be read at small scale with no visual cursor',()=>{
  const pic=paint(line(run,'R'))
  const rows=readStaves(pic)
  assert.equal(rows.length,1)
  assert.equal(rows[0].heads.filter(h=>h.solid).length,run.length)
  const song=[note(36,0,2.6),...times(run)]
  const match=followScore(song,[{start:0,end:2.7,rows}])!
  assert.ok(match)
  assert.ok(match.tagged>=run.length-1)
  const plan=arrange(make(match.notes,'MP4'))
  assert.deepEqual(plan.strikes.map(n=>n.side),['L',...run.map(()=>'R')])
  assert.equal(plan.unassigned,0)
  assert.deepEqual(match.notes.map(n=>[n.at,n.midi,n.off,n.tail,n.velocity]),song.map(n=>[n.at,n.midi,n.off,n.tail,n.velocity]))
  assert.ok(song.every(n=>!n.hint))
})

test('a slit between diagonal beams does not create a hollow chord head',()=>{
  const pic=paint(line(run,'R'))
  const mark=(x:number,y:number)=>{
    const j=4*(pic.width*y+x)
    pic.data.fill(0,j,j+3)
  }
  for(let x=-17;x<=17;x++)for(let y=-18;y<24;y++){
    const d=y-x*.25+2
    if(Math.abs(d)<1.3||Math.abs(d+5.5)<1.3||y>=0&&x===-1)mark(570+x,60+y)
  }
  for(let x=-5;x<=5;x++)for(let y=-4;y<=4;y++){
    const d=(x/4.2)**2+(y/3)**2
    if(d>.3&&d<=1.26)mark(535+x,60+y)
  }
  const heads=readStaves(pic)[0].heads.filter(h=>h.side==='R'&&!h.solid&&h.step===-1)
  assert.ok(heads.some(h=>Math.abs(h.x-535)<=1))
  assert.ok(!heads.some(h=>Math.abs(h.x-570)<=2))
})

test('an alternating score follows both hands through low treble and high bass passages',()=>{
  const down=run.map(m=>119-m).map(m=>naturals.includes(m%12)?m:m+1)
  const notes=[...times(run),...times(down,3)]
  const match=followScore(notes,[{start:0,end:3,rows:[line(run,'R')]},{start:3,end:6,rows:[line(down,'L')]}])!
  assert.equal(match.rows,2)
  const expected:Side[]=[...run.map(()=>'R' as const),...down.map(()=>'L' as const)]
  assert.deepEqual(sides(match.notes,'MP4'),expected)
  const midi=toMidi(make(match.notes,'MP4'),1,expected)
  assert.deepEqual(arrange(fromMidi(midi,'round trip')).strikes.map(n=>n.side),expected)
})

test('the page tracker ignores a playhead, brief cuts and a blank ending',()=>{
  const a=paint(line(run,'R')),b=paint(line(run.toReversed().slice(3),'R'))
  const blank={...a,data:new Uint8ClampedArray(a.data.length).fill(255)}
  const highlighted={...a,data:a.data.slice()}
  for(let y=0;y<a.height;y++)highlighted.data.fill(120,(y*a.width+90)*4,(y*a.width+93)*4)
  const tracker=new PageTracker(scoreBand(a)!)
  ;[a,a,highlighted,blank,b,b,b,blank,blank].forEach((frame,i)=>tracker.read(frame,i*.25))
  const pages=tracker.finish(2.5)
  assert.equal(pages.length,2)
  assert.deepEqual(pages.map(p=>[p.start,p.end]),[[0,.625],[.875,1.625]])
  assert.equal(scoreBand(blank),undefined)
})

test('a clip starting in the middle of a dark-mode page uses only the audible part',()=>{
  const light=paint(line(run,'R'))
  const dark={...light,data:light.data.map((v,i)=>i%4===3?v:255-v)}
  assert.ok(scoreBand(dark))
  const rows=readStaves(dark)
  const phrase=times(run.slice(10,19))
  const matched=followScore(phrase,[{start:0,end:1.1,rows}])!
  assert.ok(matched)
  assert.equal(matched.tagged,phrase.length)
  assert.deepEqual(matched.notes.map(n=>n.hint),phrase.map(()=>'R'))
})

test('a page turn can be a fraction of a frame early or late, but cannot claim distant notes',()=>{
  const keys=[67,69,72,76,79,77,76,72,74,76,74,72,69,67]
  const row=line(keys,'R')
  const notes=keys.map((key,i)=>note(key,i*.31,.29))
  const read=(start:number,end:number)=>followScore(notes,[{start,end,rows:[row]}])!.notes
  const end=notes.at(-1)!.at
  assert.ok(read(.08,end-.08).every(n=>n.hint==='R'))
  const clipped=read(.24,end-.24)
  assert.ok(!clipped[0].hint&&!clipped.at(-1)!.hint)
  notes[0].hint='L'
  assert.equal(read(.08,end+.18)[0].hint,'L')
  delete notes[0].hint
  notes[0].midi=36
  assert.equal(read(.08,end+.18)[0].hint,undefined)
})

test('unrelated pitches, weak visual evidence and unmatched sections are left to the audio planner',()=>{
  const page={start:0,end:2.8,rows:[line(run,'R')]}
  assert.equal(followScore(times(run.map(()=>40)),[page]),null)
  assert.equal(followScore(times(run).slice(0,3),[page]),null)
  const notes=[...times(run),...times(run,3)]
  notes[5].hint='L'
  const match=followScore(notes,[page])!
  assert.equal(match.notes[5].hint,'L')
  assert.ok(match.notes.slice(run.length).every(n=>!n.hint))
  const colored=times(run).map(n=>({...n,hint:'R' as const}))
  const checked=followScore(colored,[page])!
  assert.ok(checked.confirmed>=run.length-1)
  assert.equal(checked.tagged,0)
  assert.deepEqual(checked.notes,colored)
})

test('a full pedal does not send rapid notes to the idle hand',()=>{
  for(const source of ['MP4','PDF'] as const)for(const hand of ['L','R'] as const){
    const notes=times(hand==='R'?run:run.map(m=>124-m))
    for(const n of notes)n.hint=hand
    assert.deepEqual(sides(notes,source),notes.map(()=>hand))
  }
})

test('two-octave partials cannot divert a printed descent, but real stacked notes survive',()=>{
  const keys=[...run.slice(0,-1),52,43]
  const row=line(keys,'R')
  const lineNotes=times(keys),end=lineNotes.at(-2)!
  const extra={...end,midi:end.midi+24,velocity:.37}
  const withExtra=[...lineNotes,extra]
  const match=followScore(withExtra,[{start:0,end:3,rows:[row]}])!
  assert.equal(match.partials,1)
  assert.deepEqual(match.notes.map(n=>n.midi),keys)
  assert.ok(match.notes.every(n=>n.hint==='R'))
  assert.equal(withExtra.length,keys.length+1)
  const plain=[...lineNotes,{...extra,hint:'R' as const}]
  assert.equal(followScore(plain,[{start:0,end:3,rows:[row]}])!.partials,0)
  const chord={...line([extra.midi],'R').heads[0],x:row.heads.at(-2)!.x}
  row.heads.splice(-1,0,chord)
  const printed=followScore(withExtra,[{start:0,end:3,rows:[row]}])!
  assert.equal(printed.partials,0)
  assert.equal(printed.notes.length,withExtra.length)
})

test('a repeated octave can contain the start of a moving line over the held bass',()=>{
  const row=line(run,'R'),notes=times(run)
  notes.unshift(note(36,0,1.5),note(48,0,.18),note(36,notes[0].at,1.3))
  row.heads.unshift({...row.heads[0],x:27,solid:false,beam:false})
  const match=followScore(notes,[{start:0,end:2.8,rows:[row]}])!
  assert.deepEqual(match.notes.slice(0,5).map(n=>n.hint),['L','L','L','R','R'])
})

test('the last printed step before a held bass stays in the same hand over a quieter octave',()=>{
  const row=line(run,'R'),notes=times(run)
  const last=notes.at(-1)!,x=row.heads.at(-1)!.x
  const bass=note(45,last.at+.16,1.3)
  const extra={...last,midi:36,velocity:.37}
  const printed={...line([45],'R').heads[0],solid:false,stem:0,beam:false,x:x+25}
  row.heads.push(printed)
  const follow=()=>followScore([...notes,extra,bass],[{start:0,end:2.9,rows:[row]}])!
  const result=follow()
  assert.deepEqual(result.notes.slice(-3).map(n=>n.hint),['R','L','L'])
  assert.deepEqual(arrange(make(result.notes,'MP4')).strikes.slice(-3).map(n=>n.side),['L','R','L'])
  // If both octave heads are printed, the accompaniment still owns both.
  row.heads.splice(-1,0,{...line([36],'R').heads[0],x})
  assert.deepEqual(follow().notes.slice(-3).map(n=>n.hint),['L','L','L'])
})

test('a pedal echo cannot split a beamed staff change in either hand',()=>{
  for(const hand of ['R','L'] as const){
    const keys=[...run.slice(6,17),67,71,65,53,57,52,48,41].map(m=>hand==='R'?m:124-m)
    const row=line(keys,hand),notes=times(keys)
    const index=keys.length-5,hit=notes[index],sounding=notes[index-2]
    const echo={...hit,at:hit.at-.012,midi:sounding.midi,velocity:.44}
    sounding.tail=echo.at
    sounding.off=echo.at-.018
    row.heads[index].beam=false
    const read=(n:Note)=>followScore([...notes,n],[{start:0,end:3,rows:[row]}])!
    const result=read(echo)
    assert.equal(result.repeats,1)
    assert.deepEqual(result.notes.map(n=>n.midi),keys)
    assert.ok(result.notes.every(n=>n.hint===hand))
    assert.equal(read({...echo,velocity:.82}).repeats,0)
    assert.equal(read({...echo,hint:hand}).repeats,0)
    assert.equal(read({...echo,tail:echo.tail+.2}).repeats,0)
    row.heads.splice(index,0,{...row.heads[index-2],x:row.heads[index].x})
    assert.equal(read(echo).notes.length,notes.length+1)
  }
})

test('an isolated extra register needs a repeating figure and a single printed head',()=>{
  for(const hand of ['R','L'] as const){
    const keys=run.slice(0,18).map(m=>hand==='R'?m:124-m)
    const notes=times(keys),row=line(keys,hand),index=9
    const extra={...notes[index],midi:keys[index]+(hand==='R'?12:-12)}
    const read=(list:Note[],r:StaffRow=row)=>followScore(list,[{start:0,end:2.9,rows:[r]}])!
    const doubled=[...notes,extra]
    const result=read(doubled)
    assert.equal(result.doublings,1)
    assert.deepEqual(result.notes.map(n=>n.midi),keys)
    assert.deepEqual(sides(result.notes,'MP4'),keys.map(()=>hand))
    assert.equal(read([...notes,{...extra,hint:hand}]).notes.length,doubled.length)
    const short=keys.slice(5,15)
    assert.equal(read([...notes.slice(5,15),extra],line(short,hand)).doublings,0)
    const chord={...line([extra.midi],hand).heads[0],x:row.heads[index].x}
    row.heads.splice(index,0,chord)
    assert.equal(read(doubled).notes.length,doubled.length)
    assert.equal(doubled.length,keys.length+1)
  }
})

test('a recurring broken octave uses a fresh thumb and four different digits on each climb',()=>{
  const notes=times([...run.slice(0,12),84,91,96,100,96,91,...run.slice(12)])
  const labelled=notes.map(n=>({...n,hint:'R' as const}))
  const song=make(labelled,'MP4')
  // Re-striking a string truncates the previous pedal tail at import.
  // Planning must leave the resulting audio timeline intact.
  const audio=song.notes.map(n=>[n.off,n.tail])
  const plan=arrange(song)
  const fingers=plan.strikes.slice(0,16).map(n=>n.finger+1)
  assert.deepEqual(fingers,[1,2,4,5,1,2,4,5,1,2,4,5,1,2,4,5])
  assert.deepEqual(plan.strikes.map(n=>[n.off,n.tail]),audio)
})

test('a bass octave plus its inner white key has a playable thumb, index and fifth finger',()=>{
  for(const d of [0,12,24]){
    const plan=arrange(make([28,38,40,91].map(m=>note(m===91?m:m+d,0,.4,m===91?'R':'L')),'MP4'))
    assert.equal(plan.unassigned,0)
    assert.deepEqual(plan.strikes.slice(0,3).map(n=>n.finger+1),[5,2,1])
  }
})

test('written parts preserve a sustained voice across the other hand’s cross-staff pickup',()=>{
  for(const side of ['L','R'] as const){
    const other=side==='L'?'R':'L'
    const notes=run.map((m,i)=>note(side==='R'?m:124-m,.10+i*.10,.10,m<61?other:side))
    const accompanying=note(side==='R'?36:88,0,2.6,other)
    const assigned=writtenHands([accompanying,...notes],150)
    assert.equal(assigned[0].hint,other)
    assert.ok(assigned.slice(1).every(n=>n.hint===side))
    assert.deepEqual(writtenHands(notes,150),notes)
    assert.deepEqual(sides(assigned,'PDF'),assigned.map(n=>n.hint))
  }
})

test('a truncated octave stays together before a printed same-key change of hands',()=>{
  const bass=[note(36,0,1.6,'L'),note(48,0,1.6,'L')]
  const pickup=run.slice(0,15).map((m,i)=>note(m,(i+1)*.10,.10,m<61?'L':'R'))
  const normalized=make([...bass,...pickup],'PDF').notes
  assert.equal(normalized[1].tail,normalized[2].at)
  const result=writtenHands(normalized,150)
  assert.deepEqual(result.map(n=>n.hint),['L','L',...pickup.map(()=>'R')])
  assert.deepEqual(sides(result,'PDF'),result.map(n=>n.hint))
})

test('a missing sustained onset does not split an otherwise accompanied cross-staff figure',()=>{
  for(const hand of ['R','L'] as const){
    const other=hand==='R'?'L':'R'
    const keys=[48,53,56,62,60,65,68,74,72,77,80,86,84,89,92,98,91,89,83,86,79,77]
    const phrase=keys.map((m,i)=>note(hand==='R'?m:129-m,i*.10,.10,i<3?other:hand))
    const held=note(hand==='R'?31:98,1.5,1.2,other)
    const add=(line:Note[])=>[...line,held].sort((a,b)=>a.at-b.at)
    assert.deepEqual(writtenHands(phrase,150),phrase)
    const result=writtenHands(add(phrase),150)
    assert.ok(result.filter(n=>n!==held).every(n=>n.hint===hand))
    const separate=phrase.map((n,i)=>i===1?{...n,midi:phrase[0].midi}:n)
    assert.equal(writtenHands(add(separate),150)[0].hint,other)
  }
})

test('the printed staff can label an embedded one-track MIDI without changing the recording',()=>{
  const printed=run.map((m,i)=>note(m,i*.125,.125,i<4?'L':'R'))
  const input=times(run)
  const merged=embeddedHands(input,printed)!
  assert.deepEqual(merged.map(n=>n.hint),printed.map(n=>n.hint))
  assert.deepEqual(merged.map(n=>n.at),input.map(n=>n.at))
  assert.equal(embeddedHands(times(run.map(()=>33)),printed),null)
})

test('time selection accepts a passage inside a long score video and rejects invalid ranges',()=>{
  assert.equal(clipTime('1:56.8'),116.8)
  assert.equal(clipTime('1：00：02.5'),3602.5)
  assert.equal(clipTime(''),undefined)
  for(const value of ['one','0:60','1::2','-1','0:02:71'])assert.ok(Number.isNaN(clipTime(value)))
  assert.deepEqual(clipRange({start:1497.567,end:1645.1},3452.57),{start:1497.567,until:1645.1})
  assert.throws(()=>clipRange({},3452.57),/15 分钟/)
  assert.throws(()=>clipRange({start:100},30),/起止/)
})
