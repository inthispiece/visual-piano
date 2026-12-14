import { BufferAttribute, DynamicDrawUsage, Mesh, Object3D, Vector3 as V } from 'three'
import { bases, insetFor, keyAt, keyMotion, lengths, sides, sign, spread, wrists, type Palm, type Plan, type Strike } from '../music/fingering'
import { clamp, keyOf, keys, smooth, upper, type Side } from '../music/score'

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
    for(const {t,points,ref:lateral,up,point} of this.rows){
      path(t,point)
      tangent.copy(path(Math.min(1,t+.0007),temp))
        .sub(path(Math.max(0,t-.0007),v)).normalize()
      lateral.copy(ref).addScaledVector(tangent,-ref.dot(tangent)).normalize()
      up.crossVectors(lateral,tangent).normalize()
      if(follow) point.addScaledVector(follow,smooth(t/.7))
      for(const i of points) {
        v.copy(point).addScaledVector(lateral,this.uv.getY(i)).addScaledVector(up,this.uv.getZ(i))
        this.pos.setXYZ(i,v.x,v.y,v.z)
        if(pad && t>.69){
          const depth=v.dot(normal)
          if(depth<min){ min=depth;near.copy(v) }
        }
      }
    }
    // Pin the lowest point of the distal skin, not a bone centre, to the
    // rotating plane of the key. Nails inherit exactly the same displacement.
    if(pad) {
      near.subVectors(pad,near)
      for(const {t,points} of this.rows){
        const delta=v.copy(near).multiplyScalar(smooth(t/.69))
        for(const i of points) this.pos.setXYZ(i,this.pos.getX(i)+delta.x,this.pos.getY(i)+delta.y,this.pos.getZ(i)+delta.z)
      }
    }
    this.pos.needsUpdate=true
    this.surface.geometry.computeVertexNormals()
    return near
  }

  // Stitch the two identically sampled 32-point wrist rings in the animated
  // mesh. Blender can reorder the vertices on export, so match rest offsets.
  join(next:Loft){
    const links=this.rows.at(-1)!.points.map(i=>{
      const j=next.rows[0].points.find(k=>
        Math.abs(this.uv.getY(i)-next.uv.getY(k))<1e-6 &&
        Math.abs(this.uv.getZ(i)-next.uv.getZ(k))<1e-6)
      if(j===undefined)throw new Error('手腕网格不匹配')
      return [i,j]
    })
    const a=this.surface.geometry.getAttribute('normal')
    const b=next.surface.geometry.getAttribute('normal')
    const v=new V()
    return ()=>{
      for(const [i,j] of links){
        next.pos.setXYZ(j,this.pos.getX(i),this.pos.getY(i),this.pos.getZ(i))
        v.set(a.getX(i)+b.getX(j),a.getY(i)+b.getY(j),a.getZ(i)+b.getZ(j)).normalize()
        a.setXYZ(i,v.x,v.y,v.z)
        b.setXYZ(j,v.x,v.y,v.z)
      }
    }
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
    point.y+=Math.sin(q*Math.PI)*(.017+.014*clamp(Math.abs(before.x-after.x)*8))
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
  const thumb=digit===0
  const d=end.clone().sub(base)
  const chord=d.length()
  const length=lengths[digit]
  const arch=Math.sqrt(Math.max(.00001,length*length-chord*chord))*(thumb?.19:.365)
  // The first two joints lift and curl. Keep the final phalanx nearly vertical.
  const lift=clamp(arch,thumb?.003:.009,thumb?.012:.024)
  const b=base.clone().addScaledVector(d,.32)
  const c=base.clone().addScaledVector(d,.955)
  b.y+=lift
  b.z-=lift*.35
  c.y+=lift*(thumb?.63:1.17)
  c.z-=lift*.29
  c.y=Math.max(c.y,end.y+(thumb?.025:.022)+clamp(Math.abs(d.x)-.033,0,.061)*.29)
  return cubic(base,b,c,end)
}

function armCurve(shoulder:V,wrist:V,s:number,alongHand:V) {
  const upper=.267,forearm=.251
  const axis=wrist.clone().sub(shoulder)
  const distance=axis.length()
  axis.normalize()
  const d=Math.min(upper+forearm-.0001,distance)
  const along=(upper*upper-forearm*forearm+d*d)/(2*d)
  const offset=Math.sqrt(Math.max(0,upper*upper-along*along))
  const pole=vec(s*.38,-1,.38)
  pole.addScaledVector(axis,-pole.dot(axis)).normalize()
  const elbow=shoulder.clone().lerp(wrist,along/d).addScaledVector(pole,offset)
  const cap=shoulder.clone().add(vec(-s*.015,.036,.001))
  const b=shoulder.clone().lerp(elbow,.28)
  const c=shoulder.clone().lerp(elbow,.91)
  const e=elbow.clone().lerp(wrist,.104)
  const f=wrist.clone().addScaledVector(alongHand,-.066)
  const mid=c.clone().lerp(e,.5).lerp(elbow,.43)
  const part1=cubic(cap,b,c,mid)
  const part2=cubic(mid,e,f,wrist)
  const path:Curve=(t,v)=>t<.5?part1(t*2,v):part2(t*2-1,v)
  return path
}

