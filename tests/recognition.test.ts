import { test } from 'node:test'
import assert from 'node:assert/strict'
import { transcribe } from '../src/input/audio'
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
