import { test } from 'node:test'
import assert from 'node:assert/strict'
import { transcribe } from '../src/input/audio'
import { groupAttacks, logMel, pianoNotes, type Prediction } from '../src/input/piano'
import mel from '../src/input/mel.json' with {type:'json'}
import { closeOttava } from '../src/input/bracket'
import { beats, notation, type Token } from '../src/input/notation'
import { staves, systems } from '../src/input/staves'

const tok=(r:number,p=43,a=1,s=1,t=1):Token=>[r,p,a,s,t]
const chord=()=>tok(3,0,0,0,0)
const bar=()=>tok(4,0,0,0,0)

test('dense beams never merge two adjacent staff lines into one',()=>{
  const w=400,h=240
  const image=new Uint8ClampedArray(w*h*4).fill(255)
  const ink=(x:number,y:number)=>{image[4*(y*w+x)+1]=0}
  for(const start of [24,135]){
    for(let l=0;l<5;l++)for(let x=20;x<380;x++)ink(x,start+l*10)
    for(let y=start;y<start+40;y++)for(let x=20;x<380;x+=15)for(let k=0;k<6;k++)ink(x+k,y)
  }
  for(let y=24;y<=175;++y)ink(20,y)
  const lines=staves(image,w,h)
  assert.equal(lines.length,2)
  const pairs=systems(lines,image,w)
  assert.equal(pairs.length,1)
  assert.ok(pairs[0].grand)
  assert.equal(pairs[0].bottom,175)
})

test('a chord shares one onset, bass notes carry over and accidentals change pitch',()=>{
  const song=notation([[tok(82),chord(),tok(82,41,5),chord(),tok(70,50,1,3),tok(82,39,2),bar()]],'notes',60)
  assert.deepEqual(song.notes.map(n=>[n.midi,n.at,n.tail]),[[48,0,2],[60,0,1],[63,0,1],[68,1,2]])
  assert.equal(song.notes[0].hint,'L')
  assert.throws(()=>notation([[tok(22),tok(31),bar()]],'blank',60),/谱线/)
})

test('grace notes lead into the next beat instead of pushing the measure late',()=>{
  const song=notation([[tok(82),tok(121,42),tok(121,41),tok(82,40),bar()]],'grace',60)
  assert.equal(song.notes[3].at,1)
  assert.ok(song.notes[1].at<song.notes[2].at && song.notes[2].at<1)
  assert.equal(song.notes[3].tail,2)
})

test('a continuing triplet rhythm is retained when confirmed by a simultaneous bass note',()=>{
  const triplets=[tok(149),chord(),tok(100,50,1,3),tok(149,41),tok(149,40),bar()]
  const next=[tok(118),chord(),tok(100,50,1,3),tok(118,41),tok(118,40),bar()]
  assert.equal(beats(149),1/6)
  const song=notation([triplets,next],'triplets',60)
  assert.ok(Math.abs(song.notes.at(-1)!.tail-1)<1e-6)
  assert.equal(next[0][0],118)
})

test('a solitary bar number between the clefs cannot duplicate a treble ottava on the bass',()=>{
  function crop({digit=true,upper=true,lower=false}={}){
    const row=new Uint8Array(1280*256).fill(255)
    const mark=(x:number,y:number,w:number,h:number)=>{
      for(let j=y;j<y+h;j++)row.fill(0,j*1280+x,j*1280+x+w)
    }
    for(const staff of [42,152])for(let i=0;i<5;i++)mark(20,staff+8*i,1090,1)
    if(digit)mark(44,109,6,9)
    if(upper)for(let x=210;x<451;x+=12)mark(x,23,6,1)
    if(lower)for(let x=80;x<700;x+=12)mark(x,127,6,1)
    return row
  }
  const marks=()=>[tok(22),chord(),tok(14,1,1,3),tok(282,1,1,3),
    tok(64,57,1,3),chord(),tok(64,50,1,3),chord(),tok(118,44),
    tok(282),tok(118,39),tok(118,36),tok(284),bar(),tok(64,57,1,3),bar()]
  const read=closeOttava(marks(),crop())
  assert.deepEqual(read.filter(t=>t[0]===282).map(t=>t[3]),[1])
  assert.deepEqual(notation([read],'',80).notes.filter(n=>n.hint==='L').map(n=>n.midi),[36,48,36])
  for(const uncertain of [crop({lower:true}),crop({digit:false}),crop({upper:false})]){
    assert.deepEqual(closeOttava(marks(),uncertain),marks())
  }
  const closed=[...marks(),tok(284,1,1,3)]
  assert.deepEqual(closeOttava([...closed],crop()),closed)
  const single=marks().slice(0,-2)
  assert.deepEqual(closeOttava([...single],crop()),single)
})

