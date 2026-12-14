import {
  AdditiveBlending, BackSide, BoxGeometry, BufferGeometry, CanvasTexture, Color,
  DirectionalLight, Float32BufferAttribute, Group, HemisphereLight, LinearFilter, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, PlaneGeometry, PMREMGenerator, Points, PointsMaterial,
  RepeatWrapping, Scene, ShaderMaterial, SRGBColorSpace, Texture, TextureLoader, WebGLRenderer
} from 'three'

export const rooms=[
  {name:'月夜海湾',id:'night',sky:'#d8caff',ground:'#bc879f',key:'#ffe0c4',rim:'#ffa98d',fill:'#b7bfff',veil:'#201b43',frame:'#302942',power:1},
  {name:'湖畔晨光',id:'day',sky:'#fff7ea',ground:'#dcba9c',key:'#fff3de',rim:'#fff8cc',fill:'#cdf2ff',veil:'#e7d7bb',frame:'#be9c73',power:1.17},
  {name:'古典剧院',id:'hall',sky:'#ffdeaf',ground:'#bb6c66',key:'#fff0d0',rim:'#ffb455',fill:'#f5caca',veil:'#481320',frame:'#6b3021',power:1}
]

function radial(){
  const c=document.createElement('canvas')
  c.width=c.height=96
  const ctx=c.getContext('2d')!
  const g=ctx.createRadialGradient(48,48,0,48,48,48)
  for(const [n,v] of [[0,1],[.13,.83],[.28,.23],[.64,.06],[1,0]]) g.addColorStop(n,'rgba(255,255,255,'+v+')')
  ctx.fillStyle=g
  ctx.fillRect(0,0,96,96)
  return new CanvasTexture(c)
}

function sheen(renderer:WebGLRenderer) {
  // A studio light tent for the black lacquer. Kept separate from the scenic backdrop.
  const env=new Scene()
  const shell=new Mesh(new BoxGeometry(12,10,12),new MeshBasicMaterial({side:BackSide,color:0x302e45}))
  env.add(shell)
  function panel(x:number,y:number,z:number,w:number,h:number,d:number, color:number,intensity:number){
    const lamp=new Mesh(new BoxGeometry(w,h,d),new MeshBasicMaterial({color:new Color(color).multiplyScalar(intensity)}))
    lamp.position.set(x,y,z)
    env.add(lamp)
  }
  panel(1.6,3.8,0,3.5,.1,3,0xffe8d4,1.6)
  panel(0,-3,1.4,6,.1,3,0x9d735b,.44)
  panel(0,.7,5,8,2.4,.1,0x9180ba,.48)
  panel(0,2.17,5,7,.12,.1,0xffcfa9,1.25)
  panel(0,.9,-5,7,1.55,.1,0x8575b4,.57)
  for(let i=-3;i<=3;i++){
    panel(-5,1.3,i*1.48,.1,3.7,1.36,0xd6cfff,1.24)
    panel(-5,.2,i*1.48,.12,.21,1.38,0xffb289,2.4)
    panel(5,.75,i*1.79,.1,3,.13,0xffeec4,1.04)
  }
  const pmrem=new PMREMGenerator(renderer)
  const map=pmrem.fromScene(env,.025,.1,30)
  for(const obj of env.children) {
    const m=obj as Mesh<BoxGeometry,MeshBasicMaterial>
    m.geometry.dispose()
    m.material.dispose()
  }
  pmrem.dispose()
  return map.texture
}

function curtain(z:number,side:number,material:MeshStandardMaterial){
  const geo=new PlaneGeometry(1,1,112,32)
  const p=geo.attributes.position
  for(let i=0;i<p.count;i++){
    const u=p.getX(i)+.5, v=p.getY(i)+.5
    const phase=31*u+1.85*v+.4*Math.sin(u*12-v*4)
    const w=(.5+.32*Math.cos(v*6)+.24*v)
    p.setXYZ(i,-1.735+.087*Math.cos(phase)+.028*Math.cos(phase*2),
      v*3.72+.013*Math.sin(phase),z+side*(u*w-.14*Math.cos(v*6.8)))
  }
  geo.computeVertexNormals()
  const o=new Mesh(geo,material)
  o.receiveShadow=true
  return o
}

export class Room {
  private scene:Scene
  private hemi=new HemisphereLight()
  private key=new DirectionalLight()
  private rim=new DirectionalLight()
  private fill=new DirectionalLight()
  private veil=new MeshStandardMaterial({side:2,roughness:.8})
  private metal=new MeshStandardMaterial({metalness:.55,roughness:.32})
  private wood=new MeshStandardMaterial({roughness:.28,metalness:.28})
  private windows=new Group()
  private motes: Points
  private sky:ShaderMaterial
  private surfaces=new Map<number,Promise<Texture>>()
  private selected=-1
  index=0

