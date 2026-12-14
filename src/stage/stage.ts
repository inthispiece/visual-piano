import {
  ACESFilmicToneMapping, AdditiveBlending, BufferGeometry, CanvasTexture, Color, Float32BufferAttribute,
  Mesh, MeshStandardMaterial, Object3D, PCFSoftShadowMap, PerspectiveCamera, Points, PointsMaterial,
  LineBasicMaterial, LineSegments, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, Sprite,
  SpriteMaterial, SRGBColorSpace, Vector3, WebGLRenderer
} from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { Reflector } from 'three/examples/jsm/objects/Reflector.js'
import { gunzipSync } from 'fflate'
import { Rig } from './rig'
import { Room } from './room'
import { type Plan, wrists } from '../music/fingering'
import { clamp, keyOf, keys, pitch, smooth, upper } from '../music/score'

export const views=['演奏视角','手部特写','键盘俯视','舞台全景'] as const
export const artists=['星澜','景辰','雪音'] as const
export const highlight={L:'#79ccff',R:'#c7a0ff'}
export type Appearance={artist:number,room:number,view:number,highlight:boolean,particles:boolean,labels:boolean}
export const defaults:Appearance={artist:0,room:0,view:0,highlight:true,particles:true,labels:false}

const shades: Record<string,string[]> = {
  Lip:['#b25365','#995d59','#c5727b'],
  Hair:['#24182a','#1e1920','#b1aac5'],Locks:['#352037','#352633','#d7c9e4'],
  LightHair:['#573449','#52382f','#fff1ff'],Brow:['#492234','#301b1e','#77617a'],
  Dress:['#baa9e8','#b8b4e4','#313a68'],Gauze:['#e4ddff','#e4e6ff','#666ca3'],
  Silk:['#725883','#725883','#273359'],Gem:['#7ba9ff','#693d6e','#78f7ff'],
  Skin:['#ffc19f','#edb18a','#ffd1b6'],Nail:['#df8c91','#eaa692','#c69fdc']
}

function paintFace(face:Mesh){
  const geometry=face.geometry
  const p=geometry.getAttribute('position')
  const colors=new Float32Array(p.count*3)
  for(let i=0;i<p.count;i++){
    const x=Math.abs(p.getX(i)),y=p.getY(i),z=-p.getZ(i)
    const blush=clamp((z-.04)/.038)*Math.exp(-Math.pow((x-.045)/.024,2)-Math.pow((y-.075)/.015,2))
    const lashes=clamp((z-.06)/.018)*Math.exp(-Math.pow((x-.034)/.02,2)-Math.pow((y-.097)/.007,2))
    const chin=clamp((.05-y)/.045)*clamp((.093-z)/.04)
    colors[3*i]=1-chin*.16
    colors[3*i+1]=1-blush*.44-lashes*.39-chin*.25
    colors[3*i+2]=1-blush*.20-lashes*.15-chin*.19
  }
  geometry.setAttribute('color',new Float32BufferAttribute(colors,3))
  const mat=(face.material as MeshStandardMaterial).clone()
  mat.vertexColors=true
  face.material=mat
}

function paintHand(mesh:Mesh,mat:MeshStandardMaterial){
  const loft=mesh.geometry.getAttribute('_loft')
  const colors=new Float32Array(loft.count*3)
  for(let i=0;i<loft.count;i++){
    const t=loft.getX(i)
    if(mesh.name.startsWith('Nail')){
      const tip=clamp((t-.912)/.022)
      colors.set([1,.92+.71*tip,.94+.48*tip],i*3)
    }else{
      const crease=(at:number,size:number)=>Math.exp(-(((t-at)/size)**2))
      const joints=crease(.44,.062)+crease(.71,.046)
      const pad=clamp((t-.72)/.205)
      const occlusion=1-.29*crease(0,.19)-.035*joints
      colors.set([occlusion,occlusion*(1-.13*joints-.21*pad),occlusion*(1-.10*joints-.16*pad)],i*3)
    }
  }
  mesh.geometry.setAttribute('color',new Float32BufferAttribute(colors,3))
  mat.vertexColors=true
  mesh.material=mat
}