class Hand {
  private arm:Loft
  private palm:Loft
  private fingers:Loft[]
  private nails:Loft[]
  private sleeves:Loft[]
  private bracelet?:Loft
  private weld:()=>void
  readonly side:Side
  constructor(root:Object3D,side:Side){
    this.side=side
    const part=(base:string)=>new Loft(root,base+side)
    this.arm=part('Arm')
    this.palm=part('Palm')
    this.weld=this.arm.join(this.palm)
    if(side==='L')this.bracelet=part('Bracelet')
    this.fingers=[0,1,2,3,4].map(i=>new Loft(root,'Digit'+side+i))
    this.nails=[0,1,2,3,4].map(i=>new Loft(root,'Nail'+side+i))
    this.sleeves=['Sleeve','Band','Cuff'].map(part)
  }

  move(plan:Plan,t:number,pose:Palm,shoulder:V,suit:boolean,divider:number) {
    const s=sign(this.side)
    const {x,rise,depth}=pose
    const forward=clamp((x-shoulder.x)*1.2,-.43,.43)
    const across=vec(Math.cos(forward),0,Math.sin(forward))
    const along=vec(Math.sin(forward),0,-Math.cos(forward))
    const center=vec(x,.785+rise+.14*depth,.03-depth)
    const wrist=center.clone().addScaledVector(along,-.077)
    wrist.y-=.005
    const arm=armCurve(shoulder,wrist,s,along)
    this.arm.bend(arm,across)
    if(suit) for (const part of this.sleeves) part.bend(arm,across)
    else this.bracelet?.bend(arm,across)
    const start=wrist.clone()
    const next=wrist.clone().addScaledVector(along,.014)
    const end=center.clone().addScaledVector(along,.006)
    const high=center.clone().addScaledVector(along,-.021)
    high.y+=.002
    this.palm.bend(cubic(start,next,high,end),across)
    this.weld()
    const targets=this.fingers.map((_,i)=>{
      const rest=center.clone().addScaledVector(across,s*spread[i])
        .addScaledVector(along,[.036,.052,.061,.053,.041][i])
      rest.y=Math.max(.759+(rest.z<-.043?.012:0),.756+[.001,.004,.005,.004,0][i]+rise+depth*.31)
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
      v.z+=pull*(j===0?.033:j===1?-.009:.009)
      if(v.z<-.046 && digit.amount<.95)v.y=Math.max(v.y,.76)
    }
    for(let i=0;i<5;i++){
      const {point,n}=targets[i]
      const start=center.clone().addScaledVector(across,s*bases[i])
        .addScaledVector(along,[-.016,-.007,-.004,-.007,-.010][i])
      if(i===0){
        start.y-=.011
        start.addScaledVector(across,s*.013)
      }
      const path=fingerCurve(start,point,i)
      const angle=n?keyOf(n.midi).angle*keyMotion(n,t):0
      const normal=vec(0,Math.cos(angle),Math.sin(angle))
      const delta=this.fingers[i].bend(path,across,point,normal)
      this.nails[i].bend(path,across,undefined,UP,delta)
    }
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
  constructor(root:Object3D){
    const obj=(name:string)=>requireObject(root,name)
    this.keyObjects=keys.map(key=>obj('Key_'+key.pitch) as Mesh)
    this.pelvis=obj('Pelvis')
    this.head=obj('Head')
    this.chest=obj('Chest')
    this.pedal=obj('Pedal2')
    this.hands=sides.map(side=>new Hand(root,side))
    for(const name of ['Tux','Tailoring','Adornments','Trouser','Crop','Long','Updo','Jewels','Skirts','Gown','Studs','Flick','LashLine','Shadow','Lids']) this.groups[name]=obj(name)
    this.look(0)
  }

  look(index:number){
    this.suit=index===1
    const visible = index===1?['Tux','Tailoring','Trouser','Crop']:['Jewels','Adornments','Skirts','Gown',index===0?'Updo':'Long']
    for(const [name,obj] of Object.entries(this.groups)) obj.visible=visible.includes(name)
    for(const name of ['Studs','Flick','Shadow','Lids']) this.groups[name].visible=!this.suit
    this.groups.LashLine.visible=true
  }

  pose(plan:Plan,t:number) {
    const w=wrists(plan,t)
    const left=w.L.x,right=w.R.x
    const reach=clamp(Math.max(Math.abs(left),Math.abs(right))-.36,0,.24)
    const shift=clamp((left+right)*.2+(right+left)*reach*.34,-.169,.169)
    const breath=Math.sin(t*1.51)*.004+Math.sin(t*.71)*.007
    this.pelvis.rotation.set(-.041-reach*.37+breath, -shift*.38, -shift*1.84+.009*Math.sin(t*1.25),'ZXY')
    this.head.rotation.set(-.26-.024*Math.sin(t*1.08)-.028*Math.sin(t*.6),-.165-shift*1.5+.043*Math.sin(t*.84),.018*Math.sin(t*1.2)+shift*.3,'YXZ')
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
      const shoulder=vec(sign(side)*.151,1.023,.424).applyMatrix4(this.chest.matrixWorld)
      hand.move(plan,t,w[side],shoulder,this.suit,divider)
    }
    let pedal=0
    const start=upper(plan.strikes,t-12,at)
    for(let i=start;i<plan.strikes.length && plan.strikes[i].at<=t;i++){
      const n=plan.strikes[i]
      if(n.tail>n.off+.04 && t<n.tail) pedal=Math.max(pedal,smooth((t-n.at)/.1)*smooth((n.tail-t)/.052))
    }
    this.pedal.rotation.x=.104*pedal
    return this.keyObjects.map((key,i)=>{
      const state=keyAt(plan.byKey[i],t)
      key.rotation.x=keys[i].angle*(state?.press??0)
      return state
    })
  }
}
