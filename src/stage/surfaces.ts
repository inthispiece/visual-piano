import {
  Color, DataTexture, DoubleSide, Float32BufferAttribute, LinearFilter, LinearMipmapLinearFilter, Mesh,
  MeshPhysicalMaterial, MeshStandardMaterial, Object3D, RepeatWrapping
} from 'three'
import { clamp, smooth } from '../music/score'
import { loadMap } from './room'

export const shades: Record<string,string[]> = {
  Dress:['#17212e','#13181e','#641d2c'],Satin:['#262f41','#201e25','#882d42'],
  Braid:['#403f41','#292722','#692539'],
  Skin:['#d5a087','#bc866d','#c38d73'],Nail:['#d89787','#c28c7e','#d59989']
}

// The fine-scale maps are deterministic and tile over curved surfaces. They
// carry spatial detail smaller than one edge of the deforming meshes.
function detail(size:number,fn:(x:number,y:number,rand:()=>number)=>number[]){
  const data=new Uint8Array(size*size*4)
  let seed=42
  const random=()=> (seed=seed*16807%2147483647)/2147483647
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const rgb=fn(x,y,random)
    for(let k=0;k<3;k++)data[4*(y*size+x)+k]=Math.round(255*clamp(rgb[k]))
    data[4*(y*size+x)+3]=255
  }
  const tex=new DataTexture(data,size,size)
  tex.wrapS=tex.wrapT=RepeatWrapping
  tex.generateMipmaps=true
  tex.anisotropy=4
  tex.magFilter=LinearFilter
  tex.minFilter=LinearMipmapLinearFilter
  tex.needsUpdate=true
  return tex
}
export function iris(){
  const image=detail(256,(x,y,rand)=>{
    const u=(x-127.5)/8, v=(157-y)/8,rad=Math.hypot(u,v)
    const angle=Math.atan2(v,u)
    const fib=.045*Math.sin(angle*89+rad)+.056*Math.sin(angle*121)+.052*(rand()-.5)
    const gradient=smooth((rad-2)/1.7)*(1-smooth((rad-4.3)/1.54))
    const c=new Color(0x221715)
    if(rad<2.75)c.set(0x0b0807)
    else if(rad<6.1)c.setRGB(.014+(.122+fib)*gradient,.008+.042*gradient,.007+.022*gradient)
    else c.set(0xdfc6b3).lerp(new Color(0xc38772),smooth((rad-6)/6))
    c.multiplyScalar((1-.74*smooth((v+.2)/5.7))*(.77+.22*rand()))
    return [c.r,c.g,c.b]
  })
  return image
}

export function hair(){
  return detail(512,(x,y,rand)=>{
    const phase=Math.PI*2*y/512
    const u=x+1.1*Math.sin(phase+Math.sin(x*.129))+1.7*Math.sin(phase*2)
    const a=.49+.13*Math.sin(u*1.81)+.12*Math.cos(u*.162+1.1)+.05*Math.sin(u*.68)
      +.12*(rand()-.5)+.055*Math.sin(phase*6+u*.32)
    return [a,a*.95,a*.93]
  })
}

function loftColor(mesh:Mesh,mat:MeshStandardMaterial){
  const loft=mesh.geometry.attributes._loft
  const colors=new Float32Array(loft.count*3)
  const nail=mesh.name.startsWith('Nail'),digit=mesh.name.startsWith('Digit')
  const palm=mesh.name.startsWith('Palm')
  const side=mesh.name.includes('L')?-1:1
  for(let i=0;i<loft.count;i++){
    const t=loft.getX(i),u=loft.getY(i)*side,v=loft.getZ(i)
    const gaussian=(x:number,width:number)=>Math.exp(-((x/width)**2))
    if(nail){
      const tip=smooth((t-.931+.011*Math.cos(u*620))/.019)
      const moon=gaussian(t-.784,.021)*gaussian(u,.0031)*.33
      const bed=(1-.19*gaussian(t-.769,.011))*(1-.25*smooth((Math.abs(u)-.0028)/.0034))
      colors.set([bed+tip*.34+moon,bed*.93+tip*1.06+moon*.75,bed*.97+tip*.865+moon*.78],3*i)
    }else if(digit){
      const joints=gaussian(t-.437,.071)+gaussian(t-.708,.05)
      const crease=(at:number)=>gaussian(t-at+.008*Math.cos(u*470),.011)
      const wrinkles=(crease(.421)+crease(.462)+crease(.707)+crease(.753))
        *smooth((v+.001)/.006)
      const pad=smooth((t-.70)/.214)
      const occlusion=1-.079*gaussian(t,.20)-.07*joints-.14*wrinkles-.09*smooth(-v/.004)
      colors.set([occlusion,occlusion*(1-.15*joints-.24*pad),occlusion*(1-.13*joints-.16*pad)],3*i)
    }else{
      const dorsal=smooth(v/.009)
      const knuckles=palm?gaussian(t-.878,.15)*dorsal:0
      const tendon=(palm?.94:gaussian(t-1,.21))*dorsal
      const vein=gaussian((u-.008*Math.cos((t+(palm?0:.33))*7.6))-.003,.00185)
      const line=gaussian(u-.007*Math.sin(t*4+.4),.00148)*tendon
      const peak=gaussian(u+.002*Math.sin(t*4)-.010,.0022)*tendon
      const variation=1+(.036*Math.sin(u*386+4*t)+.019*Math.sin(u*688-t*2.3))*tendon
      const shade=variation*(1-.13*knuckles-.095*smooth(-v/.014))
      colors.set([shade*(1-vein*tendon*.098-.068*line-.037*peak),shade*(1-.17*knuckles-.024*line),shade*(1-.125*knuckles)],3*i)
    }
  }
  mesh.geometry.setAttribute('color',new Float32BufferAttribute(colors,3))
  mat.vertexColors=true
}

