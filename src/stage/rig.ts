import { BufferAttribute, DynamicDrawUsage, Mesh, Object3D, Vector3 as V } from 'three'
import { bases, insetFor, keyAt, keyMotion, lengths, sides, sign, spread, wrists, type Palm, type Plan, type Strike } from '../music/fingering'
import { clamp, keyOf, keys, smooth, upper, type Side } from '../music/score'

import { normals } from './normals'
import { HandSurface } from './palm'
import { expression, Portrait } from './performance'

const UP = new V(0,1,0)
const X = new V(1,0,0)
const vec = (x:number,y:number,z:number) => new V(x,y,z)
const at = (s:Strike)=>s.at
type Curve = (t:number, out:V)=>V
const cubic=(a:V,b:V,c:V,d:V):Curve=>(t,out)=>{
  const r=1-t
  return out.copy(a).multiplyScalar(r*r*r).addScaledVector(b,3*r*r*t)
    .addScaledVector(c,3*r*t*t).addScaledVector(d,t*t*t)
}

function requireObject(root:Object3D,name:string){
  const obj=root.getObjectByName(name)
  if(!obj) throw new Error('三维资源缺少 '+name)
  return obj
}

// Blender authored the cross sections, including fingertip pads and nail beds.
// Bending each section in a local frame avoids seams between rigid phalanges.
export class Loft {
  readonly surface: Mesh
  private pos: BufferAttribute
  private rows:{t:number,points:number[],ref:V,up:V,point:V}[]=[]
  private uv:BufferAttribute
  constructor(root:Object3D,name:string){
    const obj=requireObject(root,name) as Mesh
    this.surface=obj
    obj.frustumCulled=false
    this.pos=obj.geometry.attributes.position as BufferAttribute
    this.uv=obj.geometry.attributes._loft as BufferAttribute
    if(!this.uv) throw new Error('手部模型缺少形变参数')
    this.pos.setUsage(DynamicDrawUsage)
    const grouped=new Map<number,number[]>()
    for(let i=0;i<this.pos.count;++i){
      const t=this.uv.getX(i)
      if(!grouped.has(t)) grouped.set(t,[])
      grouped.get(t)!.push(i)
    }
    for(const [t,points] of [...grouped].sort(([a],[b])=>a-b)){
      this.rows.push({t,points,ref:new V(),up:new V(),point:new V()})
    }
  }

  bend(path:Curve,ref:V=X,pad?:V,normal=UP,follow?:V){
    const v=new V(), tangent=new V(), temp=new V(), near=new V()
    let min=Infinity
    const data=this.pos.array,source=this.uv.array
    for(const {t,points,ref:lateral,up,point} of this.rows){
      path(t,point)
      tangent.copy(path(Math.min(1,t+.0007),temp))
        .sub(path(Math.max(0,t-.0007),v)).normalize()
      lateral.copy(ref).addScaledVector(tangent,-ref.dot(tangent)).normalize()
      up.crossVectors(lateral,tangent).normalize()
      if(follow) point.addScaledVector(follow,smooth(t/.7))
      for(let k=0;k<points.length;k++){
        const i=3*points[k],u=source[i+1],w=source[i+2]
        const x=point.x+lateral.x*u+up.x*w
        const y=point.y+lateral.y*u+up.y*w
        const z=point.z+lateral.z*u+up.z*w
        data[i]=x
        data[i+1]=y
        data[i+2]=z
        if(pad && t>.69){
          const depth=x*normal.x+y*normal.y+z*normal.z
          if(depth<min){min=depth;near.set(x,y,z)}
        }
      }
    }
    // Pin the lowest point of the distal skin, not a bone centre, to the
    // rotating plane of the key. Nails inherit exactly the same displacement.
    if(pad) {
      near.subVectors(pad,near)
      for(const {t,points} of this.rows){
        const delta=v.copy(near).multiplyScalar(smooth(t/.69))
        for(let k=0;k<points.length;k++){
          const i=points[k]*3
          data[i]+=delta.x; data[i+1]+=delta.y; data[i+2]+=delta.z
        }
      }
    }
    this.pos.needsUpdate=true
    // The palm will update the proximal ring of the fingers and arms
    // before taking their normals, once per frame.
    if(!pad && !this.surface.name.startsWith('Arm'))normals(this.surface.geometry)
    return near
  }

}

