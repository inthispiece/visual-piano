import {test} from 'node:test'
import assert from 'node:assert/strict'
import {aligned, combineKeyboard, detectKeyboard, KeyTracker, splitColors, type Marked} from '../src/input/keyboard'
import {keyOf, type Side} from '../src/music/score'

const width=940, height=160, step=16, left=54
const positions:number[]=[]
for(let m=21,w=0;m<=108;m++){
  const black=keyOf(m).black
  positions[m]=left+step*(w+(black?0:.5))
  if(!black)w++
}

function diagram(){
  const data=new Uint8ClampedArray(width*height*4)
  data.fill(235)
  for(let m=21;m<=108;m++)if(keyOf(m).black){
    const x=positions[m]
    for(let y=40;y<98;y++)data.fill(25,(y*width+x-4)*4,(y*width+x+4)*4)
  }
  return {data,width,height}
}

function strip(held:Array<[number,Side]>){
  const data=new Uint8ClampedArray(width*2*4)
  data.fill(25,0,width*4)
  data.fill(235,width*4)
  for(const [midi,side] of held){
    const x=positions[midi]+(keyOf(midi).black?0:width)
    data.set(side==='L'?[90,205,185,255]:[250,183,80,255],x*4)
  }
  return {data,width,height:2}
}

test('fit the 88-key diagram, including the short first octave, before reading colour',()=>{
  const diagram1=diagram(),k=detectKeyboard(diagram1)!
  assert.ok(k)
  assert.ok(Math.abs(k.left*width-left)<.1&&Math.abs(k.step*width-step)<.1)
  assert.ok(k.black*height>40&&k.black*height<98&&k.white*height>98)
  assert.ok(aligned(k,{...k,left:k.left+1/width}))
  assert.ok(!aligned(k,{...k,left:k.left+step/width}))
  assert.ok(!aligned(k,{...k,black:k.black+.04}))
  diagram1.data.fill(241)
  assert.equal(detectKeyboard(diagram1),null)
})

test('black and white keys, repeated attacks, a hand change with no blank frame and a final hold',()=>{
  const tracker=new KeyTracker(detectKeyboard(diagram())!)
  for(let i=0;i<4;i++){
    tracker.read(strip([[21+i,'L'],[108-i,'R']]),i*.1)
    tracker.read(strip([]),i*.1+.05)
  }
  tracker.read(strip([[60,'R']]),.4)
  tracker.read(strip([[60,'L']]),.45)
  const lights=tracker.finish(.55)
  assert.deepEqual(lights.map(n=>[n.midi,n.hint]),[
    [21,'L'],[108,'R'],[22,'L'],[107,'R'],[23,'L'],[106,'R'],[24,'L'],[105,'R'],[60,'R'],[60,'L']
  ])
  assert.ok(Math.abs(lights[8].off-.425)<1e-6)
  assert.equal(lights[9].at,lights[8].off)
  assert.equal(lights[9].off,.55)
  // Infer both colours from the data. Neither hue has a fixed meaning.
  assert.deepEqual(splitColors(lights.map(n=>({...n,hue:-n.hue}))).map(n=>n.hint),lights.map(n=>n.hint))
  assert.deepEqual(splitColors(lights.map(n=>({...n,hue:1.9}))),[])
  assert.deepEqual(splitColors(lights.map(n=>({...n,midi:60}))),[])
})

const events:Marked[]=Array.from({length:12},(_,i)=>({
  midi:50+i,at:i*.6,off:i*.6+.49,hue:i<6?1:2,hint:i<6?'L':'R'
}))
const strikes=events.map(({midi,at,off})=>({midi,at:at+.03,off:off+.03,tail:off+.3,velocity:.68}))

test('two-colour evidence can recover a missed first attack without deleting re-strikes or requantising the audio',()=>{
  const repeat={...strikes[0],at:.26}
  const ghost={...strikes[3],midi:80}
  const before=structuredClone(strikes)
  const mixed=combineKeyboard([...strikes.slice(1),repeat,ghost],events)!
  assert.equal(mixed.aligned,11)
  assert.equal(mixed.repeated,1)
  assert.ok(Math.abs(mixed.delta-.03)<1e-6)
  assert.equal(mixed.notes.length,13)
  assert.ok(Math.abs(mixed.notes[0].at-.03)<1e-6)
  assert.ok(mixed.notes[0].off<repeat.at)
  assert.equal(mixed.notes[1].at,repeat.at)
  assert.equal(mixed.notes[1].hint,'L')
  assert.equal(mixed.notes.at(-1)!.hint,'R')
  assert.equal(mixed.notes.at(-1)!.tail,strikes.at(-1)!.tail)
  assert.ok(!mixed.notes.some(n=>n.midi===80))
  assert.deepEqual(strikes,before)
})

test('weak or unrelated visual signals cannot replace the soundtrack transcription',()=>{
  assert.equal(combineKeyboard(strikes,events.slice(0,6)),null)
  assert.equal(combineKeyboard(strikes,events.map(n=>({...n,at:n.at+3}))),null)
  const audio=strikes.map((n,i)=>i<7?n:{...n,midi:n.midi+22})
  const mixed=combineKeyboard(audio,events)!
  assert.equal(mixed.notes.length,audio.length)
  assert.deepEqual(mixed.notes.map(n=>n.midi),audio.map(n=>n.midi))
  assert.equal(mixed.notes.filter(n=>n.hint).length,7)
})
