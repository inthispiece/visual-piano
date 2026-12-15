import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { arrange, fingerConflict, sign, wrists, type Plan } from '../src/music/fingering'
import { score, type Note, type Side } from '../src/music/score'
import { etude, recital } from '../src/music/library'
import { rollChords } from '../src/music/roll'
import { fromMidi, toMidi } from '../src/input/midi'

const notes=(midi:number[],step=.085,hint:Side|undefined='R',duration=1):Note[]=>
  midi.map((m,i)=>({midi:m,at:i*step,off:(i+duration)*step,tail:(i+duration+.35)*step,velocity:.73,hint}))
const prepare=(notes:Note[])=>arrange(score({title:'Run',by:'',bpm:150,notes,source:'MIDI'}))
const degree=(steps:number[],low=60)=>Array.from({length:2*steps.length+1},
  (_,i)=>low+steps[i%steps.length]+12*Math.floor(i/steps.length))
const arch=(a:number[])=>a.concat(a.slice(0,-1).reverse())
const major=[0,2,4,5,7,9,11]
const fingers=(p:Plan,side:Side)=>p.strikes.filter(n=>n.side===side).map(n=>n.finger+1).join('')
function rapidSteps(plan:Plan){
  let total=0
  for(const side of ['L','R'] as const){
    const line=plan.strikes.filter(n=>n.side===side && n.finger>=0)
    for(let i=1;i<line.length;i++){
      const a=line[i-1],b=line[i]
      if(a.group===b.group || a.group===line[i-2]?.group || b.group===line[i+1]?.group ||
        a.midi===b.midi || b.at-a.at>.242)continue
      assert.notEqual(a.finger,b.finger,`${side} repeated finger ${b.finger+1} on ${a.midi} and ${b.midi} at ${b.at}s`)
      if(a.finger && b.finger)assert.ok((b.x-a.x)*sign(side)*(b.finger-a.finger)>0,'crossed two long fingers')
      total++
    }
  }
  return total
}

test('two-octave legato runs use a thumb turn, retain overlap and reverse on the outside finger',()=>{
  const keys=arch(degree(major))
  const right='12312341231234543213214321321'
  const left='54321321432132123123412312345'
  for(const legato of [.35,1,1.14]){
    const plan=prepare([...notes(keys,.091,'R',legato),...notes(keys.map(n=>n-24),.091,'L',legato)])
    assert.equal(plan.unassigned+plan.shortened,0)
    assert.equal(fingers(plan,'R'),right)
    assert.equal(fingers(plan,'L'),left)
    assert.equal(rapidSteps(plan),56)
    let old=wrists(plan,0)
    for(let i=1;i<240*plan.song.length;i++){
      const next=wrists(plan,i/240)
      for(const side of ['L','R'] as const){
        const {x,rise,depth}=next[side],a=old[side]
        const velocity=Math.hypot(x-a.x,rise-a.rise,depth-a.depth)*240
        assert.ok(velocity<.62,'wrist snapped during scale at '+i/240)
      }
      old=next
    }
  }
  const automatic=prepare(notes(keys).map(({hint,...n})=>n))
  assert.equal(fingers(automatic,'R'),right)
  assert.equal(fingers(automatic,'L'),'')
})

test('parallel major and harmonic minor scales in all twelve keys work in both directions',()=>{
  for(const mode of [major,[0,2,3,5,7,8,11]]){
    for(let tonic=60;tonic<72;tonic++){
      const pitches=arch(degree(mode,tonic))
      const p=prepare([...notes(pitches,.107,'R',1.05),...notes(pitches.map(n=>n-24),.107,'L',1.05)])
      assert.equal(p.unassigned+p.shortened,0)
      assert.equal(rapidSteps(p),56)
      for(const side of ['L','R'] as const){
        const series=fingers(p,side)
        assert.equal(series,Array.from(series).reverse().join(''))
      }
      if(tonic===65)assert.equal(fingers(p,'R').slice(0,8),'12341231')
      if(tonic===71)assert.equal(fingers(p,'L').slice(0,8),'43214321')
    }
  }
})

