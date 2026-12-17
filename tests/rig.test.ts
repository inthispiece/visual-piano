import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { Mesh, MeshStandardMaterial, PerspectiveCamera, Vector3 } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { keybed } from '../src/stage/keybed'
import { Preview } from '../src/stage/preview'
import { Rig, target } from '../src/stage/rig'
import { compose, shots, shutter } from '../src/stage/camera'
import { expression } from '../src/stage/performance'
import { arrange, lengths, type Plan, type Strike } from '../src/music/fingering'
import { etude, recital, waltz } from '../src/music/library'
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

// Measure the articulated surface, including the tip and the web seam.
function dimensions(name:string) {
  const {position,_loft}=(scene.getObjectByName(name) as Mesh).geometry.attributes
  const rings=new Map<number,Vector3[]>()
  for(let i=0;i<_loft.count;++i){
    const t=_loft.getX(i)
    if(!rings.has(t))rings.set(t,[])
    rings.get(t)!.push(new Vector3().fromBufferAttribute(position,i))
  }
  let last:Vector3|undefined,length=0,diameter=0,count=0
  for(const [t,points] of [...rings].sort((a,b)=>a[0]-b[0])){
    const centre=points.reduce((v,p)=>v.add(p),new Vector3()).divideScalar(points.length)
    if(last)length+=last.distanceTo(centre)
    if(t>.32 && t<.78){
      diameter+=points.reduce((sum,v)=>sum+v.distanceTo(centre)*2,0)/points.length
      count++
    }
    last=centre
  }
  return {length,diameter:diameter/count}
}

test('both articulated thumbs stay shorter and thicker than the index in wide grips',()=>{
  for(const [bass,span] of [[36,12],[37,12],[36,14],[39,14]]){
    const plan=planOf([
      {...note(bass,0),hint:'L',preferred:5},{...note(bass+span,0),hint:'L',preferred:1},
      {...note(bass+36,0),hint:'R',preferred:1},{...note(bass+36+span,0),hint:'R',preferred:5}
    ])
    assert.equal(plan.unassigned,0)
    for(const t of [0,.117,.241]){
      verifyPose(plan,t)
      for(const side of ['L','R']){
        assert.ok(plan.strikes.some(n=>n.side===side && n.finger===0 && n.lift>t))
        const thumb=dimensions('Digit'+side+0),index=dimensions('Digit'+side+1)
        assert.ok(thumb.length>.039 && thumb.length<index.length*.80,side+' thumb length '+thumb.length+' vs '+index.length)
        assert.ok(thumb.diameter>index.diameter*1.30 && thumb.diameter<index.diameter*1.54)
      }
    }
  }
})

test('a staggered two-hand landing keeps each actual key time and reaches the outer black key',()=>{
  for(const notes of [
    [note(36,.1),note(67,.129),note(72,.134),note(76,.138),note(79,.141)],
    [note(54,0),note(56,.002),note(59,.003),note(66,.005),note(29,.014)]
  ]){
    const plan=planOf(notes)
    assert.equal(plan.unassigned+plan.shortened,0)
    assert.equal(new Set(plan.strikes.map(n=>n.group)).size,1)
    assert.deepEqual(plan.strikes.map(n=>n.at),notes.map(n=>n.at))
    for(const strike of plan.strikes){
      assert.equal(strike.side,strike.midi<50?'L':'R')
      verifyPose(plan,strike.at)
    }
    verifyPose(plan,notes.at(-1)!.at+.082)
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
    const song=fromMidi(readFileSync('public/scores/'+title+'.mid'),title)
    const original=structuredClone(song.notes)
    const plan=arrange(song)
    assert.equal(plan.strikes.length,total)
    assert.equal(plan.unassigned,0)
    // The right-hand chord at 76.25s has four notes, followed by three
    // different keys without a gap. The original score and sound must be
    // exact. A finger leaving early to travel is reported, never hidden.
    assert.deepEqual(song.notes,original)
    const releases=plan.strikes.filter(n=>n.lift<n.off-.001)
    assert.equal(plan.shortened,releases.length)
    assert.ok(releases.length<=(title==='elise'?27:1))
    for(const [i,s] of plan.strikes.entries()){
      const n=original[i]
      assert.deepEqual([s.at,s.off,s.tail,s.midi,s.velocity,s.side],[n.at,n.off,n.tail,n.midi,n.velocity,n.hint])
      assert.ok(s.lift<=n.off+.000001 && n.off-s.lift<.15)
      verifyPose(plan,s.at+.001)
    }
    for(const n of releases){
      assert.ok(n.lift-n.at>.035)
      assert.ok(plan.strikes.some(next=>next.side===n.side && next.at>n.lift && next.at<n.lift+.158))
      verifyPose(plan,n.lift-.0001)
    }
    for(const hand of [plan.L,plan.R])for(const line of hand.fingers){
      for(let i=1;i<line.length;i++){
        const a=line[i-1],b=line[i]
        if(a.midi!==b.midi)assert.ok(b.at-a.lift>=.045)
      }
    }
  }
})

