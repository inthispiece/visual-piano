// Compare two results written by tools/check-input.mjs. The offset selects
// the start of a clip in the reference score. Durations are in seconds.
import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'

const [reference,recording,offset='0',duration='Infinity']=process.argv.slice(2)
if(!recording) throw Error('Usage: node tools/compare-notes.mjs original.mid recording.mp4 [offset] [duration]')
const load=async name=>JSON.parse(await readFile('tmp/recognized/'+basename(name)+'.json','utf8'))
const a=await load(reference),b=await load(recording)
const start=Number(offset),end=start+Number(duration)
const rate=b.source==='PDF' && b.by!=='PDF 内嵌 MIDI'?b.bpm/a.bpm:1
const expected=a.notes.filter(n=>n.at>=start-.0001 && n.at<end-.0001)
const byKey=Array.from({length:128},()=>[])
for(const [i,n] of expected.entries())byKey[n.midi].push({i,t:n.at-start})

const cursor=new Uint32Array(128),pairs=[]
for(const [i,n] of b.notes.entries()){
  const t=n.at*rate, candidates=byKey[n.midi]
  while(candidates[cursor[n.midi]]?.t<t-.05)cursor[n.midi]++
  for(let j=cursor[n.midi];j<candidates.length && candidates[j].t<=t+.05;++j){
    pairs.push({a:candidates[j].i,b:i,dt:Math.abs(t-candidates[j].t)})
  }
}
const matched=new Set(),used=new Set(),errors=[]
for(const p of pairs.sort((x,y)=>x.dt-y.dt)){
  if(matched.has(p.a)||used.has(p.b))continue
  matched.add(p.a)
  used.add(p.b)
  errors.push(p.dt*1000)
}
const describe=n=>n.midi+' @ '+n.at.toFixed(3)+'s'
console.log({
  reference,recording,expected:expected.length,actual:b.notes.length,matched:matched.size,
  extra:b.notes.length-used.size,missed:expected.length-matched.size,
  maximumErrorMs:errors.at(-1),meanErrorMs:errors.length?errors.reduce((sum,v)=>sum+v,0)/errors.length:null,
  firstExtras:b.notes.filter((_,i)=>!used.has(i)).slice(0,10).map(describe),
  firstMisses:expected.filter((_,i)=>!matched.has(i)).slice(0,10).map(describe)
})
