import {Mesh, Object3D, Vector3, Vector4, type MeshStandardMaterial} from 'three'

// Fit a sparse set of occluders directly to the deformed skin. They follow
// the hand through a thumb turn or an arpeggio, including between notes.
// There is no MIDI, note colour or active-key state in the material.
export function contactShadows(root:Object3D,materials:MeshStandardMaterial[]){
  const balls:Vector4[]=[],update:(()=>void)[]=[]
  function track(name:string,at:number,width:number,radius:number){
    const geo=(root.getObjectByName(name) as Mesh).geometry
    const {position:p,_loft:loft}=geo.attributes
    const indices:number[]=[]
    for(let i=0;i<loft.count;i++){
      if(Math.abs(loft.getX(i)-at)<width)indices.push(i)
    }
    if(!indices.length)throw new Error('缺少手部截面 '+name)
    const sum=new Vector3(),v=new Vector3(),ball=new Vector4()
    balls.push(ball)
    update.push(()=>{
      sum.setScalar(0)
      for(const ix of indices)sum.add(v.fromBufferAttribute(p,ix))
      sum.divideScalar(indices.length)
      ball.set(sum.x,sum.y,sum.z,radius)
    })
  }
  for(const side of ['L','R']){
    track('Palm'+side,.63,.22,.035)
    track('Arm'+side,.981,.023,.022)
    for(let d=0;d<5;d++){
      const name='Digit'+side+d
      const width=[.0091,.0077,.0078,.0075,.0066][d]
      track(name,.435,.061,width*1.15)
      track(name,.691,.043,width)
      track(name,.912,.031,width*.91)
    }
  }
  for(const m of materials){
    const key=m.name==='Ebony'||m.name==='Ivory'
    if(!key && m.name!=='Skin' && m.name!=='Nail')continue
    const base=m.onBeforeCompile,cache=m.customProgramCacheKey()
    m.customProgramCacheKey=()=>cache+(key?'|finger-shadow':'|skin-occlusion')
    m.onBeforeCompile=(s,renderer)=>{
      base.call(m,s,renderer)
      s.uniforms.handBounds={value:balls}
      s.vertexShader='varying vec3 contactPos;\n'+s.vertexShader.replace('#include <project_vertex>',
        '#include <project_vertex>\ncontactPos=(modelMatrix*vec4(transformed,1.)).xyz;')
      s.fragmentShader='varying vec3 contactPos;\nuniform vec4 handBounds[34];\n'+
        s.fragmentShader.replace('#include <opaque_fragment>',(key?onKeys:onSkin)+'\n#include <opaque_fragment>')
    }
  }
  return ()=>{for(const fn of update)fn()}
}

// A wide overhead source projects a soft palm shadow. The last millimetres
// of each stroke produce a much smaller and darker penumbra at the pad.
const onKeys=`
  if(abs(contactPos.x)<.62 && contactPos.z>-.17 && contactPos.z<.001){
    float shade=0.;
    for(int h=0;h<2;h++){
      vec2 gap=handBounds[h*17].xz-contactPos.xz;
      if(dot(gap,gap)>.070)continue;
      for(int i=0;i<17;i++) {
        vec4 section=handBounds[h*17+i];
        vec3 delta=section.xyz-contactPos;
        float r=section.w;
        float height=max(.002,delta.y-r);
        float sigma=r*.90+.44*height;
        vec2 offset=delta.xz-vec2(.22,-.10)*height;
        float projected=dot(offset,offset)/(sigma*sigma);
        float weight=r/(r+height);
        shade+=weight*weight*exp(-projected*.50);
        shade+=.20*weight*exp(-projected*.25);
      }
    }
    float rim=.27*pow(smoothstep(.097,.151,-contactPos.z),1.3);
    outgoingLight*=exp(-min(shade*1.29,2.13))*(1.-rim);
  }`

// Approximate local hemispherical occlusion with the solid angle of the
// neighbouring joints. Samples behind the skin contribute nothing.
const onSkin=`
  if(contactPos.z<.24){
    vec3 n=inverseTransformDirection(normal,viewMatrix);
    float shade=0.;
    for(int h=0;h<2;h++){
      vec3 gap=handBounds[h*17].xyz-contactPos;
      if(dot(gap,gap)>.055)continue;
      for(int i=0;i<17;i++){
        vec4 section=handBounds[h*17+i];
        vec3 delta=section.xyz-contactPos;
        float d2=dot(delta,delta)+.000008;
        float facing=max(0.,dot(delta,n)*inversesqrt(d2));
        float r2=section.w*section.w;
        shade+=facing*r2/(r2+d2);
      }
    }
    float below=1.-smoothstep(-.65,.54,n.y);
    outgoingLight*=exp(-min(1.27,shade*1.65)*vec3(.80,.99,1.03));
    outgoingLight*=1.-.28*below;
  }`