test('fast parallel octaves stay in two voices even with staggered onsets on one MIDI track',()=>{
  const patterns=[
    arch([...major,12]),
    [5,2,3,2,-1,-5,-4,-5,-9,-8,-9],
    Array.from({length:13},(_,i)=>i)
  ]
  for(const pattern of patterns)for(const delay of [0,.007,.013])for(let root=42;root<=67;root++){
    const line=pattern.flatMap((step,i)=>[0,12].map((octave,h)=>{
      const at=.091*i
      return {midi:root+step+octave,at:at+(i%2===h?delay:0),off:at+.088,tail:at+.108,velocity:.71}
    }))
    const p=prepare(line)
    assert.equal(p.unassigned,0)
    for(const side of ['L','R'] as const){
      const voice=p.strikes.filter(n=>n.side===side)
      assert.equal(voice.length,pattern.length)
      for(const [i,n] of voice.entries()){
        const input=line[2*i+(side==='R'?1:0)]
        assert.equal(n.midi,input.midi)
        assert.equal(n.at,input.at)
        if(i)assert.notEqual(n.finger,voice[i-1].finger)
      }
    }
  }
})

test('chromatic turns, fast repeated notes, trills and arpeggios have separate solutions',()=>{
  const chrom=prepare(notes(arch(degree(Array.from({length:12},(_,i)=>i)))))
  assert.equal(rapidSteps(chrom),48)
  assert.equal(fingers(chrom,'R').slice(0,12),'131312313131')
  const repeated=prepare(notes(Array(12).fill(64),.088))
  assert.equal(fingers(repeated,'R'),'321321321321')
  assert.equal(repeated.shortened,0)
  for(let i=0;i<12;i+=3){
    const [middle,index,thumb]=repeated.strikes.slice(i,i+3)
    assert.ok(middle.inset!>index.inset!+.010 && index.inset!>thumb.inset!+.013)
    assert.ok(thumb.inset!>.007 && middle.inset!<.042)
  }
  const trill=prepare(notes(Array.from({length:20},(_,i)=>i%2?66:64),.067))
  assert.equal(rapidSteps(trill),19)
  assert.equal(new Set(trill.strikes.map(n=>n.finger)).size,2)
  const broken=prepare(notes(arch(degree([0,4,7])),.11))
  assert.equal(fingers(broken,'R'),'1231235321321')
  assert.equal(rapidSteps(broken),12)
})

test('the fast single-note passages in the two demonstration performances do not reuse adjacent fingers',()=>{
  const original=recital(0,readFileSync('public/scores/elise.mid'))
  const p=arrange(original)
  assert.ok(rapidSteps(p)>=495)
  const wide=p.strikes.filter(n=>n.side==='R' && Math.abs(n.at-78.75)<.001)
  assert.deepEqual(wide.map(n=>n.midi),[68,74,77])
  assert.equal(wide[0].finger,0,'the free thumb should cover the bottom of the wide chord')
  const study=etude()
  assert.ok(study.notes.every(n=>n.preferred===undefined))
  const q=arrange(study)
  assert.equal(q.shortened+q.unassigned,0)
  assert.ok(rapidSteps(q)>=150)
  for(const plan of [p,q])for(const hand of [plan.L,plan.R])for(const line of hand.fingers){
    for(let i=1;i<line.length;i++){
      const a=line[i-1],b=line[i]
      if(a.midi!==b.midi)assert.ok(b.at-a.lift>=.045,`missing flight before ${b.at}`)
      else if(b.at-a.lift<.083)assert.equal(a.inset,b.inset,'jump along a repeated key')
    }
  }
})

