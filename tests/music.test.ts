import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { type MidiEvent, writeMidi } from 'midi-file'
import { keyAt, arrange } from '../src/music/fingering'
import { score, type Note } from '../src/music/score'
import { waltz } from '../src/music/library'
import { fromMidi, toMidi } from '../src/input/midi'

const song=(notes:Note[])=>score({notes,title:'a',by:'b',bpm:120,source:'MIDI'})
const note=(midi:number,at:number,off:number,tail=off):Note=>({midi,at,off,tail,velocity:.72})
const file=(tracks:MidiEvent[][])=>Uint8Array.from(writeMidi({
  header:{numTracks:tracks.length,format:1,ticksPerBeat:480},tracks
},{running:true}))
const on=(noteNumber:number,deltaTime:number,channel=0):MidiEvent=>({type:'noteOn',channel,noteNumber,velocity:80,deltaTime})
const off=(noteNumber:number,deltaTime:number,channel=0):MidiEvent=>({type:'noteOff',channel,noteNumber,velocity:0,deltaTime})
const sustain=(deltaTime:number,value:number):MidiEvent=>({type:'controller',channel:0,controllerType:64,value,deltaTime})

test('tempo map governs other tracks, simultaneous notes and separate key/pedal release',()=>{
  const input=file([
    [{type:'setTempo',microsecondsPerBeat:500000,deltaTime:0},{type:'setTempo',microsecondsPerBeat:1000000,deltaTime:480}],
    [on(60,0),on(64,0),sustain(240,127),off(60,240),off(64,240),sustain(240,0)],
    [on(36,480,1),off(36,480,1)]
  ])
  const seq=fromMidi(input,'tempo')
  assert.deepEqual(seq.notes.map(n=>[n.midi,n.hint,n.at,n.off,n.tail]),[
    [60,'R',0,.5,1.5],[64,'R',0,1,1.5],[36,'L',.5,1.5,1.5]
  ])
  const plan=arrange(seq)
  assert.equal(keyAt(plan.byKey[39],.75),undefined)
  assert.ok(keyAt(plan.byKey[43],.75))
})

test('round trip preserves physical and sustained note lengths including overlapping pedal releases',()=>{
  const original=song([note(60,0,.35,1.5),note(64,0,.48,1.5),note(43,.2,.34,.97),
    note(67,.25,.4,1.25),note(68,.25,.6),note(72,.7,1.25),note(76,.8,1.5,2)])
  const copy=fromMidi(toMidi(original),'copy')
  assert.equal(original.notes.length,copy.notes.length)
  original.notes.forEach((a,i)=>{
    const b=copy.notes[i]
    assert.equal(a.midi,b.midi)
    for(const field of ['at','off','tail'] as const)assert.ok(Math.abs(a[field]-b[field])<=.001)
  })
})

test('piano programs are preferred, other melodic material is playable, percussion is excluded',()=>{
  const piano=[on(60,0),off(60,480)]
  const cello:MidiEvent[]=[{type:'programChange',channel:2,programNumber:42,deltaTime:0},on(48,0,2),off(48,480,2)]
  const drums=[on(81,0,9),off(81,480,9)]
  assert.deepEqual(fromMidi(file([piano,cello,drums]),'a').notes.map(n=>n.midi),[60])
  assert.deepEqual(fromMidi(file([cello,drums]),'b').notes.map(n=>n.midi),[48])
  assert.throws(()=>fromMidi(file([drums]),'c'),/鼓轨/)
})

test('duplicate pitches merge, fast repeats keep their own attacks, out-of-range notes are reported',()=>{
  const seq=song([note(60,0,.45),note(60,.005,.3),note(60,.20,.21),note(20,0,.3),note(109,0,.1)])
  assert.equal(seq.notes.length,2)
  assert.ok(seq.notices.length)
  assert.ok(seq.notes[0].off<seq.notes[1].at)
  const plan=arrange(seq)
  const first=plan.strikes[0]
  assert.equal(keyAt(plan.byKey[39],first.lift-.0001)?.n,first)
  assert.equal(keyAt(plan.byKey[39],.2)?.n,plan.strikes[1])
})