test('uncovered notes stay audible and visible below without depressing unattended keys',()=>{
  const plan=planOf(Array.from({length:13},(_,i)=>note(i+58,0)))
  assert.ok(plan.unassigned>=3)
  assert.equal(plan.song.notes.length,13)
  for(const t of [-.01,0,.08,.20,.269,.30]){
    const states=rig.pose(plan,t)
    for(const n of plan.strikes){
      if(n.finger>=0)continue
      const state=states[n.midi-21]
      assert.equal(state?.press??0,0)
      assert.equal(state?.down??false,false)
      assert.equal(state?.active??false,t>=n.at && t<n.lift)
      near(rig.keyObjects[n.midi-21].rotation.x,0)
    }
  }
  verifyPose(plan,.08)
})

test('on leaving a key the spring returns independently of the pedal and of the next attack',()=>{
  const plan=planOf([
    {...note(43,0,.24),tail:1.6,hint:'L',preferred:1},
    {...note(59,.55,.82),hint:'L',preferred:1},
    note(77,.12,.35),note(77,.407,.53)
  ])
  assert.equal(plan.unassigned,0)
  const [bass,high]=plan.strikes
  assert.equal(bass.midi,43)
  assert.ok(bass.tail>1.5)
  for(const n of [bass,high]){
    const key=rig.keyObjects[n.midi-21]
    const angle=(dt:number)=>{
      rig.pose(plan,n.lift+dt)
      scene.updateMatrixWorld(true)
      if(key.rotation.x>0)verifyContact(n)
      return key.rotation.x
    }
    const pressed=angle(-.001)
    assert.ok(pressed>.025)
    const returning=angle(.010)
    assert.ok(returning>0 && returning<pressed)
    near(angle(.01601),0)
    near(angle(.031),0)
  }
  verifyPose(plan,.60)
  near(rig.keyObjects[43-21].rotation.x,0)
  assert.ok(scene.getObjectByName('Pedal2')!.rotation.x>.08)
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
    [arrange(etude()),[.55,.97,4.23,6.82,10.51]],
    [arrange(fromMidi(readFileSync('tests/fixtures/chords.mid'),'Chords')),[4.7,5.4]],
    [planOf(keys.map((k,i)=>note(k.pitch,i*.36,i*.36+.30))),[.3,1.8,2.9]],
  ]
  const frequency=process.env.PIANORA_ALL_FRAMES==='60'?60:20
  for(const [plan,centres] of cases){
    const times=process.env.PIANORA_ALL_FRAMES
      ?Array.from({length:Math.floor(plan.song.length*frequency)},(_,i)=>i/frequency)
      :centres.flatMap(t=>Array.from({length:21},(_,i)=>t+(i-10)*.01))
    for(const t of times){
      const state=rig.pose(plan,t)
      scene.updateMatrixWorld(true)
      for(const key of state)if(key && key.press>0){
        assert.ok(key.n.finger>=0)
        verifyContact(key.n)
      }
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
        assert.ok(length<1.16*lengths[index],id+' overextended at '+t+' s')
        assert.ok(tip)
        for(const other of tips)assert.ok(tip.distanceTo(other)>.0105,id+' crowded another fingertip at '+t+' s')
        tips.push(tip)
      }
    }
  }
})

