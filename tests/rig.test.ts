import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { Mesh, Vector3 } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { Rig } from '../src/stage/rig'
import { arrange, type Plan, type Strike } from '../src/music/fingering'
import { keys, score, type Note } from '../src/music/score'
import { fromMidi } from '../src/input/midi'

const file=readFileSync('public/stage/concert.glb.gz')
const scene=(await new GLTFLoader().parseAsync(Uint8Array.from(gunzipSync(file)).buffer,'')).scene
const rig=new Rig(scene)
const near=(a:number,b:number,eps=0.000005)=>assert.ok(Math.abs(a-b)<eps,`${a} is not within ${eps} of ${b}`)
const note=(midi:number,at:number,off=at+.27):Note=>({midi,at,off,tail:off,velocity:.72})
const planOf=(notes:Note[])=>arrange(score({title:'test',by:'',bpm:120,source:'MIDI',notes}))

// Independent of the positioning formula. Transform each vertex of the actual
// deformed Blender fingertip back into the actual pressed key's local frame.
function verifyContact(strike:Strike) {
  const key=rig.keyObjects[strike.midi-21]
  const digit=scene.getObjectByName('Digit'+strike.side+strike.finger) as Mesh
  const {position,_loft}=digit.geometry.attributes
  const inverse=key.matrixWorld.clone().invert().multiply(digit.matrixWorld)
  const v=new Vector3(),lowest=new Vector3(0,Infinity,0)
  let nearest=Infinity
  for(let i=0;i<position.count;++i) {
    if(_loft.getX(i)<.69)continue
    v.fromBufferAttribute(position,i).applyMatrix4(inverse)
    if(v.y<lowest.y)lowest.copy(v)
    nearest=Math.min(nearest,Math.hypot(v.x,v.y))
  }
  near(lowest.y,0)
  // Multiple vertices can share the minimum height after Float32 rounding.
  near(nearest,0)
  const distance=key.geometry.boundingBox!.max.z-lowest.z
  assert.ok(distance>.007&&distance<.042,`outside top of key ${strike.midi} at ${strike.at}s (${distance})`)
}

function verifyPose(plan:Plan,time:number) {
  const states=rig.pose(plan,time)
  scene.updateMatrixWorld(true)
  const active=new Set<string>()
  for(const s of plan.strikes) {
    if(s.at>time || s.lift<time || s.finger<0) continue
    const id=s.side+s.finger
    assert.ok(!active.has(id),`simultaneous assignment ${id} at ${time}`)
    active.add(id)
    const state=states[s.midi-21]
    assert.equal(state?.n,s,`key assignment ${s.midi} at ${time}`)
    assert.ok(state.press>.83)
    assert.ok(rig.keyObjects[s.midi-21].rotation.x>.025)
    verifyContact(s)
  }
  for(const [i,state] of states.entries()){
    if(!state) near(rig.keyObjects[i].rotation.x,0)
  }
}

test('Blender has exactly 88 hinged keys from A0 to C8 and ten articulated fingertips',()=>{
  assert.equal(rig.keyObjects.length,88)
  assert.equal(keys.filter(k=>k.black).length,36)
  for(const [i,key] of rig.keyObjects.entries()){
    const entry=keys[i]
    assert.equal(key.name,'Key_'+(i+21))
    assert.equal(entry.pitch,21+i)
    assert.equal(entry.black,[1,3,6,8,10].includes(entry.pitch%12))
    if(i>0)assert.ok(entry.x>keys[i-1].x)
    near(key.position.x,entry.x)
    near(key.position.y,entry.top)
    near(key.position.z,-entry.pivot)
    key.geometry.computeBoundingBox()
    near(key.geometry.boundingBox!.max.y,0)
  }
  for(const side of ['L','R'])for(let j=0;j<5;++j)for(const name of ['Nail','Digit']){
    const geo=(scene.getObjectByName(name+side+j) as Mesh).geometry
    assert.ok(geo.attributes._loft.count>=100)
  }
})

test('all 88 fingertip contacts stay on the correct black or white key, on attack and while held',()=>{
  const plan=planOf(keys.map((k,i)=>note(k.pitch,.375*i)))
  assert.equal(plan.unassigned,0)
  for(const s of plan.strikes) {
    verifyPose(plan,s.at)
    verifyPose(plan,s.at+.15)
  }
})

test('MIDI chords and chromatic changes retain accurate contacts for all costumes',()=>{
  const plan=planOf([[36,43,48,60,63,66,70],[45,52,57,61,64,69,76],[22,29,34,99,106],[41,44,47,50,53,62,65,69,72,76]]
    .flatMap((chord,i)=>chord.map(m=>note(m,i*.7))))
  assert.equal(plan.unassigned,0)
  for(const variant of [0,1,2]){
    rig.look(variant)
    for(const t of [0,.78,1.43,2.25,.09]) verifyPose(plan,t)
  }
})

test('both included classical MIDI files have one real finger per note',()=>{
  for(const [title,total] of [['elise',905],['prelude',549]] as const){
    const plan=arrange(fromMidi(readFileSync('public/scores/'+title+'.mid'),title))
    assert.equal(plan.strikes.length,total)
    assert.equal(plan.unassigned,0)
    assert.equal(plan.shortened,0)
    for(const s of plan.strikes) verifyPose(plan,s.at+.001)
  }
})

test('unplayable clusters are reported and all notes still have key motion',()=>{
  const plan=planOf(Array.from({length:13},(_,i)=>note(i+58,0)))
  assert.ok(plan.unassigned>=3)
  assert.equal(rig.pose(plan,.08).filter(Boolean).length,13)
  verifyPose(plan,.08)
})