export function target(midi:number, finger:number, depression:number,depth?:number) {
  const key=keyOf(midi)
  const inset=depth??insetFor(midi,finger)
  const r=key.pivot-(key.front+inset), a=key.angle*depression
  return vec(key.x,key.top-r*Math.sin(a),-key.pivot+r*Math.cos(a))
}

function interpolateDigit(events:Strike[],t:number,rest:V,idx:number){
  const tip=(n:Strike)=>target(n.midi,idx,keyMotion(n,t),n.inset)
  const i=upper(events,t,at)
  const before=events[i-1], after=events[i]
  if(before && t<=before.lift){
    return {point:tip(before),locked:true,n:before,amount:1,slack:0}
  }
  const approach=after?after.at-t:Infinity
  const since=before?t-before.lift:Infinity
  const n=approach<since?after:before
  const distance=Math.min(since-Math.min(.024,before?.release??0),approach-(after?.attack??0))
  if(n && distance<=0) return {point:tip(n),locked:true,n,amount:1,slack:0}
  // Allow the palm to carry resting fingers across the keyboard. Short
  // transitions interpolate the two sounding keys directly in an arc.
  let point=rest.clone(), amount=0
  if(before && after && after.at-before.lift<.24){
    const release=Math.min(.024,before.release)
    const q=clamp((since-release)/Math.max(.0001,after.at-before.lift-release-after.attack))
    point=tip(before).lerp(tip(after),smooth(q))
    point.y+=Math.sin(q*Math.PI)*(.011+.018*clamp(Math.abs(before.x-after.x)*10))
    amount=1
  } else if(n){
    amount=smooth(1-(Math.min(approach,since)-.024)/.106)
    const end=tip(n)
    point.lerp(end,amount)
    point.y+=Math.sin(amount*Math.PI)*.007
  }
  return {point,locked:false,n,amount,slack:smooth(distance/.082)}
}

function fingerCurve(base:V,end:V,digit:number):Curve{
  // Solve for a single flexion parameter over three phalanges. The MCP
  // rotates the whole finger, PIP and DIP curl by different amounts. Their
  // combined reach stays matched to the current target even in a leap.
  const thumb=digit===0, delta=end.clone().sub(base)
  const forward=delta.clone().setY(0)
  const span=forward.length(),chord=delta.length()
  if(span<.00001)forward.set(0,0,-1)
  else forward.divideScalar(span)
  const a=thumb?.32:.439,b=thumb?.31:.272,c=1-a-b
  const ratio=clamp(chord/lengths[digit],thumb?.85:.685,1)
  const second=thumb?.38:.624
  let lo=thumb?.19:.47,hi=thumb?1.14:1.97
  for(let i=0;i<9;i++){
    const q=(lo+hi)*.5
    const r=Math.hypot(a+b*Math.cos(second*q)+c*Math.cos(q),b*Math.sin(second*q)+c*Math.sin(q))
    if(r>ratio)lo=q
    else hi=q
  }
  const incline=Math.atan2(-delta.y,span)
  const bend=Math.max(.085,Math.min((lo+hi)*.5,(incline+.475)*2.23,(1.82-incline)*1.66))
  const x=a+b*Math.cos(second*bend)+c*Math.cos(bend)
  const y=b*Math.sin(second*bend)+c*Math.sin(bend)
  const root=incline-Math.atan2(y,x),len=chord/Math.hypot(x,y)
  const shaft=(angle:number)=>forward.clone().multiplyScalar(Math.cos(angle)*len).setY(-Math.sin(angle)*len)
  const first=shaft(root),middle=shaft(root+second*bend),endJoint=shaft(root+bend)
  // When passing the thumb under a longer finger, keep its distal pad
  // over the target instead of rolling it sideways onto the next key.
  const steering=endJoint.clone()
  steering.x*=thumb?.28:.52
  steering.y=Math.min(steering.y,-(thumb?.070:.067))
  const correction=steering.clone().sub(endJoint).multiplyScalar(c/(a+b))
  first.sub(correction)
  middle.sub(correction)
  const d1=middle.clone().sub(first),d2=steering.sub(middle)
  // Rounded skin over the joint breaks, with a straight nail bed.
  const turn=(x:number,r:number)=>x< -r?0:x>r?x:(x+r)*(x+r)/ (4*r)
  return (t,out)=>out.copy(base).addScaledVector(first,t)
    .addScaledVector(d1,turn(t-a,.107)).addScaledVector(d2,turn(t-a-b,.085))
}

