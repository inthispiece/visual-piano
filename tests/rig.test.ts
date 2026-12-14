import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { Mesh, MeshStandardMaterial, PerspectiveCamera, Vector3 } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { Rig, target } from '../src/stage/rig'
import { compose, shots, shutter } from '../src/stage/camera'
import { expression } from '../src/stage/performance'
import { arrange, lengths, type Plan, type Strike } from '../src/music/fingering'
import { recital, waltz } from '../src/music/library'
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

// Regression windows cover a hand exchange on adjacent black/white keys,
// repeated keys, and leaps out of a held black-key octave. Inspect the real
// skin mesh between onsets as well as at the bottom of the keystroke.
test('moving fingers clear neighbouring keys during handovers and large jumps',()=>{
  const fingers=['L','R'].flatMap(side=>[0,1,2,3,4].map(index=>{
    const digit=scene.getObjectByName('Digit'+side+index) as Mesh
    const {position,_loft}=digit.geometry.attributes
    const groups=new Map<number,number[]>()
    for(let i=0;i<position.count;++i){
      const t=_loft.getX(i)
      if(!groups.has(t))groups.set(t,[])
      groups.get(t)!.push(i)
    }
    const rows=[...groups].sort(([a],[b])=>a-b)
    return {digit,position,rows,index,id:side+index}
  }))
  const point=new Vector3(),center=new Vector3(),previous=new Vector3()
  const cases:[Plan,number[]][]=[
    [arrange(fromMidi(readFileSync('public/scores/elise.mid'),'Elise')),[64.1,65.2,119.1,120.2]],
    [arrange(fromMidi(readFileSync('public/scores/prelude.mid'),'Bach')),[109.95,111.95,132.75]],
    [arrange(waltz()),[2.8,20.1]],
    [arrange(fromMidi(readFileSync('tests/fixtures/chords.mid'),'Chords')),[4.7,5.4]],
    [planOf(keys.map((k,i)=>note(k.pitch,i*.36,i*.36+.30))),[.3,1.8,2.9]],
  ]
  for(const [plan,centres] of cases){
    const times=process.env.PIANORA_ALL_FRAMES
      ?Array.from({length:Math.floor(plan.song.length*20)},(_,i)=>i/20)
      :centres.flatMap(t=>Array.from({length:21},(_,i)=>t+(i-10)*.01))
    for(const t of times){
      const state=rig.pose(plan,t)
      scene.updateMatrixWorld(true)
      const tips:Vector3[]=[]
      for(const {digit,position,rows,index,id} of fingers){
        let length=0,tip:Vector3|undefined
        for(const [fraction,indices] of rows){
          center.setScalar(0)
          for(const i of indices){
            point.fromBufferAttribute(position,i).applyMatrix4(digit.matrixWorld)
            center.add(point)
            const {x,y,z}=point
            if(y>.753 || z>0 || z<-.161 || Math.abs(x)>.611)continue
            const nearest=Math.round((x+.61)*71.22)
            for(let k=Math.max(0,nearest-3);k<Math.min(nearest+4,88);k++){
              const key=keys[k]
              if(z>-key.front || Math.abs(x-key.x)>(key.black?.00495:.0113))continue
              if(!key.black && z<-.047 && [keys[k-1],keys[k+1]].some(b=>b?.black && Math.abs(b.x-x)<.0063))continue
              const height=key.top-(key.pivot+z)*Math.tan(rig.keyObjects[k].rotation.x)
              if(height-y>.0005)assert.fail(id+' penetrated key '+key.pitch+' at '+t+' s')
            }
          }
          center.divideScalar(indices.length)
          if(indices!==rows[0][1])length+=center.distanceTo(previous)
          previous.copy(center)
          if(!tip && fraction>.885)tip=center.clone()
        }
        if(state.some(s=>s?.down && s.n.side+s.n.finger===id)){
          assert.ok(length<1.42*lengths[index],id+' overextended at '+t+' s')
        }
        assert.ok(tip)
        for(const other of tips)assert.ok(tip.distanceTo(other)>.0105,id+' crowded another fingertip at '+t+' s')
        tips.push(tip)
      }
    }
  }
})