test('the deformed fingers move continuously through fast passages and thumb turns',()=>{
  const probes=['L','R'].flatMap(side=>[0,1,2,3,4].flatMap(d=>{
    const id=side+(d+1)
    const {position:p,_loft:loft}=(scene.getObjectByName('Digit'+side+d) as Mesh).geometry.attributes
    const sections=Array.from({length:loft.count},(_,i)=>loft.getX(i))
    return [0,.885].map(start=>{
      const row=Math.min(...sections.filter(z=>z>=start))
      const indices=sections.flatMap((z,i)=>z===row?[i]:[])
      const v=new Vector3()
      return {id,tip:start>0,center:()=>{
        const c=new Vector3()
        for(const i of indices)c.add(v.fromBufferAttribute(p,i))
        return c.divideScalar(indices.length)
      }}
    })
  }))
  const scale=[60,62,64,65,67,69,71,72,74,76,77,79,81,83,84]
  const phrase=scale.concat(scale.slice(0,-1).reverse())
  const run=planOf(phrase.flatMap((n,i)=>(['L','R'] as const).map(hint=>({
    ...note(n-(hint==='L'?24:0),i*.082,(i+1)*.082),hint
  }))))
  const legato=planOf(phrase.map((n,i)=>({...note(n,i*.091,(i+1.14)*.091),hint:'R'})))
  const classic=arrange(recital(0,readFileSync('public/scores/elise.mid')))
  const intervals:[Plan,number,number,number,number][]=[
    [classic,27,29,1.05,1.95],[classic,35,38,1.05,1.95],[classic,64,66,1.05,1.95],
    [run,0,2.38,1.16,2.52],[legato,0,2.69,1.16,2.74]
  ]
  const hz=120
  for(const [plan,start,end,rootLimit,tipLimit] of intervals){
    let prev:Vector3[]|undefined
    for(let i=0;i<=(end-start)*hz;i++){
      const t=start+i/hz
      verifyPose(plan,t)
      const now=probes.map(p=>p.center())
      if(prev)for(const [k,point] of now.entries()){
        const probe=probes[k],speed=point.distanceTo(prev[k])*hz
        assert.ok(speed<(probe.tip?tipLimit:rootLimit),
          probe.id+(probe.tip?' tip':' root')+' at '+t+' s, '+speed+' m/s')
      }
      prev=now
    }
  }
  // A single-frame skip along a repeated note can hide between uniform
  // samples. Inspect the same material points on both sides of the reset.
  for(const n of classic.strikes.filter(n=>n.at>93.7 && n.at<94.6)){
    const t=n.at-n.attack
    rig.pose(classic,t-.00001)
    const before=probes.map(p=>p.center())
    rig.pose(classic,t+.00001)
    probes.forEach((p,i)=>assert.ok(p.center().distanceTo(before[i])<.00012,'jump at '+t))
  }
})

