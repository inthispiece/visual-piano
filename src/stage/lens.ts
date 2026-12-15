import {
  AdditiveBlending, DepthTexture, HalfFloatType, Mesh, OrthographicCamera, PerspectiveCamera, PlaneGeometry, Scene,
  ShaderMaterial, UnsignedByteType, Vector2, WebGLRenderer, WebGLRenderTarget
} from 'three'
import type { Exposure } from './camera'

// A single linear-light camera pass. The occlusion radius is measured in
// metres in camera space and the circle of confusion uses inverse depth.
// No temporal history: scrubbing, playback and export render the same frame.
export class Lens {
  private screen=new Scene()
  private ortho=new OrthographicCamera(-1,1,1,-1,0,1)
  private target:WebGLRenderTarget
  private shader:ShaderMaterial
  private sum=new Scene()
  private film=new Scene()
  private exposure:WebGLRenderTarget
  private samples:number
  private jitter={value:0}
  constructor(private renderer:WebGLRenderer){
    const hdr=renderer.extensions.has('EXT_color_buffer_float')
    this.samples=Math.min(4,renderer.capabilities.maxSamples)
    const sceneDepth=new DepthTexture(1,1)
    this.target=new WebGLRenderTarget(1,1,{
      depthTexture:sceneDepth,depthBuffer:true,
      type:hdr?HalfFloatType:UnsignedByteType,samples:this.samples
    })
    this.exposure=new WebGLRenderTarget(1,1,{depthBuffer:false,type:this.target.texture.type})
    const print=`
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb=smoothstep(-.115,1.115,gl_FragColor.rgb)*.28+gl_FragColor.rgb*.72;
        gl_FragColor.rgb+=(seed-.5)*.009;
    `
    this.shader=new ShaderMaterial({
      uniforms:{
        preview:{value:0},jitter:this.jitter,frame:{value:this.target.texture},depth:{value:sceneDepth},
        grid:{value:new Vector2(1,1)},limits:{value:new Vector2()},
        fov:{value:.25},focus:{value:2},aperture:{value:.03}
      },
      depthWrite:false,depthTest:false,
      vertexShader:`
      varying vec2 vUv;
      void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}`,
      fragmentShader:`
      uniform sampler2D frame,depth;
      uniform vec2 grid,limits;
      uniform float focus,aperture,fov,jitter,preview;
      varying vec2 vUv;
      float distanceAt(vec2 p){
        float z=texture2D(depth,p).r;
        return limits.x*limits.y / (limits.y-z*(limits.y-limits.x));
      }
      vec3 positionAt(vec2 p,float d){
        return vec3((2.*p-1.)*vec2(grid.y/grid.x,1.)*d*fov,-d);
      }
      float random(vec2 p){
        return fract(52.982*fract(dot(p,vec2(.06711056,.00583715))));
      }
      mat2 spin=mat2(-.7373689,.6754903,-.6754903,-.7373689);
      void main(){
        float d=distanceAt(vUv);
        vec3 p=positionAt(vUv,d);
        vec3 n=normalize(cross(dFdx(p),dFdy(p)));
        float seed=fract(random(gl_FragCoord.xy)+jitter);
        vec2 direction=vec2(cos(6.283185*seed),sin(6.283185*seed));
        vec3 c=texture2D(frame,vUv).rgb;
        float radius=clamp(.061*d,.031,.123);
        float invD=1./d;
        float coc=min(.019,max(0.,aperture*(abs(invD-1./focus)-.03/focus)));
        float obscurity=0.;
        float rays=preview>1.5?6.:(preview>.5?10.:16.);
        float blades=preview>1.5?8.:(preview>.5?13.:26.);
        if(d<5.7){
          for(int i=0;i<16;i++){
            if(float(i)>=rays)break;
            float stepLength=(float(i)+.9+seed*.37)/(rays+.5);
            float r=radius*(.025+.975*stepLength*stepLength);
            vec2 sampleUv=vUv+(r*invD/(2.*fov))*direction*(grid/grid.y);
            float depthAt=distanceAt(sampleUv);
            vec3 v=positionAt(sampleUv,depthAt)-p;
            float len=length(v);
            float occult=max(0.,(dot(n,v)-.00035)/max(.0001,len)-.074);
            obscurity+=occult*(1.-smoothstep(radius*.37,radius*1.08,len));
            direction=spin*direction;
          }
        }
        if(coc>grid.y*.56){
          float count=1.;
          for(int j=0;j<26;j++){
            if(float(j)>=blades)break;
            float r=sqrt((float(j)+.5)/blades);
            vec2 uv=vUv+direction*(grid/grid.y)*coc*r;
            // Reject a focused foreground silhouette in the background blur.
            float z=distanceAt(uv);
            float w=smoothstep(-.02,.02,z-d)+.97*smoothstep(.0,.8,(z-d*.92)/(.095*d));
            w=min(1.,w);
            c+=w*texture2D(frame,uv).rgb;
            count+=w;
            direction=spin*direction;
          }
          c/=count;
        }
        float ao=clamp(1.-obscurity*.133*16./rays,.35,1.);
        c*=mix(ao,1.,.54*smoothstep(.001,.009,coc));
        // Optical corner fall-off, with mild print contrast in the mids.
        vec2 r=vUv-.5;
        c*=1.-.58*dot(r,r);
        gl_FragColor=vec4(max(c,vec3(.0)),1.);
        #ifdef INTEGRATE
          gl_FragColor.rgb*=.2;
        #else
          ${print}
        #endif
      }`
    })
    const quad=new Mesh(new PlaneGeometry(2,2),this.shader)
    quad.frustumCulled=false
    this.screen.add(quad)
    // Average linear radiance in an off-screen buffer. Tone mapping and
    // compositing the annotations happen only once for each encoded frame.
    const add=new ShaderMaterial({
      uniforms:this.shader.uniforms,vertexShader:this.shader.vertexShader,
      fragmentShader:this.shader.fragmentShader,defines:{INTEGRATE:1},
      depthTest:false,depthWrite:false,transparent:true,blending:AdditiveBlending
    })
    const film=new ShaderMaterial({
      uniforms:{image:{value:this.exposure.texture}},vertexShader:this.shader.vertexShader,
      depthTest:false,depthWrite:false,
      fragmentShader:`
        varying vec2 vUv;
        uniform sampler2D image;
        void main(){
          float seed=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
          gl_FragColor=vec4(texture2D(image,vUv).rgb,1.);
          ${print}
        }`
    })
    this.sum.add(new Mesh(quad.geometry,add))
    this.film.add(new Mesh(quad.geometry,film))
  }

