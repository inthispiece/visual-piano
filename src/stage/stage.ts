import {
  ACESFilmicToneMapping, BufferGeometry, CanvasTexture, Color, Float32BufferAttribute,
  MeshStandardMaterial, Object3D, PCFSoftShadowMap, PerspectiveCamera,
  LineBasicMaterial, LineSegments, OrthographicCamera, Scene, Sprite,
  SpriteMaterial, SRGBColorSpace, Vector3, WebGLRenderer
} from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { lacquer } from './lacquer'
import { gunzipSync } from 'fflate'
import { Preview } from './preview'
import { keybed } from './keybed'
import { Rig } from './rig'
import { contactShadows } from './contact'
import { Lens } from './lens'
import { penumbra } from './penumbra'
import { loadMap, Room } from './room'
import { dress, maps, shades } from './surfaces'
import { compose, type Exposure } from './camera'
import { type Plan } from '../music/fingering'
import { clamp, keys, pitch } from '../music/score'

export const views=['sideView','handsView','topView','wideView','director'] as const
export const artists=['xinglan','jingchen','xueyin'] as const
export const highlight={L:'#79ccff',R:'#c7a0ff'}
export type Appearance={artist:number,room:number,view:number,highlight:boolean,depth:boolean,labels:boolean}
export const defaults:Appearance={artist:0,room:0,view:0,highlight:true,depth:true,labels:false}

declare const __STAGE_FILES__:{file:string,size:number}[]
const parts=import.meta.env.PROD?__STAGE_FILES__:[]
type Progress=(percent:number)=>void

