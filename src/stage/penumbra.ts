import {type MeshStandardMaterial,ShaderChunk} from 'three'

// A broad light above a very small instrument needs both contact detail
// and soft projections. The orthographic shadow frustum spans 5.45 m in Z
// and is 2.3 m wide. Measure the distance to the occluder in that space.
// The normal-offset receiver and short search keep the fingers grounded.
const custom=ShaderChunk.shadowmap_pars_fragment.replace(
  '#if defined( SHADOWMAP_TYPE_PCF )',`#if defined( SHADOWMAP_TYPE_PCF_SOFT )
    vec2 texelSize=1./shadowMapSize;
    vec2 center=shadowCoord.xy;
    float seed=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
    vec2 dir=vec2(cos(6.283185*seed),sin(6.283185*seed));
    mat2 spiral=mat2(-.7373689,.6754903,-.6754903,-.7373689);
    float block=0.;
    float total=0.;
    float search=performancePreview>1.5?3.:(performancePreview>.5?5.:9.);
    float samples=performancePreview>1.5?7.:(performancePreview>.5?12.:24.);
    for(int i=0;i<9;i++){
      if(float(i)>=search)break;
      vec2 delta=dir*float(i)*.00819/search;
      float z=unpackRGBAToDepth(texture2D(shadowMap,center+delta));
      float diff=shadowCoord.z-z;
      float weight=step(.00011+.17*length(delta),diff);
      total+=weight;
      block+=weight*min(.080,diff);
      dir=spiral*dir;
    }
    float radius=clamp(.42*block/(total+.39),texelSize.x*1.5,.028);
    float shade=0.;
    for(int i=0;i<24;i++){
      if(float(i)>=samples)break;
      float offset=radius*sqrt((float(i)+seed)/samples);
      float z=unpackRGBAToDepth(texture2D(shadowMap,center+offset*dir));
      shade+=smoothstep(-.00016,.00016,shadowCoord.z-z-.105*offset);
      dir=spiral*dir;
    }
    shadow=1.-shade/samples;
  #elif defined( SHADOWMAP_TYPE_PCF )`)

export function penumbra(materials:MeshStandardMaterial[],level:{value:number}){
  for(const m of materials){
    const base=m.onBeforeCompile
    const key=m.customProgramCacheKey()
    m.customProgramCacheKey=()=>key+'|penumbra'
    m.onBeforeCompile=(s,r)=>{
      base.call(m,s,r)
      s.uniforms.performancePreview=level
      s.fragmentShader='uniform float performancePreview;\n'+s.fragmentShader.replace('#include <shadowmap_pars_fragment>',custom)
    }
    m.needsUpdate=true
  }
}