test('a spread chord in an audio transcription is split across both hands without quantising its lead-in',()=>{
  for(const [lead,landing,side] of [[74,[60,84,88,93],'L'],[61,[42,46,50,75],'R']] as const){
    const group=[lead,...landing].map((midi,i)=>({
      midi,at:i?.072:0,off:.49,tail:.63,velocity:.74
    }))
    const plan=arrange(score({title:'Spread chord',source:'MP4',by:'',bpm:96,notes:group}))
    assert.equal(plan.strikes[0].side,side)
    assert.equal(plan.strikes[0].finger,0)
    assert.equal(plan.unassigned+plan.shortened,0)
    assert.deepEqual(plan.strikes.map(n=>n.at),[0,.072,.072,.072,.072])
  }
})

test('a sustained upper voice can ring out during the leap back to the bass',()=>{
  const line=([60,67,72,48] as const).map((midi,i)=>({
    midi,at:[0,.13,.28,.9][i],off:i===3?1.24:1.08,tail:1.32,velocity:.64,hint:'L' as const
  }))
  const input=score({title:'Pedal',source:'MP4',by:'',bpm:96,notes:line})
  const plan=arrange(input)
  const high=plan.strikes[2]
  assert.equal(plan.unassigned,0)
  assert.equal(high.side,'L')
  assert.ok(high.lift<.75 && high.lift>.45)
  assert.deepEqual([high.off,high.tail],[1.08,1.32])
})

test('manual finger preferences survive MIDI export and cannot displace a held finger',()=>{
  const line=notes([60,62,64,65,67],.125)
  line[1].preferred=3
  const edited=prepare(line)
  assert.equal(edited.strikes[1].finger,2)
  assert.equal(edited.strikes.filter(fingerConflict).length,0)
  const left=notes([36,43,48],.25,'L')
  left[0].preferred=5
  left[1].preferred=2
  const both=prepare([...line,...left]).song
  const restored=fromMidi(toMidi(both),'edited')
  const prefs=(seq:Note[])=>seq.map(n=>[n.midi,n.hint,n.preferred])
  assert.deepEqual(prefs(restored.notes),prefs(both.notes))
  const chord=notes([60,62,64,65,67],0).map((n,i)=>({...n,at:0,off:.5,tail:.61,preferred:i===2?1 as const:undefined}))
  const busy=prepare(chord)
  assert.equal(busy.unassigned+busy.shortened,0)
  assert.equal(fingers(busy,'R'),'12345')
  assert.deepEqual(busy.strikes.filter(fingerConflict).map(n=>n.midi),[64])
})

const played=(midi:number,at:number,duration=.072):Note=>({
  midi,at,off:at+duration,tail:at+duration,velocity:.75
})

test('a held treble chord leaves a whole hand free for the following unlabelled scale',()=>{
  const chord=[60,64,67,69,72].map((k,i)=>played(k,i*.002,1.54))
  const descent=[58,57,55,53,52,50,48,46,45,43,41].map((k,i)=>played(k,.19+i*.085,.09))
  const plan=prepare([...chord,...descent])
  assert.equal(plan.unassigned+plan.shortened,0)
  assert.equal(fingers(plan,'R'),'12345')
  assert.equal(rapidSteps(plan),descent.length-1)
  assert.ok(plan.strikes.slice(5).every(n=>n.side==='L'))
})

test('the idle treble hand is not borrowed for a bass chord just before a high re-entry',()=>{
  const bass=[48,45,43,40,36,40,43].map((k,i)=>played(k,i*.088))
  const plan=prepare([...bass,played(35,.356),played(72,.55),played(84,.554),
    played(45,.612),played(74,.69),played(86,.691)])
  assert.equal(plan.unassigned+plan.shortened,0)
  for(const n of plan.strikes)assert.equal(n.side,n.midi>=72?'R':'L')
  for(let i=1;i<120;i++){
    const a=wrists(plan,(i-1)/120),b=wrists(plan,i/120)
    for(const side of ['L','R'] as const)assert.ok(Math.abs(a[side].x-b[side].x)<.01)
  }
})

