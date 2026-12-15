import {BufferAttribute, DynamicDrawUsage, Mesh, Vector3} from 'three'
import {normals} from './normals'
import type {Loft} from './rig'
import {smooth} from '../music/score'

type Boundary={j:number,i:number,p:BufferAttribute,n:BufferAttribute,profile:number[],inner:number[]}

// The rest mesh ends on six open rings. Match them by direction rather
// than by index: Blender may have reordered the vertices in a GLB.
function endpoint(limb:Loft,atEnd:boolean) {
  const {position,normal,_loft:uv}=limb.surface.geometry.attributes as Record<string,BufferAttribute>
  const rows=new Map<number,number[]>()
  for(let k=0;k<uv.count;k++){
    const t=uv.getX(k)
    if(!rows.has(t))rows.set(t,[])
    rows.get(t)!.push(k)
  }
  const sorted=[...rows.keys()].sort((a,b)=>atEnd?b-a:a-b)
  const ids=rows.get(sorted[0])!
  const w=Math.max(...ids.map(k=>Math.abs(uv.getY(k))))
  const h=Math.max(...ids.map(k=>Math.abs(uv.getZ(k))))
  const links=new Set<number>()
  // Follow a short strip past each thumb seam. The opened web can be
  // several times wider than the first inter-ring interval.
  const bands=sorted.slice(1,limb.surface.name.endsWith('0')?7:2).map(t=>rows.get(t)!)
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
    const profile=bands.map(indices=>{
      let loss=Infinity,ix=-1
      for(const k of indices){
        const d=(uv.getY(j)-uv.getY(k))**2+(uv.getZ(j)-uv.getZ(k))**2
        if(d<loss){loss=d;ix=k}
      }
      return ix
    })
    return {i,j,p:position,n:normal,profile,inner:[] as number[]}
  }
}

// The 24 diffusion steps on the rest topology form a linear map from
// the wrist and finger boundaries to the interior of the palm. Evaluate
// the map once with each boundary vertex as a basis, then store only
// coefficients with a measurable contribution to the skin.
function skinning(count:number,links:Boundary[],interior:number[],begins:number[],adjacent:number[]){
  const stride=links.length
  let a=new Float32Array(count*stride),b=new Float32Array(a.length)
  links.forEach(({i},j)=>{a[i*stride+j]=b[i*stride+j]=1})
  for(let iter=0;iter<24;iter++){
    for(let k=0;k<interior.length;k++){
      const first=begins[k],last=begins[k+1],dst=interior[k]/3*stride
      const inv=1/(last-first)
      b.fill(0,dst,dst+stride)
      for(let j=first;j<last;j++){
        const src=adjacent[j]/3*stride
        for(let c=0;c<stride;c++)b[dst+c]+=a[src+c]*inv
      }
    }
    const tmp=a;a=b;b=tmp
  }
  const rows=[0],indices:number[]=[],values:number[]=[]
  for(const k of interior){
    const row=k/3*stride
    let total=0,kept=0
    for(let j=0;j<stride;j++){
      const weight=a[row+j]
      total+=weight
      if(weight<.00009)continue
      kept+=weight
      indices.push(j*3)
      values.push(weight)
    }
    // Preserve the total influence of the boundary, including the falloff
    // towards the centre, when removing the tiny residual weights.
    for(let j=rows.at(-1)!;j<values.length;j++)values[j]*=total/kept
    rows.push(values.length)
  }
  return {bounds:new Int32Array(rows),index:new Uint16Array(indices),
    scale:new Float32Array(values),delta:new Float32Array(stride*3)}
}

export class HandSurface {
  private links:Boundary[]=[]
  private pos:BufferAttribute
  private norms:BufferAttribute
  private coords:BufferAttribute
  private skin:ReturnType<typeof skinning>
  private interior:number[]