test('octave shift stops at the end of the printed dashed bracket',()=>{
  const row=new Uint8Array(256*1280).fill(255)
  row.fill(0,85*1280+20,85*1280+1220)
  for(let x=50;x<635;x+=12)row.fill(0,20*1280+x,20*1280+x+6)
  const tokens=[tok(282),tok(118,40),tok(118,39),tok(118,38),tok(118,31),tok(118,32),tok(118,33)]
  assert.deepEqual(closeOttava(tokens,row).map(t=>t[0]),[282,118,118,118,284,118,118,118])
  const song=notation([tokens],'8va',100)
  assert.equal(song.notes[2].midi,song.notes[3].midi)
})

test('audio onset and tone arrays recover chords and new attacks after silence',()=>{
  const frames=180
  const on=new Float32Array(frames*88),tone=new Float32Array(frames*88)
  for(const [k,f,end] of [[60,5,50],[64,5,43],[67,5,46],[60,90,128]]){
    on[f*88+k-21]=.83
    for(let i=f;i<end;i++)tone[i*88+k-21]=.75
  }
  const notes=transcribe(on,tone,2.1)
  assert.deepEqual(notes.map(n=>n.midi),[60,64,67,60])
  assert.equal(notes[0].at,notes[2].at)
  assert.ok(notes[3].at>notes[0].tail)
})

// A steady 440 Hz tone should produce the same features at the same global
// frame regardless of where the model's processing window starts.
test('piano log-mel frames keep pitch, gain, silence and chunk boundaries',()=>{
  const pcm=Float32Array.from({length:16000},(_,i)=>Math.sin(2*Math.PI*440*i/16000)*.5)
  const all=logMel(pcm,10,24)
  const part=logMel(pcm,15,20)
  assert.deepEqual(part,all.slice(229*5,229*10))
  const row=part.slice(0,229)
  const peak=row.indexOf(Math.max(...row))
  const [first,...weights]=mel[peak]
  const bins=first+weights.indexOf(Math.max(...weights))
  assert.ok(Math.abs(16000*bins/2048-440)<16)
  const soft=logMel(pcm,15,16,.5)
  assert.ok(Math.abs(row[peak]-soft[peak]-6.0206)<.005)
  assert.ok(logMel(new Float32Array(1024),0,6).every(v=>v===-100))
})

test('the piano recognizer aligns chords, separates repeated attacks and keeps their velocities',()=>{
  const series=()=>new Float32Array(100*88)
  const p:Prediction={onset:series(),offset:series(),frame:series(),velocity:series()}
  for(const [midi,a,b,v] of [[60,4,42,.53],[64,5,30,.64],[60,47,86,.36]]){
    const ix=(j:number)=>j*88+midi-21
    p.onset[ix(a)]=.95
    p.velocity[ix(a)]=v
    for(let i=a;i<b;i++)p.frame[ix(i)]=.99
    p.offset[ix(b)]=.86
  }
  const notes=pianoNotes(p,new Float32Array(16000))
  assert.deepEqual(notes.map(n=>n.midi),[60,64,60])
  assert.equal(notes[0].at,notes[1].at)
  assert.equal(notes[0].off,.42)
  assert.ok(notes[2].at>notes[0].off && notes[2].velocity<notes[0].velocity)
})

test('near-synchronous octave overtones are filtered only with supporting evidence',()=>{
  const c=(midi:number,velocity:number,at=.1)=>({midi,at,off:.8,tail:.8,strength:.94,confidence:.99,velocity})
  const pcm=(overtone:number)=>Float32Array.from({length:16000},(_,i)=>{
    const a=2*Math.PI*220*i/16000
    return .2*Math.cos(a)+.05*Math.cos(2*a)+overtone*Math.cos(8*a)
  })
  const notes=[c(57,.7),c(69,.6)]
  assert.deepEqual(groupAttacks(notes,pcm(0)).map(n=>n.midi),[57])
  assert.deepEqual(groupAttacks(notes,pcm(.05)).map(n=>n.midi),[57,69])
  assert.equal(groupAttacks([c(57,.7),c(69,.6,.128)],pcm(0)).length,2)
  assert.equal(groupAttacks([c(71,.8),c(83,.76)],pcm(0)).length,2)
})

test('the quick recognizer does not split a held tone at a weak extra onset',()=>{
  const on=new Float32Array(100*88),act=new Float32Array(on.length)
  const key=60-21
  on[5*88+key]=.94
  on[42*88+key]=.6
  for(let i=5;i<86;i++)act[i*88+key]=.71
  const notes=transcribe(on,act,1.2)
  assert.equal(notes.length,1)
  assert.ok(notes[0].off>.8)
})
