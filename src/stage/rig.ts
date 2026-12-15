import { BufferAttribute, DynamicDrawUsage, Mesh, Object3D, Vector3 as V } from 'three'
import { keyAt, sides, sign, wrists, type Plan, type Strike } from '../music/fingering'
import { clamp, keys, smooth, upper, type Side } from '../music/score'

import { clearFingers, handCurves, handFrame, type HandFrame } from './fingers'
export { target } from './fingers'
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
  private pin=0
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
    const centre=name.endsWith('0')?.908:.971
    let nearest=Infinity
    for(let i=0;i<this.uv.count;i++){
      const loss=(this.uv.getX(i)-centre)**2+(this.uv.getY(i)*8)**2
      if(this.uv.getZ(i)<0 && loss<nearest){nearest=loss;this.pin=i}
    }
    for(const [t,points] of [...grouped].sort(([a],[b])=>a-b)){
      this.rows.push({t,points,ref:new V(),up:new V(),point:new V()})
    }
  }

  bend(path:Curve,ref:V=X,pad?:V,normal=UP,follow?:V,force=0,slope?:Curve){
    const v=new V(), tangent=new V(), temp=new V(), near=new V()
    let min=Infinity
    const data=this.pos.array,source=this.uv.array
    for(const {t,points,ref:lateral,up,point} of this.rows){
      path(t,point)
      if(slope)slope(t,tangent).normalize()
      else tangent.copy(path(Math.min(1,t+.0007),temp))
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
          if(depth<min)min=depth
        }
      }
    }
    // A stable material point at the centre of the pad tracks the key.
    // Let the flesh compress around it instead of selecting a new lowest
    // vertex and shifting the whole fingertip sideways on every frame.
    if(pad){
      const k=this.pin*3
      near.set(data[k],data[k+1],data[k+2])
      const compress=Math.max(0,near.dot(normal)-min)
      near.subVectors(pad,near).addScaledVector(normal,compress*(1-force))
      const edge=smooth((.74-pad.y)/.0015)
      for(const {t,points} of this.rows){
        const delta=v.copy(near).multiplyScalar(smooth(t/.69))
        for(let k=0;k<points.length;k++){
          const i=points[k]*3
          data[i]+=delta.x;data[i+1]+=delta.y;data[i+2]+=delta.z
          // When the thumb rolls onto its side the outer pad can reach
          // the neighbouring white key. Compress only that rim against
          // the resting surface; the central contact follows the hinge.
          if(edge&&data[i+1]<.74){
            const rim=smooth((Math.abs(data[i]-pad.x)-.0088)/.0032)
            data[i+1]+=edge*rim*(.74-data[i+1])
          }
          if(t>.69 && compress>0){
            const dist=(data[i+1]-pad.y)*normal.y+(data[i+2]-pad.z)*normal.z
            const u=data[i]-pad.x,v=data[i+2]-pad.z
            const pressure=force*Math.min(.00085,9*(u*u+v*v))
            if(dist<pressure){
              data[i+1]+=(pressure-dist)*normal.y
              data[i+2]+=(pressure-dist)*normal.z
            }
          }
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

function armCurve(shoulder:V,wrist:V,s:number,alongHand:V) {
  const upper=.276,forearm=.248
  const axis=wrist.clone().sub(shoulder)
  const distance=axis.length()
  axis.normalize()
  // Ease into a straight elbow. At the reach limit the square-root
  // branch otherwise gives a pronounced snap during an octave leap.
  const extension=upper+forearm-distance
  const d=upper+forearm-.5*(extension+Math.hypot(extension,.014))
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

  move(frame:HandFrame,shoulder:V,suit:boolean) {
    const {wrist,along,across,centre,s,targets}=frame
    const arm=armCurve(shoulder,wrist,s,along)
    this.arm.bend(arm,across)
    for(const part of suit?this.sleeves:this.cuffs)part.bend(arm,across)
    if(!suit)this.bracelet?.bend(arm,across)
    const curves=handCurves(frame)
    for(let i=0;i<5;i++){
      const {point,angle,force}=targets[i]
      const {curve,slope,reference}=curves[i]
      const normal=vec(0,Math.cos(angle),Math.sin(angle))
      const delta=this.fingers[i].bend(curve,reference,point,normal,undefined,force,slope)
      this.nails[i].bend(curve,reference,undefined,UP,delta,0,slope)
    }
    this.palm.move(wrist,across,along,centre)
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

  pose(plan:Plan,t:number,detail=false) {
    const w=wrists(plan,t)
    const left=w.L.body*.86+w.L.x*.14,right=w.R.body*.86+w.R.x*.14
    const reach=clamp(Math.max(Math.abs(left),Math.abs(right))-.36,0,.24)
    const motion=expression(plan,t,this.artist)
    const shift=clamp((left+right)*.135+(right+left)*reach*.34+motion.bias,-.169,.169)
    this.pelvis.rotation.set(-motion.incline-reach*.31,-shift*.68,-shift*1.51+motion.roll*.29,'ZXY')
    this.chest.position.y=-.56+motion.lift
    this.head.rotation.set(motion.pitch,motion.yaw+shift*.89,motion.roll+shift*.37,'YXZ')
    if(!detail)this.artists[this.artist].pose(this.head,motion)
    this.chest.updateWorldMatrix(true,false)
    const frames=this.hands.map(hand=>{
      const side=hand.side
      const shoulder=vec(sign(side)*(this.suit?.17:.156),1.034-motion[side]*.003,.426).applyMatrix4(this.chest.matrixWorld)
      return {shoulder,frame:handFrame(plan[side],t,w[side],shoulder,motion[side])}
    })
    clearFingers(frames[0].frame,frames[1].frame)
    this.hands.forEach((hand,i)=>hand.move(frames[i].frame,frames[i].shoulder,this.suit))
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