function lightMap(){
  const c=document.createElement('canvas')
  c.width=c.height=64
  const ctx=c.getContext('2d')!
  const g=ctx.createRadialGradient(32,32,0,32,32,32)
  g.addColorStop(0,'#fff');g.addColorStop(.15,'#ffffffed');g.addColorStop(.3,'#ffffff66');g.addColorStop(1,'#ffffff00')
  ctx.fillStyle=g;ctx.fillRect(0,0,64,64)
  return new CanvasTexture(c)
}

function makeLabel(){
  const c=document.createElement('canvas')
  c.width=192;c.height=72
  const texture=new CanvasTexture(c)
  texture.colorSpace=SRGBColorSpace
  const sprite=new Sprite(new SpriteMaterial({map:texture,transparent:true,depthTest:false,depthWrite:false,toneMapped:false}))
  sprite.renderOrder=10
  const ctx=c.getContext('2d')!
  let prev=''
  return {sprite,draw(text:string,tint:string){
    if(text===prev) return
    prev=text
    ctx.clearRect(0,0,192,72)
    ctx.fillStyle='#100e1ddc'
    ctx.beginPath();ctx.roundRect(2,2,188,68,22);ctx.fill()
    ctx.fillStyle=tint
    ctx.font='600 41px Arial'
    ctx.textBaseline='middle'
    ctx.textAlign='center'
    ctx.fillText(text,96,39)
    texture.needsUpdate=true
  }}
}

export class Stage {
  readonly canvas: HTMLCanvasElement
  readonly renderer: WebGLRenderer
  readonly scene=new Scene()
  readonly camera=new PerspectiveCamera(29,16/9,.012,35)
  readonly room:Room
  private materials = new Set<MeshStandardMaterial>()
  private rig!:Rig
  private keys:MeshStandardMaterial[]=[]
  private labels=Array.from({length:12},makeLabel)
  private captions=new Scene()
  private overlay=new OrthographicCamera(0,1,1,0,.1,10)
  private leaders=new LineSegments(new BufferGeometry(),
    new LineBasicMaterial({vertexColors:true,toneMapped:false,transparent:true,opacity:.87,depthTest:false}))
  private glints: Points
  private colours={L:new Color(highlight.L),R:new Color(highlight.R)}
  private last=-1
  private artist=-1
  private lastPlan?:Plan
  private lastStates:ReturnType<Rig['pose']>=[]
  private angle=0
  private altitude=0
  private zoom=1
  private portraits=false
  private lookAt=new Vector3()
  style={...defaults}

