import {Mesh, Object3D, Vector3, Vector4, type MeshStandardMaterial} from 'three'

// Soft contact occlusion from the physical position of the distal skin,
// including fingers which are not playing. No pitch, note or colour input.
// The local +Y in the key plane is almost vertical at maximum travel.
export function contactShadows(root:Object3D,materials:MeshStandardMaterial[]){
  const balls=Array.from({length:12},()=>new Vector4())
  const markers:string[]=[]
  for(const side of ['L','R'])for(let i=0;i<6;i++){
    markers.push(i===5?'Palm'+side:'Digit'+side+i)
  }
  const update=markers.map((name,k)=>{
    const geo=(root.getObjectByName(name) as Mesh).geometry
    const {position:p,_loft:loft}=geo.attributes
    const indices:number[]=[]
    const palm=name.startsWith('Palm')
    for(let i=0;i<loft.count;i++){
      if(palm?loft.getX(i)>.55&&loft.getX(i)<.78 : Math.abs(loft.getX(i)-.855)<.032)indices.push(i)
    }
    const sum=new Vector3(),v=new Vector3()
    return ()=>{
      sum.setScalar(0)
      for(const ix of indices)sum.add(v.fromBufferAttribute(p,ix))
      sum.divideScalar(indices.length)
      balls[k].set(sum.x,sum.y,sum.z,palm?.032:.0077)
    }
  })
  for(const m of materials)if(m.name==='Ebony'||m.name==='Ivory'){
    m.onBeforeCompile=s=>{
      s.uniforms.tips={value:balls}
      s.vertexShader='varying vec3 contactPos;\n'+s.vertexShader.replace('#include <project_vertex>',
        '#include <project_vertex>\ncontactPos=(modelMatrix*vec4(transformed,1.)).xyz;')
      s.fragmentShader='varying vec3 contactPos;\nuniform vec4 tips[12];\n'+
        s.fragmentShader.replace('#include <opaque_fragment>',`
          if(abs(contactPos.x)<.62 && contactPos.z>-.17 && contactPos.z<.001){
            float shade=0.;
            for(int i=0;i<12;++i) {
              vec3 toHand=tips[i].xyz-contactPos;
              float r=tips[i].w;
              float h=max(.004,toHand.y);
              float sigma=.76*r+.37*h;
              float weight=1./(1.+.79*pow(h/r,2.));
              shade+=weight*exp(-dot(toHand.xz,toHand.xz)/(sigma*sigma*1.52));
            }
            float rim=.23*pow(smoothstep(.115,.155,-contactPos.z),1.25);
            outgoingLight*=exp(-shade*.86)*(1.-rim);
          }
          #include <opaque_fragment>`)
    }
  }
  return ()=>{for(const fn of update)fn()}
}