test('the six welded rings per palm share every position and normal without cracks',()=>{
  const plan=arrange(waltz())
  const xyz=(m:Mesh,i:number)=>{
    const {position:p,normal:n}=m.geometry.attributes
    return [p.getX(i),p.getY(i),p.getZ(i),n.getX(i),n.getY(i),n.getZ(i)].join(',')
  }
  for(const t of [0,2.82,11,25.1,31.4]){
    rig.pose(plan,t)
    for(const s of ['L','R']){
      const palm=scene.getObjectByName('Palm'+s) as Mesh
      const links=palm.geometry.attributes._link
      let total=0
      for(let k=0;k<=5;k++){
        const part=scene.getObjectByName(k?'Digit'+s+(k-1):'Arm'+s) as Mesh
        const points=new Set(Array.from({length:part.geometry.attributes.position.count},(_,i)=>xyz(part,i)))
        for(let i=0;i<links.count;i++)if(links.getX(i)===k+1){
          assert.ok(points.delete(xyz(palm,i)),s+' seam '+k+' at '+t)
          total++
        }
      }
      assert.equal(total,172)
    }
  }
})

test('scrubbing through a blink or changing artist preserves the same pose and non-emissive keys',()=>{
  const plan=arrange(recital(0,readFileSync('public/scores/elise.mid')))
  const sample=(t:number)=>{
    rig.pose(plan,t)
    scene.updateMatrixWorld(true)
    const capture=[...rig.head.matrixWorld.elements,...rig.pelvis.matrixWorld.elements]
    for(const name of ['Face0','Liner0','DigitR2','PalmL','ArmR','Arch0']){
      const v=(scene.getObjectByName(name) as Mesh).geometry.attributes.position
      for(const value of v.array)capture.push(value)
    }
    return Float32Array.from(capture)
  }
  rig.look(0)
  const start=sample(.51)
  const shut=sample(1.844)
  assert.ok(expression(plan,1.844,0).blink>.995)
  assert.ok(expression(plan,.51,0).blink<.25)
  assert.notDeepEqual(start,shut)
  for(const artist of [1,2,0]){
    rig.look(artist)
    rig.pose(plan,36.19)
    for(const key of rig.keyObjects){
      const material=key.material as MeshStandardMaterial
      assert.equal(material.emissive.getHex(),0)
      assert.ok(['Ivory','Ebony'].includes(material.name))
    }
  }
  assert.ok(Buffer.from(sample(.51).buffer).equals(Buffer.from(start.buffer)))
  assert.ok(Buffer.from(sample(1.844).buffer).equals(Buffer.from(shut.buffer)))
})

test('automatic cuts are repeatable and keyboard cameras keep the playing fingers in frame',()=>{
  for(const song of [recital(0,readFileSync('public/scores/elise.mid')),
    recital(1,readFileSync('public/scores/prelude.mid')),waltz()]){
    const plan=arrange(song)
    const cuts=shots(plan)
    assert.ok(cuts.length>=5)
    assert.deepEqual(shots(arrange(song)),cuts)
    for(let i=1;i<cuts.length;i++){
      assert.ok(cuts[i].at-cuts[i-1].at>3.2)
      assert.notEqual(cuts[i].angle,cuts[i-1].angle)
    }
    for(const aspect of [16/9,1.42,2.15]){
      const cam=new PerspectiveCamera(29,aspect,.018,35)
      for(const view of [1,2,4])for(const n of plan.strikes){
        const frame=compose(cam,plan,n.at,view)
        if(!frame.detail)continue
        cam.updateMatrixWorld(true)
        const p=target(n.midi,n.finger,1,n.inset).project(cam)
        assert.ok(Math.max(Math.abs(p.x),Math.abs(p.y))<.955 && Math.abs(p.z)<1,
          song.title+' '+frame.mode+' misses '+n.midi+' at '+n.at)
      }
    }
  }
})

test('fine rendering keeps a centred contact sample and never mixes camera cuts',()=>{
  const plan=arrange(recital(0,readFileSync('public/scores/elise.mid')))
  const cuts=shots(plan)
  for(const {at} of cuts.slice(1)){
    for(const eps of [-.0001,0,.0001]){
      const t=at+eps
      const samples=shutter(plan,t,4,1/24,0,plan.song.length)
      assert.equal(samples.length,5)
      assert.deepEqual(samples.at(-1),{time:t,x:0,y:0,index:4})
      assert.ok(samples.every(v=>eps<0?v.time<at:v.time>=at))
    }
  }
})