  constructor(canvas:HTMLCanvasElement){
    this.canvas=canvas
    this.renderer=new WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'high-performance',preserveDrawingBuffer:true})
    this.renderer.shadowMap.enabled=true
    this.renderer.shadowMap.type=PCFSoftShadowMap
    this.renderer.toneMapping=ACESFilmicToneMapping
    this.renderer.toneMappingExposure=1.05
    this.renderer.setClearColor(0x161420)
    this.room=new Room(this.scene,this.renderer)
    this.overlay.position.z=4
    this.leaders.geometry.setAttribute('position',new Float32BufferAttribute(new Float32Array(this.labels.length*6),3))
    this.leaders.geometry.setAttribute('color',new Float32BufferAttribute(new Float32Array(this.labels.length*6),3))
    this.leaders.frustumCulled=false
    this.captions.add(this.leaders)
    for(const l of this.labels)this.captions.add(l.sprite)
    const spark=new BufferGeometry()
    spark.setAttribute('position',new Float32BufferAttribute(new Float32Array(3*420),3))
    spark.setAttribute('color',new Float32BufferAttribute(new Float32Array(3*420),3))
    this.glints=new Points(spark,new PointsMaterial({map:lightMap(),size:.008,transparent:true,
      vertexColors:true,blending:AdditiveBlending,depthWrite:false,toneMapped:false}))
    this.glints.frustumCulled=false
    this.scene.add(this.glints)
  }

  async init(){
    const [root]=await Promise.all([this.load(),this.room.set(this.style.room)])
    let fingers:MeshStandardMaterial|undefined
    root.traverse(child=>{
      if(!(child instanceof Mesh)) return
      child.castShadow=!['LidPanel','Fold','LidFillet','Header','Prop'].includes(child.name)
      child.receiveShadow=true
      if(child.name==='Face') paintFace(child)
      if(child.name.startsWith('Digit'))paintHand(child,fingers??=(child.material as MeshStandardMaterial).clone())
      if(child.name.startsWith('Nail'))paintHand(child,child.material as MeshStandardMaterial)
      const mat=child.material as MeshStandardMaterial
      if(mat.name==='Lacquer') {mat.roughness=.155;mat.metalness=.21;mat.color.set(0x1c1b2d);mat.envMapIntensity=2.36}
      if(mat.name==='Ebony') {mat.color.set(0x302c3b);mat.roughness=.22;mat.envMapIntensity=1.3}
      if(mat.name==='Gold') {mat.envMapIntensity=1.84;mat.roughness=.25}
      if(['Hair','Locks','LightHair'].includes(mat.name)) mat.roughness=.39
      if(mat.name==='Skin') {mat.roughness=.67;mat.emissive.setRGB(.047,.015,.016)}
      if(mat.name==='Nail') mat.roughness=.29
      this.materials.add(mat)
    })
    this.scene.add(root)
    const mirror=new Reflector(new PlaneGeometry(1.333,.126),{textureWidth:1024,textureHeight:576,clipBias:.0005,multisample:2})
    mirror.position.set(0,.834,-.1572)
    const lacquer=mirror.material as ShaderMaterial
    lacquer.fragmentShader=lacquer.fragmentShader.replace('vec4( blendOverlay( base.rgb, color ), 1.0 )','vec4( base.rgb * vec3(0.126,0.098,0.145)+vec3(.009,.007,.017), 1.0 )')
    this.scene.add(mirror)
    this.rig=new Rig(root)
    this.keys=this.rig.keyObjects.map(mesh=>{
      const mat=(mesh.material as MeshStandardMaterial).clone()
      mesh.material=mat
      return mat
    })
  }

  private async load():Promise<Object3D>{
    const res=await fetch(import.meta.env.BASE_URL+'stage/concert.glb.gz')
    if(!res.ok) throw new Error('无法载入 Blender 模型，请刷新重试。')
    const bytes=new Uint8Array(await res.arrayBuffer())
    const data=(bytes[0]===31 && bytes[1]===139)?gunzipSync(bytes):bytes
    const gltf=await new GLTFLoader().parseAsync(data.buffer as ArrayBuffer,'')
    return gltf.scene
  }

  resize(w:number,h:number){
    if(!w||!h) return
    this.renderer.setSize(Math.round(w),Math.round(h),false)
    this.camera.aspect=w/h
    this.camera.updateProjectionMatrix()
    this.overlay.right=this.canvas.width
    this.overlay.top=this.canvas.height
    this.overlay.updateProjectionMatrix()
  }

  reset(){
    this.angle=this.altitude=0
    this.zoom=1
  }
  adjust(dx:number,dy:number,zoom=1){
    this.angle=clamp(this.angle+dx,-1.33,1.18)
    this.altitude=clamp(this.altitude+dy,-.35,1.23)
    this.zoom=clamp(this.zoom*zoom,.66,2.1)
  }
  get adjusted(){return this.angle!==0 || this.altitude!==0 || this.zoom!==1}
  set portrait(v:boolean){this.portraits=v}

  private frame(t:number,plan:Plan){
    const cam=this.camera, aspect=cam.aspect
    const look=this.lookAt
    cam.up.set(0,1,0)
    let fov=29
    if(this.portraits){
      fov=21
      cam.position.set(.75,1.292,-.507)
      look.set(0,1.212,.39)
    } else if(this.style.view===0){
      cam.position.set(1.97,1.302,.816)
      look.set(0,.932,.026)
      fov=29.3
    } else if(this.style.view===3){
      cam.position.set(2.93,1.495,2.22)
      look.set(0,.747,-.429)
      fov=33
    } else if(this.style.view===2){
      cam.position.set(0,2.14,.034)
      look.set(0,.743,-.019)
      fov=2*Math.atan(1.34/(2*1.397*aspect))*180/Math.PI
    } else {
      // Smooth extrema favour the widest hand positions without a sudden
      // zoom when a large jump enters the shot. Sample at absolute times:
      // random seeks, live playback and exported frames must match.
      const span=1.16, k=20
      let left=0,right=0,total=0
      for(let i=Math.ceil((t-span)*24);i<=(t+span)*24;i++){
        const time=i/24
        const {L,R}=wrists(plan,clamp(time,0,plan.song.length))
        const weight=smooth(1-Math.abs(time-t)/span)**3
        left+=weight*Math.exp(-k*L.x)
        right+=weight*Math.exp(k*R.x)
        total+=weight
      }
      const low=-Math.log(left/total)/k,high=Math.log(right/total)/k
      const x=(low+high)*.5,extra=(high-low)*.5-.104
      const widen=.79*(extra+Math.hypot(extra,.022))
      look.set(x,.755,-.025)
      cam.position.set(x+.16+widen*.063,1.24+widen*1.36,.195+widen*.30)
      fov=34.5
    }
    if(aspect<1.62 && this.style.view!==2 && !this.portraits)
      fov*=Math.min(1.64,Math.pow(1.62/aspect,.67))
    const v=cam.position.sub(look)
    const distance=v.length()/this.zoom
    const azimuth=Math.atan2(v.x,v.z)+this.angle
    const alt=clamp(Math.asin(v.y/v.length())+this.altitude,.025,Math.PI/2-.019)
    v.set(Math.sin(azimuth)*Math.cos(alt),Math.sin(alt),Math.cos(azimuth)*Math.cos(alt)).multiplyScalar(distance).add(look)
    cam.fov=fov
    cam.lookAt(look)
    cam.updateProjectionMatrix()
  }

  // Draw annotations in a separate camera pass. Callouts never enter the
  // fallboard reflection, and their ends stay tied to the moving real keys.
  private annotate(){
    const {width,height}=this.canvas
    const w=clamp(height*.107,Math.min(55,width*.118),122),h=w*.375
    const margin=w*.56
    const anchors=this.lastStates.flatMap((state,i)=>{
      if(!state?.down)return []
      const key=this.rig.keyObjects[i]
      const p=new Vector3(0,.001,keys[i].pivot-(keys[i].black?.104:.083))
      p.applyMatrix4(key.matrixWorld).project(this.camera)
      if(Math.abs(p.x)>1 || Math.abs(p.y)>1 || Math.abs(p.z)>1)return []
      return [{x:(p.x+1)*width/2,y:(p.y+1)*height/2,n:state.n}]
    }).sort((a,b)=>a.x-b.x).slice(0,this.labels.length)
    const occupied:{x:number,y:number}[]=[]
    const attr=this.leaders.geometry.attributes
    let count=0
    for(const {n,x,y} of anchors){
      const center=clamp(x,margin,width-margin)
      const base=clamp(y+1.84*h,h,height-.82*h)
      let best=Infinity,cx=center,cy=base
      for(const off of [0,-.56,.56,-1.12,1.12,-1.68,1.68,-2.24,2.24]){
        const px=clamp(center+w*off,margin,width-margin)
        for(const dy of [0,1,2,3,4,-1,-3,-4,-5,-6]){
          const py=clamp(base+h*dy*1.12,h*.71,height-h*.71)
          const shift=Math.abs(px-x)/w
          const cost=shift*3.5+Math.abs(dy)+Number(dy<0)*2
          if(cost>=best || Math.abs(py-y)<h*.72)continue
          if(occupied.some(a=>Math.abs(a.x-px)<w*1.045 && Math.abs(a.y-py)<h*1.06))continue
          best=cost;cx=px;cy=py
        }
      }
      const label=this.labels[count]
      label.draw(pitch(n.midi)+(n.finger>=0?' '+n.side+(n.finger+1):''),highlight[n.side])
      label.sprite.visible=true
      label.sprite.position.set(cx,cy,0)
      label.sprite.scale.set(w,h,1)
      occupied.push({x:cx,y:cy})
      const color=this.colours[n.side]
      attr.position.setXYZ(count*2,x,y,0)
      attr.position.setXYZ(count*2+1,cx,cy,0)
      for(let j=0;j<2;j++)attr.color.setXYZ(count*2+j,color.r,color.g,color.b)
      ++count
    }
    for(let i=count;i<this.labels.length;i++) this.labels[i].sprite.visible=false
    if(!count)return
    attr.position.needsUpdate=attr.color.needsUpdate=true
    this.leaders.geometry.setDrawRange(0,count*2)
    this.renderer.autoClear=false
    this.renderer.render(this.captions,this.overlay)
    this.renderer.autoClear=true
  }

  render(plan:Plan,t:number) {
    if(!this.rig) return []
    const style=this.style
    if(this.artist!==style.artist){
      this.artist=style.artist
      for(const mat of this.materials) if(shades[mat.name]) mat.color.set(shades[mat.name][this.artist])
      this.rig.look(this.artist)
      this.last=-1
    }
    if(this.last!==t || plan!==this.lastPlan){
      this.lastPlan=plan
      this.last=t
      this.lastStates=this.rig.pose(plan,t)
    }
    this.keys.forEach((mat,i)=>{
      const state=this.lastStates[i]
      mat.emissiveIntensity=state?.down && style.highlight? state.press*(keys[i].black?.74:.36):0
      const original=keys[i].black?0x262331:0xfff9ee
      mat.color.set(original)
      if(state?.down && style.highlight){
        const col=this.colours[state.n.side]
        mat.emissive.copy(col)
        mat.color.lerp(col,.98*state.press)
      }
    })
    const geo=this.glints.geometry,attr=geo.attributes.position,colors=geo.attributes.color
    let j=0
    if(style.particles){
      for(let i=upper(plan.strikes,t-.86,n=>n.at);i<plan.strikes.length && j<attr.count;++i){
        const n=plan.strikes[i], age=t-n.at
        if(age<0) break
        const k=keyOf(n.midi)
        const color=this.colours[n.side]
        for(let f=0;f<8 && j<attr.count;f++){
          const a=f*90.43+i*14.6
          const dt=age-f*.024
          if(dt<0) break
          const power=Math.max(0,1-dt/.61)
          const gain=power*(1.4+Math.sin(21*dt+a))
          attr.setXYZ(j,k.x+Math.cos(a)*(.004+.021*dt),k.top+.004+dt*(.158+.071*Math.sin(a*3)), -.095+.019*Math.sin(a))
          colors.setXYZ(j++,color.r*gain,color.g*gain,color.b*gain)
        }
      }
    }
    attr.needsUpdate=colors.needsUpdate=true
    geo.setDrawRange(0,j)
    this.frame(t,plan)
    this.room.update(t,this.camera.aspect,this.angle,style.particles)
    this.renderer.render(this.scene,this.camera)
    if(style.labels)this.annotate()
    return this.lastStates
  }
}