async function download(index:number,progress?:Progress,retry=true):Promise<Uint8Array>{
  const part=parts[index]
  const url=import.meta.env.BASE_URL+(part?.file??'stage/concert.glb.gz')
  try{
    const res=await fetch(url,{cache:retry?'default':'reload'})
    if(!res.ok)throw new Error('无法载入 Blender 模型，请刷新重试。')
    if(!res.body || !progress || !part)return new Uint8Array(await res.arrayBuffer())
    const reader=res.body.getReader()
    const chunks:Uint8Array[]=[]
    let size=0,previous=-1
    for(;;){
      const {done,value}=await reader.read()
      if(done)break
      size+=value.byteLength
      chunks.push(value)
      const next=Math.min(99,Math.floor(100*size/part.size))
      if(next!==previous)progress(next)
      previous=next
    }
    const data=new Uint8Array(size)
    let offset=0
    for(const chunk of chunks){data.set(chunk,offset);offset+=chunk.byteLength}
    if(data[0]===31 && data[1]===139 && size!==part.size)
      throw new Error('模型下载不完整，请刷新重试。')
    progress(100)
    return data
  }catch(e){
    if(retry && navigator.onLine)return download(index,progress,false)
    throw e
  }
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
  private materials: MeshStandardMaterial[]=[]
  private atlas!:Awaited<ReturnType<typeof maps>>
  private portraitsInFlight=new Map<number,Promise<void>>()
  private rig!:Rig
  private microphones!:Object3D
  private lens:Lens
  private shade!:()=>void
  private updateKeys!:()=>void
  private reflection!:ReturnType<typeof lacquer>
  private labels=Array.from({length:12},makeLabel)
  private captions=new Scene()
  private overlay=new OrthographicCamera(0,1,1,0,.1,10)
  private leaders=new LineSegments(new BufferGeometry(),
    new LineBasicMaterial({vertexColors:true,toneMapped:false,transparent:true,opacity:.87,depthTest:false}))
  private colours={L:new Color(highlight.L),R:new Color(highlight.R)}
  private last=-1
  private artist=-1
  private lastPlan?:Plan
  private lastStates:ReturnType<Rig['pose']>=[]
  private angle=0
  private altitude=0
  private zoom=1
  private portraits=false
  style={...defaults}
  private playback=new Preview()
  live=0

  constructor(canvas:HTMLCanvasElement){
    this.canvas=canvas
    this.renderer=new WebGLRenderer({canvas,antialias:false,alpha:false,powerPreference:'high-performance',preserveDrawingBuffer:true})
    this.renderer.shadowMap.enabled=true
    this.renderer.shadowMap.type=PCFSoftShadowMap
    this.renderer.toneMapping=ACESFilmicToneMapping
    this.renderer.toneMappingExposure=.94
    this.lens=new Lens(this.renderer)
    this.renderer.setClearColor(0x161420)
    this.room=new Room(this.scene,this.renderer)
    this.overlay.position.z=4
    this.leaders.geometry.setAttribute('position',new Float32BufferAttribute(new Float32Array(this.labels.length*6),3))
    this.leaders.geometry.setAttribute('color',new Float32BufferAttribute(new Float32Array(this.labels.length*6),3))
    this.leaders.frustumCulled=false
    this.captions.add(this.leaders)
    for(const l of this.labels)this.captions.add(l.sprite)
  }

  async init(progress?:Progress){
    const [root,materials]=await Promise.all([this.load(0,progress),maps(parts.length>0),this.room.set(this.style.room)])
    this.atlas=materials
    this.materials=dress(root,materials)
    this.scene.add(root)
    this.microphones=root.getObjectByName('StudioPair')!
    this.reflection=lacquer(root,this.camera)
    this.room.surfaces(this.materials)
    this.shade=contactShadows(root,this.materials)
    penumbra(this.materials,this.room.preview)
    this.rig=new Rig(root)
    this.updateKeys=keybed(this.rig.keyObjects)
    await this.playback.prepare(root)
  }

  private async load(index:number,progress?:Progress):Promise<Object3D>{
    const bytes=await download(index,progress)
    const data=(bytes[0]===31 && bytes[1]===139)?gunzipSync(bytes):bytes
    const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
    const gltf=await loader.parseAsync(data.buffer as ArrayBuffer,'')
    return gltf.scene
  }

  // Keep the seated performer visible while a different portrait downloads.
  // Repeated clicks share one request. Nothing mutates the current selection
  // until the caller confirms this is still the desired artist.
  async prepareArtist(index:number){
    const pending=this.portraitsInFlight.get(index)
    if(pending)return pending
    if(this.atlas.face[index])return
    const task=Promise.all([this.load(index),loadMap('face-'+index)]).then(async ([root,face])=>{
      face.flipY=false
      this.atlas.face[index]=face
      const extra=dress(root,this.atlas)
      penumbra(extra,this.room.preview)
      const actor=root.getObjectByName('Actor'+index)!
      await this.playback.prepare(actor)
      this.rig.addPortrait(index,actor)
      this.materials.push(...extra)
      this.room.surfaces(this.materials)
    }).catch(error=>{
      this.atlas.face[index]=null
      throw error
    }).finally(()=>this.portraitsInFlight.delete(index))
    this.portraitsInFlight.set(index,task)
    return task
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

  endExposure(){this.lens.release()}

  render(plan:Plan,t:number,sample?:Exposure) {
    if(!this.rig) return []
    const style=this.style
    const preview=sample?0:this.live
    this.room.quality(preview)
    if(this.artist!==style.artist){
      this.artist=style.artist
      for(const mat of this.materials) if(shades[mat.name]) mat.color.set(shades[mat.name][this.artist])
      this.rig.look(this.artist)
      this.last=-1
    }
    const {focus,aperture,detail}=compose(this.camera,plan,t,style.view,this.portraits,
      this.angle,this.altitude,this.zoom)
    // The face is outside both cameras in the close shots. Repose on
    // switching to a wide view, including when paused on the same frame.
    if(this.last!==t || plan!==this.lastPlan || (!detail&&!this.rig.head.visible)){
      this.lastPlan=plan
      this.last=t
      this.lastStates=this.rig.pose(plan,t,detail)
      this.updateKeys()
      this.shade()
    }
    // The keys only rotate. Colour feedback belongs to the separate DOM piano.
    this.microphones.visible=this.room.index===0
    if(sample){
      const m=this.camera.projectionMatrix
      m.elements[8]+=2*sample.x/this.canvas.width
      m.elements[9]+=2*sample.y/this.canvas.height
      this.camera.projectionMatrixInverse.copy(m).invert()
    }
    this.rig.head.visible=!detail
    this.reflection.update(detail,this.portraits,this.adjusted,preview)
    try{
      if(preview)this.playback.begin(this.camera)
      this.lens.render(this.scene,this.camera,focus,style.depth?aperture:0,sample,preview)
    }finally{
      if(preview)this.playback.end()
    }
    if(style.labels && (!sample||sample.index===4))this.annotate()
    return this.lastStates
  }
}