function armCurve(shoulder:V,wrist:V,s:number,alongHand:V) {
  const upper=.276,forearm=.248
  const axis=wrist.clone().sub(shoulder)
  const distance=axis.length()
  axis.normalize()
  const d=Math.min(upper+forearm-.0001,distance)
  const along=(upper*upper-forearm*forearm+d*d)/(2*d)
  const offset=Math.sqrt(Math.max(0,upper*upper-along*along))
  const pole=vec(s*.41,-1,.48)
  pole.addScaledVector(axis,-pole.dot(axis)).normalize()
  const elbow=shoulder.clone().lerp(wrist,along/d).addScaledVector(pole,offset)
  const cap=shoulder.clone().add(vec(-s*.015,.042,.001))
  const b=shoulder.clone().lerp(elbow,.28)
  const c=shoulder.clone().lerp(elbow,.91)
  const e=elbow.clone().lerp(wrist,.104)
  const f=wrist.clone().addScaledVector(alongHand,-.066)
  const mid=c.clone().lerp(e,.5).lerp(elbow,.17)
  const part1=cubic(cap,b,c,mid)
  const part2=cubic(mid,e,f,wrist)
  const path:Curve=(t,v)=>t<.5?part1(t*2,v):part2(t*2-1,v)
  return path
}

class Hand {
  private arm:Loft
  private palm:HandSurface
  private fingers:Loft[]
  private nails:Loft[]
  private sleeves:Loft[]
  private bracelet?:Loft
  private cuffs:Loft[]
  readonly side:Side
  constructor(root:Object3D,side:Side){
    this.side=side
    const part=(base:string)=>new Loft(root,base+side)
    this.arm=part('Arm')
    if(side==='L')this.bracelet=part('Bracelet')
    this.fingers=[0,1,2,3,4].map(i=>new Loft(root,'Digit'+side+i))
    this.nails=[0,1,2,3,4].map(i=>new Loft(root,'Nail'+side+i))
    this.sleeves=['Sleeve','Band','Cuff'].map(part)
    this.cuffs=['Cap','Binding'].map(part)
    this.palm=new HandSurface(requireObject(root,'Palm'+side) as Mesh,this.arm,this.fingers)
  }