test('truncated tracks and malformed headers terminate cleanly',()=>{
  const valid=readFileSync('tests/fixtures/chords.mid')
  for(const n of [0,1,12,22,27,61,valid.length-1])assert.throws(()=>fromMidi(valid.subarray(0,n),'invalid'),/MIDI/)
  const corrupt=Uint8Array.from(valid)
  corrupt.fill(255,22,29)
  assert.throws(()=>fromMidi(corrupt,'invalid'),/MIDI/)
})

test('a sustained octave reserves the outside finger before playing the next note',()=>{
  const notes=[note(36,0,2),note(48,.25,2),note(55,.5,.75),note(64,1,1.25)]
  const plan=arrange(song(notes.map(n=>({...n,hint:n.midi<=48?'L':'R'}))))
  assert.equal(plan.unassigned+plan.shortened,0)
  assert.equal(plan.strikes[0].side,'L')
  assert.equal(plan.strikes[1].side,'L')
  assert.notEqual(plan.strikes[0].finger,plan.strikes[1].finger)
})

test('the original waltz has one finger per strike and round-trips to MIDI',()=>{
  const a=waltz()
  const b=fromMidi(toMidi(a),'waltz')
  assert.deepEqual(a.notes.map(n=>n.midi),b.notes.map(n=>n.midi))
  const plan=arrange(a)
  assert.equal(plan.shortened+plan.unassigned,0)
})

test('successive pedal-damped pitches keep their physical releases when more than six tails overlap',()=>{
  const line=Array.from({length:12},(_,i)=>note(36+i,i*.05,i*.05+.042,3))
  const repeats=line.map((n,i)=>note(n.midi,1.01+.075*i,1.069+.075*i))
  const input=song([...line,...repeats,note(49,.667,.71,1.81)])
  const restored=fromMidi(toMidi(input),'pedal')
  assert.equal(restored.notes.length,input.notes.length)
  input.notes.forEach((n,i)=>{
    const b=restored.notes[i]
    assert.equal(n.midi,b.midi)
    for(const key of ['at','off','tail'] as const)assert.ok(Math.abs(n[key]-b[key])<.0002)
  })
})

test('a transcription retains automatic hands, explicit preferences and its grouping on MIDI reload',()=>{
  const input=score({title:'Pickup',by:'',bpm:120,source:'MP4',notes:[
    note(74,0,.49),note(60,.072,.49),note(84,.072,.49),note(88,.072,.49),note(93,.072,.49),
    {...note(48,.8,.95),hint:'L'}, {...note(64,1,1.2),preferred:3}
  ]})
  const a=arrange(input)
  const copy=fromMidi(toMidi(input,1,a.strikes.map(n=>n.side)),'saved')
  const b=arrange(copy)
  assert.equal(copy.source,'MIDI')
  assert.equal(copy.timing,'transcribed')
  assert.deepEqual(b.strikes.map(n=>[n.hint,n.preferred,n.side,n.finger]),
    a.strikes.map(n=>[n.hint,n.preferred,n.side,n.finger]))
  assert.ok(b.strikes.slice(0,5).every(n=>n.group===0))
})

test('version one finger data still reads as a fixed hand and finger',()=>{
  const prefix=[0x7d,...Array.from('Pianora',c=>c.charCodeAt(0)),1]
  const mark=(midi:number,code:number):MidiEvent=>({
    type:'sequencerSpecific',data:[...prefix,0,midi,code],deltaTime:0
  })
  const input=file([[mark(52,13),on(52,0),mark(72,2),on(72,0),off(52,480),off(72,0)]])
  const restored=fromMidi(input,'first version')
  assert.deepEqual(restored.notes.map(n=>[n.hint,n.preferred]),[['L',5],['R',2]])
})