  constructor(scene:Scene,renderer:WebGLRenderer) {
    this.scene=scene
    scene.environment=sheen(renderer)
    scene.environmentIntensity=.36
    this.key.position.set(1.18,2.98,-1.52)
    this.key.target.position.set(0,.84,.08)
    this.key.castShadow=true
    Object.assign(this.key.shadow.camera,{left:-1,right:1,top:1,bottom:-1,near:.65,far:5.5})
    this.key.shadow.camera.updateProjectionMatrix()
    this.key.shadow.mapSize.set(1536,1536)
    this.key.shadow.normalBias=.0012
    this.key.shadow.bias=-.00013
    this.key.shadow.radius=2.5
    this.rim.position.set(-2.8,2.18,1.2)
    this.rim.target.position.set(0,.96,0)
    this.fill.position.set(1.4,1.34,2.72)
    scene.add(this.key,this.key.target,this.hemi,this.rim,this.rim.target,this.fill,this.windows)
    this.sky=new ShaderMaterial({
      uniforms:{image:{value:null},aspect:{value:1.778},offset:{value:0},exposure:{value:1}},
      depthTest:false,depthWrite:false,toneMapped:false,
      vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,1.,1.);}',
      fragmentShader:`
      uniform sampler2D image;
      uniform float aspect,offset,exposure;
      varying vec2 vUv;
      void main(){
        vec2 p=(vUv-.5)*vec2(min(aspect/1.778,1.),min(1.778/aspect,1.));
        vec3 c=texture2D(image,p*vec2(.82,.76)+vec2(.625+offset,.405)).rgb;
        gl_FragColor=vec4(c * exposure * (1.-.35*dot(p,p)),1.);
        #include <colorspace_fragment>
      }`
    })
    const backdrop=new Mesh(new PlaneGeometry(2,2),this.sky)
    backdrop.frustumCulled=false
    backdrop.renderOrder=-100
    scene.add(backdrop)
    const box=(parent:Group|Scene,x:number,y:number,z:number,w:number,h:number,d:number,mat:MeshStandardMaterial)=>{
      const m=new Mesh(new BoxGeometry(w,h,d),mat)
      m.position.set(x,y,z)
      m.receiveShadow=true
      parent.add(m)
      return m
    }
    const trim=new MeshStandardMaterial({color:0xbb8050,metalness:.77,roughness:.33})
    box(scene,1.5,-.025,1.12,7,.05,7.84,this.wood)
    for(let i=-2;i<5;i++){
      const z=i*1.12-.59
      box(this.windows,-2,1.85,z,.071,3.7,.043,this.metal)
      box(this.windows,-1.961,1.85,z-.018,.008,3.7,.003,trim)
    }
    box(this.windows,-2,.125,1.12,.16,.25,7.84,this.metal)
    box(this.windows,-1.975,.25,1.12,.166,.025,7.84,trim)
    box(this.windows,-2,.59,1.12,.026,.013,7.84,trim)
    for(let i=0;i<7;i++){
      box(this.windows,-1.97+i*1.12,1.85,-2.80,.043,3.7,.071,this.metal)
    }
    box(this.windows,1.50,.125,-2.80,7,.25,.16,this.metal)
    box(this.windows,1.50,.25,-2.76,7,.025,.21,trim)
    box(this.windows,1.50,.59,-2.758,7,.013,.026,trim)
    for(const s of [-1,1]) scene.add(curtain(s===1?.851:-2.16,s,this.veil))
    const stars=new BufferGeometry()
    const coords:number[]=[]
    let state=341
    const rand=()=> (state=state*16807%2147483647)/2147483647
    for(let j=0;j<570;j++) coords.push(rand()*2.35-1.94,rand()*2.48,rand()*4.65-3.22)
    stars.setAttribute('position',new Float32BufferAttribute(coords,3))
    const mat=new PointsMaterial({map:radial(),size:.020,color:0xffe0ac,transparent:true,
      opacity:.84,depthWrite:false,blending:AdditiveBlending,toneMapped:false})
    this.motes=new Points(stars,mat)
    this.motes.frustumCulled=false
    scene.add(this.motes)
  }

  async set(index:number){
    this.selected=index
    const style=rooms[index]
    if(!this.surfaces.has(index)){
      this.surfaces.set(index,new TextureLoader().loadAsync(import.meta.env.BASE_URL+'stage/'+style.id+'.webp').catch(()=>{
        this.surfaces.delete(index)
        throw new Error('未能载入场景，请检查网络后重试。')
      }))
    }
    const tex=await this.surfaces.get(index)!
    if(index!==this.selected) return
    this.index=index
    tex.colorSpace=SRGBColorSpace
    tex.magFilter=LinearFilter
    tex.wrapS=RepeatWrapping
    this.sky.uniforms.image.value=tex
    this.sky.uniforms.exposure.value=[.85,.88,.84][index]
    this.hemi.color.set(style.sky)
    this.hemi.groundColor.set(style.ground)
    this.hemi.intensity=1.04*style.power
    this.key.color.set(style.key)
    this.key.intensity=1.82*style.power
    this.rim.color.set(style.rim)
    this.rim.intensity=3.26
    this.fill.color.set(style.fill)
    this.fill.intensity=.91
    this.veil.color.set(style.veil)
    this.metal.color.set(style.frame)
    this.wood.color.set([0x281933,0x906342,0x522319][index])
    this.windows.visible=index!==2
    this.scene.environmentIntensity=index===1?.7:.51
  }

  update(t:number,aspect:number,orbit:number,particles:boolean){
    this.sky.uniforms.aspect.value=aspect
    this.sky.uniforms.offset.value=Math.sin(orbit)*.032
    this.motes.visible=particles
    this.motes.position.set(.03*Math.cos(t*.31),.078*Math.sin(.35*t),.058*Math.sin(.3*t))
    this.motes.rotation.y=.07*Math.cos(t*.16)
  }
}
