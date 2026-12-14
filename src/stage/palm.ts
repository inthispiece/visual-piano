import {BufferAttribute, DynamicDrawUsage, Mesh, Vector3} from 'three'
import {normals} from './normals'
import type {Loft} from './rig'

type Boundary={j:number,i:number,p:BufferAttribute,n:BufferAttribute,proximal:number,inner:number[]}

// The rest mesh ends on six open rings. Match them by direction rather
// than by index: Blender may have reordered the vertices in a GLB.
function endpoint(limb:Loft,atEnd:boolean) {
  const {position,normal,_loft:uv}=limb.surface.geometry.attributes as Record<string,BufferAttribute>
  let t=atEnd?-Infinity:Infinity
  for(let k=0;k<uv.count;k++)t=atEnd?Math.max(t,uv.getX(k)):Math.min(t,uv.getX(k))
  const ids:number[]=[]
  let w=0,h=0
  for(let k=0;k<uv.count;k++)if(Math.abs(t-uv.getX(k))<.00001){
    ids.push(k)
    w=Math.max(w,Math.abs(uv.getY(k)))
    h=Math.max(h,Math.abs(uv.getZ(k)))
  }
  const links=new Set<number>()
  const neighborT=[...new Set(Array.from({length:uv.count},(_,i)=>uv.getX(i)))]
    .sort((a,b)=>atEnd?b-a:a-b)[1]
  const ring=Array.from({length:uv.count},(_,i)=>i).filter(i=>uv.getX(i)===neighborT)
  // Match the adjacent cross-section radially, including the oblique thumb.
  const next=ids.map(j=>{
    const x=uv.getY(j),z=uv.getZ(j)
    let best=Infinity,match=-1
    for(const k of ring){
      const d=(uv.getY(k)-x)**2+(uv.getZ(k)-z)**2
      if(d<best){best=d;match=k}
    }
    return match
  })
  return (i:number,x:number,z:number,tone:BufferAttribute)=>{
    let best=-Infinity,j=-1
    for(const k of ids){
      const a=uv.getY(k)/w,b=uv.getZ(k)/h
      const angle=(a*x+b*z)/Math.hypot(a,b)
      if(angle>best){best=angle;j=k}
    }
    if(j<0||links.has(j)||best<.98)throw new Error('手掌接缝没有对应的指节')
    links.add(j)
    const color=limb.surface.geometry.attributes.color
    // Match the diffuse tint at the webbing as well as positions and
    // normals. The headless rig has no materials or colour attributes.
    if(tone&&color){
      const mix=(a:number,b:number)=>a*.63+b*.37
      const r=mix(tone.getX(i),color.getX(j)),g=mix(tone.getY(i),color.getY(j)),b=mix(tone.getZ(i),color.getZ(j))
      color.setXYZ(j,r,g,b)
      tone.setXYZ(i,r,g,b)
    }
    return {i,j,p:position,n:normal,proximal:next[ids.indexOf(j)],inner:[] as number[]}
  }
}

export class HandSurface {
  private links:Boundary[]=[]
  private pos:BufferAttribute
  private norms:BufferAttribute
  private coords:BufferAttribute
  private buffers:[Float32Array,Float32Array]
  private interior:number[]
  private begins:number[]
  private adjacent:number[]