test('only impossible printed chords can be rolled and all original pitches and tails survive',()=>{
  const phrase=(keys:number[])=>score({source:'PDF',title:'Tenth',bpm:96,by:'',
    notes:[played(60,.25),...keys.map(k=>played(k,.75,.7))]})
  const playable=phrase([38,50,62,65,71])
  assert.equal(rollChords(playable),playable)
  const wide=phrase([31,50,74,77,81])
  for(const source of ['MP4','MIDI'] as const){
    const input={...wide,source}
    assert.equal(rollChords(input),input)
  }
  const embedded={...wide,timing:'played' as const}
  assert.equal(rollChords(embedded),embedded)
  const rolled=rollChords(wide)
  const bass=rolled.notes[1]
  assert.equal(wide.notes[1].at,.75)
  assert.ok(bass.at<.75&&bass.at>=.644&&bass.off<.75)
  assert.deepEqual(rolled.notes.map(n=>[n.midi,n.tail]),wide.notes.map(n=>[n.midi,n.tail]))
  assert.equal(arrange(rolled).unassigned,0)
  assert.equal(rolled.notices.length,1)
})

test('a held bass does not force a series of thumb jumps in a quick printed phrase',()=>{
  for(const hand of ['L','R'] as const){
    const scale=hand==='L'?[36,48,50,52,53,55,57]:[84,72,70,68,67,65,63]
    const line=scale.map((m,i)=>({...played(m,i*.1875,i?.174:1.4),hint:hand}))
    const input=score({title:'Two voices',source:'PDF',notes:line,by:'',bpm:80})
    const plan=arrange(input)
    assert.equal(plan.unassigned,0)
    assert.equal(plan.strikes[0].tail,1.4)
    assert.equal(plan.strikes[0].off,1.4)
    assert.equal(rapidSteps(plan),6)
  }
})

test('a leap from a ringing chord into a fast descent leads with a long finger',()=>{
  const chord=[63,67,70,75].map(m=>({...played(m,0,1.07),hint:'R' as const}))
  const line=[91,89,88,86,84,83,81].map((m,i)=>({...played(m,1.125+.09375*i,.084),hint:'R' as const}))
  const plan=arrange(score({title:'Turn',source:'PDF',notes:[...chord,...line],by:'',bpm:80}))
  assert.equal(plan.unassigned,0)
  assert.ok(plan.strikes[4].finger>=3)
  assert.ok(plan.strikes[5].finger<plan.strikes[4].finger)
  assert.equal(rapidSteps(plan),6)
  assert.deepEqual(plan.strikes.slice(0,4).map(n=>n.tail),chord.map(n=>n.tail))
})

test('rapid changes of staff should leave room for both palms, including repeated chords',()=>{
  const line=[[34,41,46],[34,41,46],[50,57,62],[50,57,62],[67,74,79],[67,74,79],[82,89,94],[82,89,94]]
    .flatMap((pitches,i)=>pitches.map(m=>({...played(m,i*.375,.34),hint:(i&2?'R':'L') as Side})))
  const plan=arrange(score({title:'Antiphon',source:'PDF',notes:line,by:'',bpm:80}))
  assert.equal(plan.unassigned,0)
  assert.deepEqual(plan.strikes.map(n=>n.at),line.map(n=>n.at))
  for(let i=0;i<3*120;i++){
    const {L,R}=wrists(plan,i/120)
    assert.ok(R.x-L.x>.085,'crossed at '+i/120)
  }
})

test('two-colour hand labels remain distinct even when a melody is played in the other register',()=>{
  const line=[55,59,62,67,71,72,76,74,71,69].map((m,i)=>({
    ...played(m,.15*i,.102),hint:(i<6?'L':'R') as Side
  }))
  const plan=arrange(score({title:'Passing the line',source:'MP4',notes:line,by:'',bpm:120}))
  assert.equal(plan.unassigned,0)
  assert.deepEqual(plan.strikes.map(n=>n.side),line.map(n=>n.hint))
  assert.equal(rapidSteps(plan),8)
})