  private ends:Loft[]
  private strip=Array.from({length:8},()=>new Vector3())
  private thumb:Boundary[]=[]
  private opposition:Float32Array
  private vault:Float32Array
  private radial:Float32Array
  private web:Float32Array
  private heel:Float32Array
  private relief:Float32Array
  private restThumb=new Vector3()
  private side:number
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
    this.side=mesh.name.endsWith('L')?-1:1
    this.opposition=new Float32Array(this.pos.count)
    this.vault=new Float32Array(this.pos.count)
    this.radial=new Float32Array(this.pos.count)
    this.web=new Float32Array(this.pos.count)
    this.heel=new Float32Array(this.pos.count)
    this.relief=new Float32Array(this.pos.count)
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
    const begins=[0],adjacent:number[]=[]
    for(let i=0;i<this.pos.count;i++){
      const joint=Math.round(seam.getX(i))-1
      const t=this.coords.getX(i),u=-this.side*this.coords.getY(i),v=this.coords.getZ(i)
      this.vault[i]=.0028*Math.sin(t*Math.PI)
      const spread=smooth((u-.011)/.033)
      // Taper the inner edge of the carpus into the radius. The tissue
      // behind an opposed thumb follows its first metacarpal inwards.
      this.radial[i]=this.side*smooth((u-.012)/.03)*smooth(t/.265)*
        (1-smooth((t-.315)/.254))
      // The saddle joint rolls around the mound at the heel of the
      // thumb. In abduction the first web space stretches towards the
      // index, above the thicker thenar muscles on the palm side.
      this.heel[i]=Math.exp(-(((t-.353)/.185)**2))*smooth((u-.016)/.027)
      this.web[i]=Math.exp(-(((t-.68)/.164)**2))*smooth((u-.018)/.022)
      const tendon=u-.017-.038*t
      this.relief[i]=smooth((v+.020)/.022)*Math.exp(-(((t-.41)/.258)**2))*(
        .0014*Math.exp(-((tendon/.0048)**2))-.0011*Math.exp(-(((tendon+.008)/.0055)**2)))
      const muscle=Math.exp(-(((t-.52)/.36)**2))
      // Opposition compresses the thenar pad below the metacarpals. Keep
      // the first dorsal interosseous and the index knuckle in the palm
      // frame, even when the thumb reaches as far as the middle finger.
      const pad=1-.84*smooth((v+.020)/.025)
      this.opposition[i]=muscle*spread*pad*(1-.93*smooth((t-.52)/.36))
      if(joint===1)this.restThumb.add(new Vector3(this.coords.getY(i),this.coords.getZ(i),t))
      if(joint>=0)this.links.push(attach[joint](i,seam.getY(i),seam.getZ(i),geo.attributes.color as BufferAttribute))
      else{
        this.interior.push(i*3)
        for(const other of neighbours[i])adjacent.push(other*3)
        begins.push(adjacent.length)
      }
    }
    this.thumb=this.links.filter(p=>seam.getX(p.i)===2)
    this.restThumb.divideScalar(this.thumb.length)
    for(const link of this.links){
      link.inner=[...neighbours[link.i]].filter(k=>!seam.getX(k))
    }
    this.skin=skinning(this.pos.count,this.links,this.interior,begins,adjacent)
  }

  move(wrist:Vector3,across:Vector3,along:Vector3,centre:Vector3){
    const {pos,coords,norms,links,interior}=this
    const up=new Vector3().crossVectors(across,along).normalize()
    const v=new Vector3(),tmp=new Vector3()
    const incline=centre.y-wrist.y
    // The first metacarpal moves the thenar pad with it. Distribute this
    // rotation over the fleshy part of the palm before sewing the thumb
    // seam. This keeps its web continuous through a deep thumb pass.
    const base=this.restThumb
    const offset=new Vector3()
    for(const {j,p} of this.thumb)offset.add(v.fromBufferAttribute(p,j))
    offset.divideScalar(this.thumb.length).sub(wrist)
      .addScaledVector(across,-base.x).addScaledVector(along,-.082*base.z)
      .addScaledVector(up,-base.y)
    offset.y-=base.z*incline+.0028*Math.sin(base.z*Math.PI)
    const data=pos.array,rest=coords.array
    const extension=-this.side*offset.dot(across)
    const open=smooth((extension+.005)/.038)
    const radial=.004+.005*smooth(-extension/.038)
    for(let i=0,k=0;i<pos.count;i++,k+=3){
      const t=rest[k],heel=this.heel[i]*open,web=this.web[i]*open
      const d=.082*t-.004*heel+.0055*web
      const a=rest[k+1]+radial*this.radial[i]-this.side*(.0055*heel+.0048*web)
      const b=rest[k+2]+.0017*heel+.0032*web+this.relief[i]*open,o=this.opposition[i]
      data[k]=wrist.x+across.x*a+along.x*d+up.x*b+offset.x*o
      data[k+1]=wrist.y+across.y*a+along.y*d+up.y*b+offset.y*o+t*incline+this.vault[i]
      data[k+2]=wrist.z+across.z*a+along.z*d+up.z*b+offset.z*o
    }
    const {bounds,index,scale,delta}=this.skin
    for(let k=0;k<links.length;k++){
      const {i,j,p}=links[k]
      delta[k*3]=p.getX(j)-data[3*i]
      delta[k*3+1]=p.getY(j)-data[3*i+1]
      delta[k*3+2]=p.getZ(j)-data[3*i+2]
      data[3*i]=p.getX(j);data[3*i+1]=p.getY(j);data[3*i+2]=p.getZ(j)
    }
    for(let k=0;k<interior.length;k++){
      let x=0,y=0,z=0
      const end=bounds[k+1],i=interior[k]
      for(let j=bounds[k];j<end;j++){
        const other=index[j],w=scale[j]
        x+=delta[other]*w
        y+=delta[other+1]*w
        z+=delta[other+2]*w
      }
      data[i]+=x;data[i+1]+=y;data[i+2]+=z
    }
    // Ease the tangent across the joint. A displaced palm ring otherwise
    // makes a sharp crease at the base of a finger in a deep flexion.
    // Only the first cross-section is shared. The other phalanges and
    // the solved contact patch at the key stay exactly where they were.
    const {strip}=this
    for(const {i,j,p,inner,profile} of links){
      v.fromBufferAttribute(p,j)
      if(inner.length){
        tmp.setScalar(0)
        for(const k of inner){
          tmp.x+=pos.getX(k);tmp.y+=pos.getY(k);tmp.z+=pos.getZ(k)
        }
        tmp.multiplyScalar(1/inner.length)
        if(profile.length>1){
          // Fair the fold across the metacarpal, including both sides
          // of the seam. Keep the IP joint and nail entirely fixed.
          strip[0].copy(tmp)
          strip[1].copy(v)
          for(let k=0;k<profile.length;k++)strip[k+2].fromBufferAttribute(p,profile[k])
          for(let pass=0;pass<6;pass++){
            for(let k=1;k<7;k++){
              const at=pass%2?7-k:k
              tmp.addVectors(strip[at-1],strip[at+1]).multiplyScalar(.5)
              strip[at].lerp(tmp,.666)
            }
          }
          v.copy(strip[1])
          for(let k=0;k<profile.length-1;k++)strip[k+2].toArray(p.array,profile[k]*3)
        }else{
          const proximal=profile[0]
          tmp.x+=p.getX(proximal);tmp.y+=p.getY(proximal);tmp.z+=p.getZ(proximal)
          v.lerp(tmp.multiplyScalar(.5),.73)
        }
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
