import {test} from 'node:test'
import assert from 'node:assert/strict'
import {statSync} from 'node:fs'
import {layer,lightName,performanceOf,rateOf,releaseName,root,sampleName,stroke} from '../src/music/instrument'
import {stretch} from '../src/music/recording'
import {score} from '../src/music/score'

test('all 88 keys map to playable samples no more than one semitone away',()=>{
  const dynamics=[.1,.24,.34,.46,.54,.66,.82,.97]
  assert.deepEqual(dynamics.map(layer),[1,3,5,7,9,11,13,16])
  const names=new Set<string>(),light=new Set<string>()
  for(let midi=21;midi<=108;midi++){
    assert.ok(Math.abs(midi-root(midi))<=1)
    assert.ok(Math.abs(12*Math.log2(rateOf(midi,true)))<=1.2)
    assert.ok(Math.abs(12*Math.log2(rateOf(midi,false)))<=1.0001)
    for(const v of dynamics)names.add(sampleName(midi,v))
    light.add(lightName(midi))
  }
  assert.equal(names.size,240)
  assert.equal(light.size,30)
  for(const file of [...names,...light,releaseName])assert.ok(statSync('public/'+file).size>4096,file)
})

const track=()=>score({title:'Phrasing',source:'MIDI',by:'',bpm:120,
  notes:Array.from({length:12},(_,i)=>({
    at:i/4,midi:60+i*2,off:i/4+.228,tail:i/4+.228,velocity:.63
  }))
})

test('touch shapes flat and printed music deterministically without moving any attack or key lift',()=>{
  const s=track(),before=structuredClone(s)
  const a=performanceOf(s),b=performanceOf(s)
  assert.deepEqual(a,b)
  assert.deepEqual(s,before)
  assert.deepEqual(a.map(x=>x.note),s.notes)
  assert.ok(new Set(a.map(x=>x.v.toFixed(2))).size>=5)
  assert.ok(a[0].decay>stroke(s.notes[0]).decay)
  assert.equal(a.at(-1)!.decay,stroke(s.notes.at(-1)!).decay)
  s.notes[0].tail+=.3
  assert.ok(performanceOf(s).every(x=>x.decay===stroke(x.note).decay))
  s.notes.forEach((n,i)=>n.velocity=.22+.054*i)
  assert.deepEqual(performanceOf(s),s.notes.map(n=>stroke(n)))
  assert.ok(performanceOf({...s,source:'PDF'}).some(x=>x.v!==x.note.velocity))
})

test('pitch-preserving MP4 speed changes use the same splice for both channels and across export blocks',()=>{
  const sr=12000,hz=331
  for(const rate of [.5,.75,1.5]){
    const frames=sr*6,split=5*sr
    const data=Float32Array.from({length:Math.ceil(frames*rate)+sr},(_,i)=>.66*Math.sin(2*Math.PI*hz*i/sr))
    const right=data.map(x=>x*.5)
    const [a,b]=stretch([data,right],frames,rate,sr,0,0)
    const base=Math.floor(4*sr*rate)-Math.ceil(.02*sr)
    const [joined]=stretch([data.subarray(base),right.subarray(base)],frames-split,rate,sr,split,base)
    assert.deepEqual(joined,a.subarray(split))
    assert.ok(a.every((x,i)=>Number.isFinite(x)&&Math.abs(x*.5-b[i])<1e-6))
    let cycles=0
    for(let i=1;i<a.length;i++)if(a[i-1]<0&&a[i]>=0)cycles++
    assert.ok(Math.abs(cycles/6-hz)<1.5,`rate ${rate} shifted the pitch to ${cycles/6} Hz`)
  }
})
