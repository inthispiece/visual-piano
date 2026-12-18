import { t, UserError } from '../i18n'
import {
  BackSide, Color, CubeCamera, CylinderGeometry, DirectionalLight, EquirectangularReflectionMapping,
  HalfFloatType, MeshBasicMaterial, WebGLCubeRenderTarget,
  HemisphereLight, Mesh, MeshStandardMaterial, MirroredRepeatWrapping, PlaneGeometry,
  RepeatWrapping, Scene, ShaderMaterial, SRGBColorSpace, Texture, TextureLoader, WebGLRenderer
} from 'three'
import { penumbra } from './penumbra'
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js'

export const rooms=[
  {name:'walnut' as const,id:'studio',hdr:'softbox',bottom:.492,height:.191,angle:1.254,wall:.92,
    key:0xfff4e8,keyPower:2.86,rim:0xffd6ad,rimPower:1.48,fill:0xc7d8ff,fillPower:.27,
    sky:0xe3efff,ground:0x895b48,hemi:.195,indirect:.26,rotation:.82,floor:0x9b6848},
  {name:'lakeside' as const,id:'salon',hdr:'daylight',bottom:.264,height:.137,angle:1.13,wall:1.68,
    key:0xfff6e9,keyPower:1.26,rim:0xfff7df,rimPower:2.28,fill:0xcddfff,fillPower:.51,
    sky:0xe6f0ff,ground:0xc09c7f,hemi:.36,indirect:.34,rotation:.15,floor:0xe6c9ab},
  {name:'theater' as const,id:'auditorium',hdr:'softbox',bottom:.30,height:.168,angle:1.453,wall:.95,
    key:0xffe7d7,keyPower:2.63,rim:0xffbd7d,rimPower:3.35,fill:0xc1cff5,fillPower:.441,
    sky:0xffecd7,ground:0x773729,hemi:.125,indirect:.24,rotation:2.56,floor:0x865637}
]

const base=(import.meta.env?.BASE_URL??'./')+'stage/'
export const loadMap=async(name:string,albedo=true)=>{
  const tex=await new TextureLoader().loadAsync(base+name+'.webp')
  if(albedo)tex.colorSpace=SRGBColorSpace
  tex.wrapS=tex.wrapT=RepeatWrapping
  tex.anisotropy=4
  return tex
}