  move(plan:Plan,t:number,pose:Palm,shoulder:V,suit:boolean,divider:number,stroke:number) {
    const s=sign(this.side)
    const {x,rise,depth}=pose
    const forward=clamp((x-shoulder.x)*1.2,-.43,.43)
    // Rotate about the hand's long axis towards the loading finger. A
    // small anticipatory opening follows the next strike in the same hand.
    const tension=plan[this.side].fingers.map(line=>{
      let drive=0
      const start=upper(line,t-.43,at)
      for(let j=start;j<line.length && line[j].at<t+.34;j++){
        const n=line[j],d=t-n.at
        drive+=n.velocity*Math.exp(-(((d+.03)/.133)**2))
      }
      return Math.tanh(drive)
    })
    const torque=tension[0]+.6*tension[1]-.5*tension[3]-tension[4]
    const roll=s*(.045*torque-.028+.027*Math.sin(3.4*t+s))
    const across=vec(Math.cos(forward),roll,Math.sin(forward)).normalize()
    const along=vec(Math.sin(forward),0,-Math.cos(forward))
    const center=vec(x,.785+rise+.14*depth-.0019*stroke,.033-depth)
    const wrist=center.clone().addScaledVector(along,-.077)
    wrist.y-=.004+.0071*stroke
    wrist.y+=.0028*Math.sin(2.22*t+s*1.7)
    wrist.x+=s*.0018*stroke
    const arm=armCurve(shoulder,wrist,s,along)
    this.arm.bend(arm,across)
    for(const part of suit?this.sleeves:this.cuffs)part.bend(arm,across)
    if(!suit)this.bracelet?.bend(arm,across)
    const targets=this.fingers.map((_,i)=>{
      const coupled=(tension[i-1]??0)+(tension[i+1]??0)
      const rest=center.clone().addScaledVector(across,s*spread[i]*(.824+.084*pose.weight))
        .addScaledVector(along,[.038,.061,.068,.061,.050][i]-.003*coupled)
      const lift=-.002*coupled-.0026*tension[i]+.0015*Math.sin(3.7*t+i*.38+s*1.2)
      rest.y=Math.max(.751+(rest.z<-.043?.011:0),.752+[.002,.005,.005,.004,.002][i]+.67*rise+depth*.27+lift)
      return interpolateDigit(plan[this.side].fingers[i],t,rest,i)
    })
    // A fingertip's permitted lateral range narrows continuously as it
    // approaches a note. Allocate space to its neighbours before contact
    // so that a locked finger never has to push them aside in one frame.
    const min=[s*divider-.005],max=[s*divider-.005],gap=[0]
    for(const digit of targets){
      const center=s*digit.point.x, radius=digit.slack*.16
      min.push(center-radius)
      max.push(center+radius)
      gap.push(.0154)
    }
    for(let i=0;i<5;++i)for(let j=i+1;j<=5;++j){
      const room=clamp((max[j]-min[i])/(j-i),.002,.0154)
      for(let k=i+1;k<=j;++k)gap[k]=Math.min(gap[k],room)
    }
    for(let i=4;i>0;--i)max[i]=Math.min(max[i],max[i+1]-gap[i+1])
    let base=min[0]
    for(let j=0;j<5;++j){
      const digit=targets[j], v=digit.point
      const k=j+1
      if(digit.locked){base=s*v.x;continue}
      const prev=v.x
      base=clamp(s*v.x,Math.max(min[k],base+gap[k]),max[k])
      v.x=s*base
      const free=smooth(digit.slack*2.8)
      const displace=clamp(Math.abs(v.x-prev)*35)
      const pull=free*smooth((.013-Math.min(gap[k],gap[k+1]??1))/.008)
      v.y+=.009*displace+pull*(.011+.006*(j%2)+(s>0?.004:0))
      // Tuck the free thumb back while the longer index passes above it.
      // Fan the unused middle fingers fore/aft when a thumb passes underneath.
      v.z+=pull*[.034,-.021,.003,.018,.029][j]
      if(v.z<-.046 && digit.amount<.95)v.y=Math.max(v.y,.76)
    }
    for(let i=0;i<5;i++){
      const {point,n}=targets[i]
      const start=center.clone().addScaledVector(across,s*bases[i])
        .addScaledVector(along,[-.016,-.007,-.004,-.007,-.010][i])
      if(i===0){
        start.y-=.014
        start.addScaledVector(across,s*.004)
        start.addScaledVector(along,-.009)
      }
      const path=fingerCurve(start,point,i)
      const angle=n?keyOf(n.midi).angle*keyMotion(n,t):0
      const normal=vec(0,Math.cos(angle),Math.sin(angle))
      const yaw=clamp((point.x-start.x)*7.4,-.72,.72)
      const reference=across.clone().addScaledVector(along,-yaw).normalize()
      const delta=this.fingers[i].bend(path,reference,point,normal)
      this.nails[i].bend(path,reference,undefined,UP,delta)
    }
    this.palm.move(wrist,across,along,center)
  }
}