function pigment(mesh:Mesh,mat:MeshStandardMaterial) {
  // A small warm wrap term for diffuse scattering. Keep the sky and
  // reflected key lights, including specular reflections, entirely dynamic.
  mat.onBeforeCompile=s=>{
    s.fragmentShader=s.fragmentShader.replace('#include <opaque_fragment>',`
      vec3 subsurfaceFlux=reflectedLight.indirectDiffuse;
      float warmEdge=pow(1.-max(0.,dot(normal,normalize(vViewPosition))),2.);
      outgoingLight+=subsurfaceFlux*vec3(.31,.09,.065)*(.6+warmEdge*1.8);
      #include <opaque_fragment>`)
  }
  if(mesh.geometry.attributes._loft)loftColor(mesh,mat)
}

function project(mesh:Mesh,scale:number){
  const {position:p,_loft:loft}=mesh.geometry.attributes
  const uv=new Float32Array(p.count*2)
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i)
    if(loft){
      uv[i*2]=loft.getY(i)*scale
      uv[i*2+1]=loft.getX(i)*(mesh.name.startsWith('Arm')?.5:.092)*scale
    }else{
      uv[i*2]=(mesh.name.startsWith('Key_')?x+.005*z:x+.71*z)*scale
      uv[i*2+1]=(y-.43*z+.063*x)*scale
    }
  }
  mesh.geometry.setAttribute('uv',new Float32BufferAttribute(uv,2))
}

export async function maps(split=false){
  const [a,b,c,veneer,grain]=await Promise.all([loadMap('face-0'),split?null:loadMap('face-1'),
    split?null:loadMap('face-2'),loadMap('veneer'),loadMap('veneer-n',false)])
  for(const tex of [a,b,c])if(tex)tex.flipY=false
  const fibre=hair(), eyes=iris()
  const pores=detail(512,(x,y,r)=>{
    const v=.33+.14*Math.pow(r(),5)+.035*r()*Math.sin(x*.26+y*.29)+.09*r()
    return [v,v,v]
  })
  const skinTone=detail(512,(x,y,r)=>{
    // Fine pigmentation, a second scale for mottling and a few darker pores.
    const a=x/512*Math.PI*2,b=y/512*Math.PI*2
    const tissue=.024*Math.sin(4*b+Math.sin(5*a))+.014*Math.cos(9*a-8*b)
      +.014*Math.sin(29*b+12*a)+.012*Math.sin(18*b-38*a)
    const spot=r()>.9974?.15:0
    const pigment=.93+.079*(r()-.5)-spot
    return [pigment+.43*tissue,pigment+tissue,pigment+1.32*tissue]
  })
  const brushing=detail(512,(x,y,r)=>{
    const a=x*Math.PI/256,b=y*Math.PI/256
    const groove=.051*Math.sin(153*a+.41*Math.sin(2*b))+.048*Math.cos(81*a+.27*Math.cos(3*b))
    const cloud=.061*Math.cos(13*a-2*b+1.05*Math.sin(7*a))
    const value=.811+groove+cloud+.114*(r()-.5)
    return [value,value,value]
  })
  const weave=detail(256,(x,y,r)=>{
    const u=.67+.14*Math.sin(x*Math.PI*.5)*Math.cos(y*Math.PI*.5)+.13*r()
    return [u,u,u]
  })
  const hide=detail(256,(_x,_y,r)=>{
    const u=.47+.51*r()
    return [u,u,u]
  })
  return {face:[a,b,c],veneer,grain,fibre,eyes,pores,skinTone,weave,hide,brushing}
}