// The matte is only the distant architecture. It is projected onto a
// cylindrical wall in world space, behind a real floor and near-field props.
function surroundings(){
  const material=new ShaderMaterial({
    side:BackSide,
    uniforms:{plate:{value:null},bottom:{value:0},slope:{value:0},center:{value:0},exposure:{value:1}},
    vertexShader:`
      varying vec3 point;
      void main(){
        point=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(point,1.);
      }`,
    fragmentShader:`
      varying vec3 point;
      uniform sampler2D plate;
      uniform float bottom,slope,center,exposure;
      void main(){
        float a=center-atan(-point.x,-point.z);
        a=atan(sin(a),cos(a));
        vec2 uv=vec2(.50+.585*a,bottom+slope*(point.y+3.25));
        vec3 c=texture2D(plate,uv).rgb;
        c*=exposure*(1.-.57*smoothstep(.71,1.62,abs(a)));
        // Recover the bright cores of the practical lamps in linear space.
        c*=1.+2.8*smoothstep(.43,.96,c.r)*smoothstep(.15,.64,c.g);
        gl_FragColor=vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  })
  const wall=new Mesh(new CylinderGeometry(4.65,4.65,6.5,112,1,true),material)
  wall.position.y=3.25
  wall.name='Scoring room'
  return wall
}

export class Room {
  private scene:Scene
  private renderer:WebGLRenderer
  private roomMap=new WebGLCubeRenderTarget(256,{type:HalfFloatType})
  private silver:MeshStandardMaterial[]=[]
  private floor:Mesh
  private hemi=new HemisphereLight()
  private key=new DirectionalLight()
  readonly preview={value:0}
  quality(level:number){
    if(this.preview.value===level)return
    this.preview.value=level
    const size=Math.min(this.renderer.capabilities.maxTextureSize,[2048,1536,1024,896][level])
    const sh=this.key.shadow
    sh.mapSize.set(size,size)
    sh.map?.setSize(size,size)
  }
  private rim=new DirectionalLight()
  private fill=new DirectionalLight()
  private ground=new MeshStandardMaterial({roughness:.91,metalness:.005})
  private wall=surroundings()
  private plates=new Map<number,Promise<Texture>>()
  private skies=new Map<string,Promise<Texture>>()
  private parquet:Promise<void>
  private selected=-1
  index=0

  constructor(scene:Scene,renderer:WebGLRenderer) {
    this.scene=scene
    this.renderer=renderer
    this.key.position.set(1.84,3.18,-.59)
    this.key.target.position.set(0,.85,.02)
    this.key.castShadow=true
    const sh=this.key.shadow
    Object.assign(sh.camera,{left:-1.15,right:1.15,top:1.28,bottom:-1.21,near:.50,far:5.95})
    sh.camera.updateProjectionMatrix()
    const size=Math.min(renderer.capabilities.maxTextureSize,2048)
    sh.mapSize.set(size,size)
    sh.normalBias=.00074
    sh.bias=-.00010
    sh.radius=2.25
    this.rim.position.set(-2.45,2.05,.84)
    this.rim.target.position.set(0,1.08,.21)
    this.fill.position.set(.074,1.69,-2.74)
    scene.add(this.key,this.key.target,this.hemi,this.rim,this.rim.target,this.fill,this.wall)
    const floor=this.floor=new Mesh(new PlaneGeometry(11,11),this.ground)
    floor.name='Parquet'
    floor.receiveShadow=true
    floor.rotation.set(-Math.PI/2,0,.24)
    scene.add(floor)
    for(const item of [floor,this.wall,this.key,this.fill,this.hemi,this.rim]){
      item.layers.enable(2);item.layers.enable(3)
    }
    this.parquet=Promise.all([loadMap('floor'),loadMap('floor-n',false),loadMap('floor-r',false)])
      .then(([oak,grain,roughness])=>{
        for(const t of [oak,grain,roughness]) t.repeat.set(6.42,6.42)
        Object.assign(this.ground,{map:oak,normalMap:grain,roughnessMap:roughness})
        this.ground.normalScale.set(.39,.39)
        this.ground.needsUpdate=true
      })
    // Soft penumbra under the case and seat, including all seven feet.
    this.ground.onBeforeCompile=shader=>{
      shader.vertexShader='varying vec3 parquetPos;\n'+shader.vertexShader.replace(
        '#include <project_vertex>', '#include <project_vertex>\nparquetPos=(modelMatrix*vec4(position,1.)).xyz;')
      shader.fragmentShader=`
        varying vec3 parquetPos;
        float shadowBelow(vec2 xy,vec2 extent){
          vec2 d=xy/extent;
          return exp(-dot(d,d));
        }
      `+shader.fragmentShader.replace('#include <opaque_fragment>',`
        vec2 p=parquetPos.xz;
        float ao=.64*shadowBelow(p-vec2(-.13,-.74),vec2(.72,1.13))
          +.68*shadowBelow(p-vec2(0.,.45),vec2(.47,.49));
        vec2 feet=abs(p-vec2(.0,.492))-vec2(.242,.125);
        ao+=.52*shadowBelow(feet,vec2(.063))+.7*shadowBelow(p-vec2(-.36,-1.837),vec2(.083));
        ao+=.68*shadowBelow(vec2(abs(p.x)-.607,p.y+.198),vec2(.083));
        outgoingLight*=max(.035,1.-ao)*(1.-.80*smoothstep(1.25,4.56,length(p)));
        #include <opaque_fragment>`)
    }
    penumbra([this.ground],this.preview)
  }

  // The scene HDRI lights the performers. Polished ebony and brass also
  // see the actual room, parquet and studio light sources in reflection.
  surfaces(all:MeshStandardMaterial[]){
    const captured=this.silver.length>0
    this.silver=all.filter(m=>['Lacquer','Brass','Gold','Wire','Copper','Mahogany'].includes(m.name))
    if(captured)this.bind()
    else this.capture()
  }
  private capture(){
    const scene=new Scene()
    scene.background=this.scene.background
    scene.environment=this.scene.environment
    scene.environmentIntensity=this.scene.environmentIntensity
    scene.environmentRotation.copy(this.scene.environmentRotation)
    scene.add(this.wall.clone(),this.floor.clone(),this.hemi.clone(),this.key.clone(),this.rim.clone())
    const panel=(x:number,y:number,z:number,w:number,h:number,color:number,intensity:number)=>{
      const m=new MeshBasicMaterial({color:new Color(color).multiplyScalar(intensity)})
      const plane=new Mesh(new PlaneGeometry(w,h),m)
      plane.position.set(x,y,z)
      plane.lookAt(0,1,-.62)
      scene.add(plane)
      return ()=>{plane.geometry.dispose();m.dispose()}
    }
    const day=this.index===1
    const lamps=[
      panel(1.57,3.35,-.83,1.2,1.46,0xfff4df,day?2.6:1.61),
      panel(-2.95,2.78,1.51,.52,1.81,day?0xfff6ef:0xffd5a1,day?3.55:2.76),
      panel(-.22,3.91,1.06,2.8,.094,0xffedde,1.77),
      panel(.73,2.45,3.72,3.5,.038,0xffebd3,1.58),
      // Side flags give the high polish readable contour lines even at
      // grazing angles. Only the cabinet and metal see the return cards.
      panel(2.89,.48,-2.34,.043,1.75,0xffddc0,day?1.7:.76),
      panel(2.89,.48,-2.57,.148,1.75,0xe9eeff,day?1.2:.32),
      panel(3.05,.58,-1.41,.77,1.68,day?0xf6eeea:0xffd7b4,day?.72:.123),
      panel(3.05,.58,-1.9,.031,1.68,0xffedd8,day?1.66:.88),
      panel(2.22,.41,-3.62,.184,1.36,0xffdeaf,day?.64:.18)
    ]
    const camera=new CubeCamera(.05,18,this.roomMap)
    camera.position.set(0,1.05,-.66)
    camera.update(this.renderer,scene)
    for(const dispose of lamps)dispose()
    this.bind()
  }
  private bind(){
    const day=this.index===1
    for(const m of this.silver){
      m.envMap=this.roomMap.texture
      m.envMapIntensity=m.name==='Lacquer'?(day?.73:1.04):1.68
    }
  }

  async set(index:number) {
    this.selected=index
    const r=rooms[index]
    if(!this.plates.has(index)){
      this.plates.set(index,loadMap(r.id).then(t=>{
        t.wrapS=t.wrapT=MirroredRepeatWrapping
        return t
      }).catch(e=>{this.plates.delete(index);throw e}))
    }
    if(!this.skies.has(r.hdr)){
      this.skies.set(r.hdr,new HDRLoader().loadAsync(base+r.hdr+'.hdr').then(tex=>{
        tex.mapping=EquirectangularReflectionMapping
        return tex
      }).catch(e=>{this.skies.delete(r.hdr);throw e}))
    }
    const [plate,environment]=await Promise.all([this.plates.get(index)!,this.skies.get(r.hdr)!,this.parquet])
      .catch(()=>{throw new UserError(t('roomError'))})
    if(this.selected!==index)return
    this.index=index
    const u=this.wall.material.uniforms
    u.plate.value=plate
    u.center.value=r.angle
    u.bottom.value=r.bottom
    u.slope.value=r.height
    u.exposure.value=r.wall
    this.key.color.set(r.key)
    this.key.intensity=r.keyPower
    this.fill.color.set(r.fill)
    this.fill.intensity=r.fillPower
    this.rim.color.set(r.rim)
    this.rim.intensity=r.rimPower
    this.hemi.color.set(r.sky)
    this.hemi.groundColor.set(r.ground)
    this.hemi.intensity=r.hemi
    this.ground.color.set(r.floor)
    this.scene.environment=environment
    this.scene.environmentRotation.set(0,r.rotation,0)
    this.scene.environmentIntensity=r.indirect
    this.scene.background=new Color(r.ground).multiplyScalar(.09)
    if(this.silver.length)this.capture()
  }
}