test('opposing thumbs and passing fingers clear the shafts, including between key onsets',()=>{
  // Estimate the core of each phalanx with cross sections of the actual
  // moving, asymmetric Blender mesh. Non-matching rows matter, for example
  // one thumb tip against the other thumb's proximal joint.
  const digits=['L','R'].flatMap(side=>[0,1,2,3,4].map(finger=>{
    const name=side+(finger+1)
    const {position,_loft}= (scene.getObjectByName('Digit'+side+finger) as Mesh).geometry.attributes
    const sections=new Map<number,number[]>()
    for(let i=0;i<_loft.count;i++){
      const f=_loft.getX(i)
      if(!sections.has(f))sections.set(f,[])
      sections.get(f)!.push(i)
    }
    const rows=[.17,.27,.36,.44,.54,.62,.70,.79,.86,.918,.955].map(t=>{
      const [f,ix]=[...sections].reduce((a,b)=>Math.abs(a[0]-t)<Math.abs(b[0]-t)?a:b)
      const radius=Math.min(...ix.map(i=>Math.hypot(_loft.getY(i),_loft.getZ(i))))*.82
      const center=new Vector3(),v=new Vector3()
      return {f,center,radius,update(){
        center.setScalar(0)
        for(const i of ix)center.add(v.fromBufferAttribute(position,i))
        center.divideScalar(ix.length)
      }}
    })
    return {name,side,rows}
  }))
  const repeated=planOf(Array.from({length:12},(_,i)=>({...note(64,i*.088,(i+1)*.088),hint:'R'})))
  const takes:[Plan,number,number][]=[
    [arrange(recital(0,readFileSync('public/scores/elise.mid'))),63,65.41],
    [arrange(etude()),.1,.96],[arrange(etude()),3.74,5.51],[repeated,0,1.02]
  ]
  for(const [plan,start,end] of takes)for(let j=0;j<=(end-start)*120;j++){
    const t=start+j/120
    rig.pose(plan,t,true)
    for(const {rows} of digits)for(const section of rows)section.update()
    for(let i=0;i<10;i++)for(let k=i+1;k<10;k++){
      const a=digits[i],b=digits[k]
      if(a.rows[5].center.distanceToSquared(b.rows[5].center)>.012)continue
      for(const u of a.rows)for(const v of b.rows){
        if(a.side===b.side && Math.max(u.f,v.f)<.285)continue
        if(u.center.distanceToSquared(v.center)<(u.radius+v.radius)**2)
          assert.fail(a.name+' at '+u.f+' through '+b.name+' at '+v.f+' / '+t+' s')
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
    recital(1,readFileSync('public/scores/prelude.mid')),waltz(),etude()]){
    const plan=arrange(song)
    const cuts=shots(plan)
    assert.ok(cuts.length>=(song.length<20?4:5))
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

test('a wide keyboard close-up leaves the sleeves intact and the hidden head out of frame',()=>{
  const plan=arrange(score({title:'span',by:'',source:'MIDI',bpm:120,
    notes:[note(21,0,2),note(108,0,2)]}))
  const p=new Vector3()
  try{
    for(const artist of [0,1]){
      rig.look(artist)
      rig.pose(plan,.21,true)
      for(const aspect of [16/9,1.42,2.15]){
        const camera=new PerspectiveCamera(29,aspect,.018,35)
        compose(camera,plan,.21,1)
        camera.updateMatrixWorld(true)
        for(const name of artist?['SleeveL','SleeveR','Collar']:['CapL','CapR']){
          const mesh=scene.getObjectByName(name) as Mesh
          mesh.updateWorldMatrix(true,false)
          const positions=mesh.geometry.getAttribute('position')
          for(let i=0;i<positions.count;i++){
            p.fromBufferAttribute(positions,i).applyMatrix4(mesh.matrixWorld).project(camera)
            assert.ok(p.z>-1,name+' intersects the near plane')
            if(name==='Collar')assert.ok(p.y< -1,'collar visible without the head')
          }
        }
      }
    }
  }finally{rig.look(0)}
})

test('playback preserves finger topology and restores every mesh before the next pose or export',async()=>{
  const {scene:stage}=await new GLTFLoader().parseAsync(Uint8Array.from(gunzipSync(file)).buffer,'')
  const preview=new Preview(),cam=new PerspectiveCamera(29,16/9,.012,35)
  const plan=arrange(etude())
  const player=new Rig(stage)
  const update=keybed(player.keyObjects)
  await preview.prepare(stage)
  const parts:Mesh[]=[]
  stage.traverse(o=>{if(o instanceof Mesh)parts.push(o)})
  for(const t of [.57,.6,.8,.57]){
    player.pose(plan,t)
    update()
    compose(cam,plan,t,1)
    const original=parts.map(m=>({mesh:m,idx:m.geometry.index,casts:m.castShadow,mask:m.layers.mask}))
    preview.begin(cam)
    try{
      const changed=original.filter(({mesh,idx})=>mesh.geometry.index!==idx)
      assert.ok(changed.length>0)
      for(const {mesh,idx} of changed){
        assert.doesNotMatch(mesh.name,/^(Palm|Digit|Nail|Face|Key_|Ivory keys|Ebony keys)/)
        assert.ok(mesh.geometry.index!.count<idx!.count)
      }
    }finally{preview.end()}
    for(const {mesh,idx,casts,mask} of original){
      assert.equal(mesh.geometry.index,idx)
      assert.equal(mesh.castShadow,casts)
      assert.equal(mesh.layers.mask,mask)
    }
  }
})

test('preview and video batches reproduce all 88 Blender key pivots and normals',async()=>{
  const loaded=await new GLTFLoader().parseAsync(Uint8Array.from(gunzipSync(file)).buffer,'')
  const objects=new Rig(loaded.scene).keyObjects
  const refresh=keybed(objects)
  const xyz=new Vector3(),expected=new Vector3()
  for(const step of [0,1,2,3,0]){
    objects.forEach((obj,i)=>{obj.rotation.x=step?(step+i)%4*.012:0})
    refresh()
    loaded.scene.updateMatrixWorld(true)
    for(const name of ['Ivory','Ebony']){
      const row=loaded.scene.getObjectByName(name+' keys') as Mesh
      const group=objects.filter(o=>(o.material as MeshStandardMaterial).name===name)
      assert.equal(group.length,name==='Ebony'?36:52)
      for(const key of ['position','normal']){
        const merged=row.geometry.getAttribute(key)
        let index=0,maxError=0
        for(const obj of group){
          assert.ok(!obj.visible)
          const attr=obj.geometry.getAttribute(key)
          for(let i=0;i<attr.count;i++){
            expected.fromBufferAttribute(attr,i)
            xyz.fromBufferAttribute(merged,index++)
            if(key==='position'){
              expected.applyMatrix4(obj.matrixWorld)
              xyz.applyMatrix4(row.matrixWorld)
            }else{
              expected.transformDirection(obj.matrixWorld)
              xyz.transformDirection(row.matrixWorld)
            }
            maxError=Math.max(maxError,xyz.distanceTo(expected))
          }
        }
        assert.equal(merged.count,index)
        assert.ok(maxError<.000001,name+' '+key+' had error '+maxError)
      }
    }
  }
})