export class Rig {
  readonly keyObjects:Mesh[]
  readonly pelvis:Object3D
  readonly head:Object3D
  private readonly pedal:Object3D
  private readonly hands:Hand[]
  private readonly chest:Object3D
  private readonly groups:Record<string,Object3D>={}
  private suit=false
  private artists:Portrait[]
  private artist=0
  private ankle:Object3D
  constructor(root:Object3D){
    const obj=(name:string)=>requireObject(root,name)
    this.keyObjects=keys.map(key=>obj('Key_'+key.pitch) as Mesh)
    this.pelvis=obj('Pelvis')
    this.head=obj('Head')
    this.chest=obj('Chest')
    this.pedal=obj('Pedal2')
    this.hands=sides.map(side=>new Hand(root,side))
    this.ankle=obj('AnkleR')
    this.artists=[0,1,2].map(i=>new Portrait(obj('Actor'+i)))
    for(const name of ['Tux','Tailoring','Adornments','Trouser','Skirts','Gown','CapSleeves']) this.groups[name]=obj(name)
    this.look(0)
  }

  addPortrait(index:number,source:Object3D){
    const slot=this.artists[index].actor
    if(!source?.children.length || slot.children.length!==0 || source.name!==slot.name)
      throw new Error('人物模型与舞台版本不匹配。')
    slot.add(...source.children.slice())
    this.artists[index]=new Portrait(slot)
  }

  look(index:number){
    this.suit=index===1
    this.artist=index
    this.artists.forEach((a,i)=>a.actor.visible=i===index)
    const visible=this.suit?['Tux','Tailoring','Trouser']:['Adornments','Skirts','Gown','CapSleeves']
    for(const [name,obj] of Object.entries(this.groups)) obj.visible=visible.includes(name)
  }

  pose(plan:Plan,t:number) {
    const w=wrists(plan,t)
    const left=w.L.x,right=w.R.x
    const reach=clamp(Math.max(Math.abs(left),Math.abs(right))-.36,0,.24)
    const motion=expression(plan,t,this.artist)
    const shift=clamp((left+right)*.135+(right+left)*reach*.34+motion.bias,-.169,.169)
    this.pelvis.rotation.set(-motion.incline-reach*.31,-shift*.68,-shift*1.51+motion.roll*.29,'ZXY')
    this.chest.position.y=-.56+motion.lift
    this.head.rotation.set(motion.pitch,motion.yaw+shift*.89,motion.roll+shift*.37,'YXZ')
    this.artists[this.artist].pose(this.head,motion)
    this.chest.updateWorldMatrix(true,false)
    // Let the inside fingers retract when the palms converge, moving the
    // dividing line toward whoever is idle so locked notes never shift.
    const claimed=(side:Side)=>{
      const lines=plan[side].fingers
      let edge=side==='L'?-1:1
      for(const line of lines) {
        const i=upper(line,t,at)
        for(let j=Math.max(0,i-1);j<Math.min(line.length,i+1);++j){
          const n=line[j]
          const distance=Math.max(0,n.at-t-n.attack,t-n.lift-Math.min(.024,n.release))
          if(distance>=.1)continue
          const allowance=.42*smooth(distance/.1)
          edge=side==='L'?Math.max(edge,n.x-allowance):Math.min(edge,n.x+allowance)
        }
      }
      return edge
    }
    const lo=claimed('L')+.009, hi=claimed('R')-.009
    const divider=lo>hi?(lo+hi)*.5:clamp((left+right)*.5,lo,hi)
    for(const hand of this.hands){
      const side=hand.side
      const shoulder=vec(sign(side)*(this.suit?.17:.156),1.034-motion[side]*.003,.426).applyMatrix4(this.chest.matrixWorld)
      hand.move(plan,t,w[side],shoulder,this.suit,divider,motion[side])
    }
    let pedal=0
    const start=upper(plan.strikes,t-12,at)
    for(let i=start;i<plan.strikes.length && plan.strikes[i].at<=t;i++){
      const n=plan.strikes[i]
      if(n.tail>n.off+.04 && t<n.tail) pedal=Math.max(pedal,smooth((t-n.at)/.1)*smooth((n.tail-t)/.052))
    }
    this.pedal.rotation.x=.104*pedal
    // The ball of the foot follows the pedal over its ~16 mm travel.
    // The local X angle in glTF has the same sign as in Blender.
    this.ankle.rotation.x=.49-pedal*.098
    this.ankle.position.y=.057-.0018*pedal
    return this.keyObjects.map((key,i)=>{
      const state=keyAt(plan.byKey[i],t)
      key.rotation.x=keys[i].angle*(state?.press??0)
      return state
    })
  }
}
