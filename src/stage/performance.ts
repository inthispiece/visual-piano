import { BufferAttribute, DynamicDrawUsage, Mesh, Object3D, Quaternion, Vector3 } from 'three'
import type { Plan, Strike } from '../music/fingering'
import { clamp, smooth, upper } from '../music/score'

// Finite musical windows, always sampled at absolute song time. The pianist
// can be scrubbed in either direction, including in frame-by-frame exports.
const when=(n:Strike)=>n.at
const bell=(x:number)=>Math.exp(-x*x)
export function expression(plan:Plan,t:number,artist:number) {
  const beat=clamp(60/(plan.song.bpm||90),.3,.89)
  let x=0,weight=0,activity=0,accent=0,dip=0,focus=0,focusWeight=0,drift=0,stress=0
  const response={L:0,R:0}
  for(let j=upper(plan.strikes,t-1.5,when);j<plan.strikes.length;j++){
    const n=plan.strikes[j], dt=t-n.at
    if(dt< -1.36)break
    const v=n.velocity
    const w=bell((dt+.24)/.53)*(.55+v)*(n.side==='R'?1:.85)
    x+=w*n.x
    weight+=w
    const aim=bell((dt+.18)/.22)*(n.side==='R'?1.04:.94)*v
    focus+=n.x*aim
    focusWeight+=aim
    const intensity=v*(.38+v*v)
    activity+=v*bell(dt/.77)
    accent+=intensity*bell((dt-.12)/(.38+beat*.31))
    dip+=intensity*(bell((dt-.09)/.185)-.65*bell((dt+.21)/.23))
    drift+=v*(bell((dt+.54)/.38)-bell((dt-.49)/.49))
    stress+=intensity*(bell((dt-.19)/.59)-.65*bell((dt+.4)/.36))
    response[n.side]+=intensity*(bell((dt-.038)/.068)-.8*bell((dt+.093)/.083))
  }
  const follow=x/(weight+.21)
  const target=focus/(focusWeight+.15)
  const playing=1-Math.exp(-activity*.51)
  const energy=Math.tanh(accent*.54)
  const phrase=Math.tanh(dip*.65)
  const drive=1+.08*Math.sin(artist+1)
  const inhale=Math.sin(1.275*t+.52*artist+.32*Math.sin(.31*t))
  const turn=Math.tanh(drift*.49), intensity=Math.tanh(stress*.42)
  const look=clamp((target-follow)*.81,-.16,.16)
  const swing=Math.sin(t*1.38+artist*.73+1.1*Math.sin(t*.36))*playing
  // Asymmetric close / open curves. Vary the gaps and occasionally make a
  // second short blink, without mutable state or a random number generator.
  const phase=t+artist*.41
  const cycle=Math.floor(phase/3.62)
  const offset=phase-cycle*3.62-1.84-.82*Math.sin(cycle*2.771+artist)
  const blink=(q:number)=>smooth((q+.067)/.070)*(1-smooth((q-.004)/.117))
  const lids=clamp(blink(offset)+(cycle%6===3?.72*blink(offset-.265):0))
  return {
    incline: .053+.058*energy+phrase*.011+inhale*.014+.019*turn+.015*swing,
    bias: follow*.175+.011*Math.sin(t*.99+.63*artist)*playing,
    lift: .0047*inhale-.0036*energy-.0028*intensity,
    pitch: -.232-.123*playing-.054*phrase*drive-.043*Math.sin(.98*t+artist)*playing-.056*turn,
    yaw: -.039-clamp(follow*1.48,-.47,.47)-.04*Math.cos(.63*t+artist)-.41*look,
    roll: -.021*inhale+.052*Math.sin(t*.84+artist*.3)*playing+.021*turn,
    gaze: look,
    blink:clamp(lids+(1-lids)*(.058*energy+.048*intensity+.034*turn)),
    tension:.12+.57*intensity+.22*turn+.12*swing,
    release:.45+.27*inhale-.35*intensity+.22*swing,
    L:Math.tanh(response.L),
    R:Math.tanh(response.R)
  }
}

// Blend the vertices below the jaw back into the collar frame. Bind the
// eye contours and individually modelled lashes to the same lid expression.
// _BLINK is authored in Blender's local Z-up axes; positions are glTF Y-up.
type Motion=ReturnType<typeof expression>