  private ends:Loft[]
  constructor(readonly mesh:Mesh,arm:Loft,digits:Loft[]) {
    this.ends=[arm,...digits]
    const geo=mesh.geometry
    mesh.frustumCulled=false
    this.pos=geo.getAttribute('position') as BufferAttribute
    this.norms=geo.getAttribute('normal') as BufferAttribute
    this.coords=geo.getAttribute('_loft') as BufferAttribute
    this.pos.setUsage(DynamicDrawUsage)
    this.norms.setUsage(DynamicDrawUsage)
    const seam=geo.getAttribute('_link')
    const attach=[endpoint(arm,true),...digits.map(finger=>endpoint(finger,false))]
    const neighbours=Array.from({length:this.pos.count},()=>new Set<number>())
    const order=geo.index!
    for(let k=0;k<order.count;k+=3){
      for(let i=0;i<3;i++){
        const a=order.getX(k+i),b=order.getX(k+(i+1)%3)
        neighbours[a].add(b);neighbours[b].add(a)
      }
    }
    this.interior=[]
    this.begins=[0]
    this.adjacent=[]
    for(let i=0;i<this.pos.count;i++){
      const joint=Math.round(seam.getX(i))-1
      if(joint>=0)this.links.push(attach[joint](i,seam.getY(i),seam.getZ(i),geo.attributes.color as BufferAttribute))
      else{
        this.interior.push(i*3)
        for(const other of neighbours[i])this.adjacent.push(other*3)
        this.begins.push(this.adjacent.length)
      }
    }
    for(const link of this.links){
      link.inner=[...neighbours[link.i]].filter(k=>!seam.getX(k))
    }
    this.buffers=[new Float32Array(this.pos.count*3),new Float32Array(this.pos.count*3)]
  }

  move(wrist:Vector3,across:Vector3,along:Vector3,centre:Vector3){
    const {pos,coords,norms,links,interior,begins,adjacent}=this
    const up=new Vector3().crossVectors(across,along).normalize()
    const v=new Vector3(),tmp=new Vector3()
    const incline=centre.y-wrist.y
    for(let i=0;i<pos.count;i++){
      const t=coords.getX(i)
      v.copy(wrist).addScaledVector(across,coords.getY(i)).addScaledVector(along,.082*t)
        .addScaledVector(up,coords.getZ(i))
      pos.setXYZ(i,v.x,v.y+t*incline+.0028*Math.sin(t*Math.PI),v.z)
    }
    // Solve for a smooth field of displacements on the palm. Boundary
    // vertices are fixed exactly to skin rings already posed by the IK.
    let [a,b]=this.buffers
    a.fill(0)
    for(const {i,j,p} of links){
      v.fromBufferAttribute(p,j).sub(tmp.fromBufferAttribute(pos,i))
      a[3*i]=b[3*i]=v.x
      a[3*i+1]=b[3*i+1]=v.y
      a[3*i+2]=b[3*i+2]=v.z
    }
    for(let iter=0;iter<13;iter++){
      for(let k=0;k<interior.length;k++){
        const first=begins[k],last=begins[k+1],dest=interior[k]
        let dx=0,dy=0,dz=0
        for(let j=first;j<last;j++){
          const src=adjacent[j]
          dx+=a[src];dy+=a[src+1];dz+=a[src+2]
        }
        const inv=1/(last-first)
        b[dest]=dx*inv;b[dest+1]=dy*inv;b[dest+2]=dz*inv
      }
      const swap=a;a=b;b=swap
    }
    for(let k=0;k<pos.array.length;k++)pos.array[k]+=a[k]
    // Ease the tangent across the joint. A displaced palm ring otherwise
    // makes a sharp crease at the base of a finger in a deep flexion.
    // Only the first cross-section is shared. The other phalanges and
    // the solved contact patch at the key stay exactly where they were.
    for(const {i,j,p,inner,proximal} of links){
      v.fromBufferAttribute(p,j)
      if(inner.length){
        tmp.setScalar(0)
        for(const k of inner){
          tmp.x+=pos.getX(k);tmp.y+=pos.getY(k);tmp.z+=pos.getZ(k)
        }
        tmp.multiplyScalar(1/inner.length)
        tmp.x+=p.getX(proximal);tmp.y+=p.getY(proximal);tmp.z+=p.getZ(proximal)
        v.lerp(tmp.multiplyScalar(.5),.73)
      }
      p.setXYZ(j,v.x,v.y,v.z)
      pos.setXYZ(i,p.getX(j),p.getY(j),p.getZ(j))
    }
    for(const limb of this.ends)normals(limb.surface.geometry)
    normals(this.mesh.geometry)
    for(const {i,j,n} of links){
      v.fromBufferAttribute(norms,i).add(tmp.fromBufferAttribute(n,j)).normalize()
      n.setXYZ(j,v.x,v.y,v.z)
      norms.setXYZ(i,v.x,v.y,v.z)
    }
    pos.needsUpdate=norms.needsUpdate=true
  }
}