  render(scene:Scene,camera:PerspectiveCamera,focus:number,aperture:number,sample:Exposure|undefined,preview:number){
    const r=this.renderer,u=this.shader.uniforms
    const {width,height}=r.domElement
    const scale=preview?Math.min([1,1,.90,.74][preview],[0,1550,1170,910][preview]/width):1
    const w=Math.max(1,Math.round(width*scale)),h=Math.max(1,Math.round(height*scale))
    u.preview.value=preview
    // UHD uses the five sub-pixel samples directly. A separate multisampled
    // 4K colour + depth attachment would cost another ~380 MiB at 4x MSAA.
    const samples=preview>1||w>=3840?0:preview===1?Math.min(this.samples,2):this.samples
    if(this.target.samples!==samples){
      if(w===this.target.width && h===this.target.height)this.target.dispose()
      this.target.samples=samples
    }
    this.target.setSize(w,h)
    u.depth.value=this.target.depthTexture
    u.grid.value.set(1/w,1/h)
    u.limits.value.set(camera.near,camera.far)
    this.jitter.value=sample?(sample.index+1)*.381966:0
    u.focus.value=focus
    u.aperture.value=aperture
    u.fov.value=Math.tan(camera.fov*Math.PI/360)
    r.setRenderTarget(this.target)
    r.render(scene,camera)
    if(!sample){
      r.setRenderTarget(null)
      r.render(this.screen,this.ortho)
      return
    }
    this.exposure.setSize(w,h)
    r.setRenderTarget(this.exposure)
    // A black clear at the beginning avoids tinting the accumulated image.
    const gl=r.getContext() as WebGL2RenderingContext
    const old=r.autoClear
    r.autoClear=false
    try{
      if(!sample.index)gl.clearBufferfv(gl.COLOR,0,[0,0,0,0])
      r.render(this.sum,this.ortho)
    }finally{
      r.autoClear=old
      r.setRenderTarget(null)
    }
    if(sample.index===4)r.render(this.film,this.ortho)
  }

  release(){
    this.exposure.setSize(1,1)
  }
}