// Softening the mouth corners and raising the inner brow a millimetre is
// enough at portrait distances. All offsets stay in face-local coordinates.
// The surrounding skin gets the same continuous response as the brow hairs.
function muscles(mesh:Mesh,artist:number){
  const p=mesh.geometry.attributes.position as BufferAttribute
  const eyeY=[.0341,.0424,.032][artist]
  const face=mesh.name.startsWith('Face'), brow=!face
  const ids:number[]=[],rest:number[]=[],weights:number[]=[]
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i)
    if(face && (z>-.053 || y<-.072 || y>.094 ||
      Math.abs(mesh.geometry.attributes._blink.getZ(i))>1e-7))continue
    const dx=Math.abs(x)
    const cheek=face?bell((dx-.031)/.024)*bell((y+.009)/.018):0
    const corner=face?bell((dx-.0175)/.013)*bell((y+.032)/.012):0
    const focus=(brow?1:smooth((y-eyeY-.005)/.009)*bell((y-eyeY-.017)/.019))
       *bell((dx-.023)/.022)
    if(Math.max(cheek,corner,focus)<.003)continue
    ids.push(i*3)
    rest.push(x,y,z)
    weights.push(.00066*Math.sign(x)*corner,.00136*corner+.00061*cheek,
      .00049*corner-.00046*cheek,.00132*focus*(x>0?1:.85))
  }
  if(!ids.length)return
  p.setUsage(DynamicDrawUsage)
  const points=new Int32Array(ids),plane=new Float32Array(rest),w=new Float32Array(weights)
  return (m:Motion)=>{
    const a=p.array
    for(let i=0,j=0,k=0;i<points.length;i++,j+=3,k+=4){
      const q=points[i]
      a[q]=plane[j]+m.release*w[k]
      a[q+1]=plane[j+1]+m.release*w[k+1]-m.tension*w[k+3]
      a[q+2]=plane[j+2]+m.release*w[k+2]-m.tension*w[k+3]*.27
    }
    p.needsUpdate=true
  }
}

export class Portrait {
  private deform:((q:Quaternion,blink:number,gaze:number)=>void)[]=[]
  private inverse=new Quaternion()
  private expression:((m:Motion)=>void)[]=[]
  constructor(readonly actor:Object3D) {
    actor.traverse(mesh=>{
      if(!(mesh instanceof Mesh))return
      const attrs=mesh.geometry.attributes
      const lid=attrs._blink as BufferAttribute|undefined
      const wave=/^(Locks2|Wisp2)$/.test(mesh.name)
      const face=mesh.name.startsWith('Face')
      const cornea=mesh.name.startsWith('Cornea')
      if(face || /^(Arch|BrowBase)/.test(mesh.name)){
        const animate=muscles(mesh,Number(actor.name.at(-1)))
        if(animate)this.expression.push(animate)
      }
      if(!lid && !wave && !cornea)return
      if(cornea){
        const uv=attrs.uv as BufferAttribute
        const initial=uv.clone()
        this.deform.push((_q,_b,gaze)=>{
          for(let i=0;i<uv.count;i++)uv.setX(i,initial.getX(i)-.35*gaze)
          uv.needsUpdate=true
        })
        return
      }
      const p=attrs.position as BufferAttribute
      const n=attrs.normal as BufferAttribute
      p.setUsage(DynamicDrawUsage)
      const rest=p.clone(),normal=n.clone()
      const pins:number[]=[],weights:number[]=[],lids:number[]=[]
      for(let i=0;i<p.count;i++){
        const y=p.getY(i),z=p.getZ(i)
        if(lid && Math.abs(lid.getZ(i))>1e-7)lids.push(i)
        if((face && y<-.033 && z>-.075) || (wave && y<-.032)){
          const anchor=wave?smooth((-y-.032)/.177)*.96:smooth((-y-.045)/.066)*smooth((z+.077)/.044)
          if(anchor>.0001){pins.push(i);weights.push(anchor)}
        }
      }
      const v=new Vector3(),out=new Vector3()
      let previous=-1
      this.deform.push((q,blink)=>{
        if(lid && blink!==previous){
          for(const i of lids)p.setXYZ(i,rest.getX(i)+blink*lid.getX(i),
            rest.getY(i)+blink*lid.getZ(i),rest.getZ(i)-blink*lid.getY(i))
          previous=blink
          p.needsUpdate=true
        }
        if(!pins.length)return
        for(let j=0;j<pins.length;j++){
          const i=pins[j],k=weights[j]
          v.fromBufferAttribute(rest,i)
          v.lerp(out.copy(v).applyQuaternion(q),k)
          p.setXYZ(i,v.x,v.y,v.z)
          v.fromBufferAttribute(normal,i)
          v.lerp(out.copy(v).applyQuaternion(q),k).normalize()
          n.setXYZ(i,v.x,v.y,v.z)
        }
        n.needsUpdate=p.needsUpdate=true
      })
    })
  }
  pose(head:Object3D,m:Motion){
    for(const update of this.expression) update(m)
    this.inverse.copy(head.quaternion).invert()
    for(const update of this.deform) update(this.inverse,m.blink,m.gaze)
  }
}