export function dress(root:Object3D,mapsReady:Awaited<ReturnType<typeof maps>>){
  const {face,veneer,grain,fibre,eyes,pores,skinTone,weave,hide,brushing}=mapsReady
  const materials=new Map<string,MeshStandardMaterial>()
  root.traverse(mesh=>{
    if(!(mesh instanceof Mesh))return
    const base=mesh.material as MeshStandardMaterial
    const name=base.name
    const fabric=['Dress','Satin','Braid','Suit','Lapels','Shirt','Leather'].includes(name)
    const skin=name==='Skin' || name.startsWith('Complexion')
    const hair=name.startsWith('Hair')
    mesh.castShadow=!['LidPanel','LidFillet','Fold','Header','Wisp0','Wisp1','Wisp2','Lashes0','Lashes1','Lashes2','Liner0','Liner1','Liner2'].includes(mesh.name)
    mesh.receiveShadow=true
    if(name==='Skin'||name==='Nail')project(mesh,mesh.name.startsWith('Arm')?9:13)
    if(fabric)project(mesh,8)
    if(name==='Ivory'||name==='Ebony'||name==='Red')project(mesh,5)
    if(name==='Mahogany'||name==='Soundboard')project(mesh,1.1)
    let mat=materials.get(name)
    if(!mat) {
      const m=new MeshPhysicalMaterial({
        name,color:base.color,metalness:base.metalness,roughness:base.roughness,
        side:base.side
      })
      if(name==='Lacquer')Object.assign(m,{color:new Color(0x0d0b0a),roughness:.13,metalness:.055,
        clearcoat:.78,clearcoatRoughness:.088,specularIntensity:.50})
      if(name==='Ebony')Object.assign(m,{color:new Color(0x11100f),roughness:.28,metalness:0,clearcoat:.46,clearcoatRoughness:.185})
      if(name==='Ivory')Object.assign(m,{color:new Color(0xece6da),roughness:.255,metalness:0,clearcoat:.51,clearcoatRoughness:.18})
      if(name==='Gold')Object.assign(m,{color:new Color(0xe3b367),roughness:.23,metalness:.94})
      if(name==='Brass')Object.assign(m,{color:new Color(0xb68044),roughness:.32,metalness:.67})
      if(name==='Red'){
        m.color.set(0x85141c)
        m.bumpMap=weave
        m.bumpScale=.00041
        m.sheen=.27
        m.sheenColor.set(0xa03734)
      }
      if(name==='Ivory'||name==='Ebony'){
        m.roughnessMap=brushing
        m.roughness=name==='Ivory'?.363:.367
        m.bumpMap=brushing
        m.bumpScale=.000031
      }
      if(name==='Mahogany'||name==='Soundboard'){
        m.color.set(name==='Mahogany'?0xba745c:0xffefd2)
        m.map=veneer
        m.normalMap=grain
        m.normalScale.set(.18,.18)
        m.clearcoat=.42
        m.clearcoatRoughness=.28
      }
      if(fabric) {
        m.bumpMap=name==='Leather'?hide:weave
        m.bumpScale=name==='Leather'?.00027:.00015
        m.sheen=name==='Satin'?.39:.144
        m.sheenColor.set(0x766452)
        m.specularIntensity=name==='Satin'?.41:.19
        m.roughness=name==='Satin'?.41:.665
        m.sheenRoughness=name==='Satin'?.49:.77
        m.side=DoubleSide
      }
      if(hair){
        m.color.multiplyScalar(1.22)
        m.map=fibre
        m.bumpMap=fibre
        m.bumpScale=.000108
        // Use the groomed fibre height field at this scale. The implicit
        // anisotropic tangent is ill-conditioned where the UVs converge
        // near the nape, causing individual white pixels in backlight.
        m.specularIntensity=.293
        m.roughness=.507
        m.side=DoubleSide
      }
      if(name.startsWith('Fly')){
        m.roughness=.57
        m.specularIntensity=.18
        m.side=DoubleSide
      }
      if(name==='Cornea'){
        m.map=eyes
        m.color.set(0xffffff)
        m.clearcoat=.63
        m.clearcoatRoughness=.058
        m.side=DoubleSide
      }
      if(name==='Lash'||name.startsWith('Brow'))m.side=DoubleSide
      if(skin){
        if(name!=='Skin'){
          const i=Number(name.at(-1))
          m.map=face[i]
          m.color.set(i===0?0xfff3eb:0xfff6ef)
        }else m.map=skinTone
        m.roughness=.54
        m.specularIntensity=.37
        m.bumpMap=pores
        m.bumpScale=.000048
      }
      if(name==='Nail'){
        m.clearcoat=.39
        m.clearcoatRoughness=.17
        m.roughness=.315
        m.side=DoubleSide
      }
      mat=m
      materials.set(name,m)
    }
    mesh.material=mat
    if(skin)pigment(mesh,mat)
    if(name==='Nail')loftColor(mesh,mat)
  })
  return Array.from(materials.values())
}
