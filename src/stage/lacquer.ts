import {
  BufferGeometry, Float32BufferAttribute, Mesh, Object3D, PerspectiveCamera,
  PlaneGeometry, ShaderMaterial
} from 'three'
import { Reflector } from 'three/examples/jsm/objects/Reflector.js'

// The underside of the open lid is the actual planar portion of the
// bevelled Blender mesh. Extract the coplanar triangles so the reflection
// stops at the curved rim without a rectangular card poking through.
function lidSurface(panel:Mesh) {
  const source=panel.geometry, p=source.attributes.position
  const index=source.index, coords:number[]=[]
  const point=(j:number)=>index?index.getX(j):j
  for(let j=0;j<(index?.count??p.count);j+=3){
    const a=point(j),b=point(j+1),c=point(j+2)
    if(Math.max(p.getY(a),p.getY(b),p.getY(c))>.000013)continue
    for(const v of [a,b,c])coords.push(p.getX(v),p.getZ(v),0)
  }
  const surface=new BufferGeometry()
  surface.setAttribute('position',new Float32BufferAttribute(coords,3))
  return surface
}

export function lacquer(root:Object3D,camera:PerspectiveCamera){
  // Dedicated layer so each reflection camera sees the wood, strings, hands
  // and real keys, and cannot recursively invoke another reflection pass.
  camera.layers.enable(1)
  const board=new Reflector(new PlaneGeometry(1.334,.127),{
    textureWidth:1152,textureHeight:648,clipBias:.00006,multisample:2})
  board.name='Fallboard reflection'
  board.position.set(0,.834,-.15699)
  root.add(board)
  const panel=root.getObjectByName('LidPanel') as Mesh
  const lid=new Reflector(lidSurface(panel),{
    textureWidth:896,textureHeight:504,clipBias:.00023,multisample:2})
  lid.name='Harp reflection'
  lid.rotation.x=Math.PI/2
  lid.position.y=-.00031
  panel.parent!.add(lid)

  // Restrict each virtual camera to the side of the instrument it can
  // see. This also excludes tiny hair geometry from the two extra passes.
  board.camera.layers.set(2)
  lid.camera.layers.set(3)
  const returns=/^(Key_|Cheek|KeyBeam|Felt|Arm[LR]|Sleeve|Cap[RL]|Binding|Palm|Nail|Digit|Bracelet|Band|Cuff|Bodice|Skirt|Jacket|Trouser)/
  root.traverse(object=>{
    if(!(object instanceof Mesh))return
    if(returns.test(object.name))object.layers.enable(2)
    if(!returns.test(object.name) && !/^(Lid|Bench|Leg|Heel|Sole|Oxford|LegCloth|Castor|Knob)/.test(object.name)){
      for(let p=object.parent;p;p=p.parent)if(p.name==='Grand'){object.layers.enable(3);break}
    }
  })
  for(const [mirror,tint] of [[lid,.103],[board,.097]] as const){
    mirror.layers.set(1)
    const lacquer=mirror.material as ShaderMaterial
    lacquer.vertexShader='varying float grazing;\n'+lacquer.vertexShader.replace(
      'void main() {',`void main(){
        vec3 ray=normalize((modelViewMatrix*vec4(position,1.)).xyz);
        grazing=1.-abs(dot(ray,normalize(normalMatrix*vec3(0.,0.,1.))));`)
    lacquer.fragmentShader='varying float grazing;\n'+lacquer.fragmentShader.replace(
      'vec4( blendOverlay( base.rgb, color ), 1.0 )',
      `vec4( base.rgb * (${tint.toFixed(3)}+.121*pow(grazing,3.)) + vec3(.0034,.0032,.003),1.0 )`)
  }
  let mode=-1
  return {
    update(detail:boolean,portrait:boolean,orbit:boolean,preview:number){
      if(mode!==preview){
        mode=preview
        // Both mirrors still redraw the current hands and moving keys. The
        // reflection is softer than the primary image, so it needs fewer
        // samples in motion. Full-size targets are restored on pause/export.
        const scale=preview===0?1:preview===1?.56:preview===2?.41:.32
        for(const [mirror,width] of [[board,1152],[lid,896]] as const){
          const target=mirror.getRenderTarget()
          target.samples=preview?0:2
          target.setSize(Math.round(width*scale),Math.round(width*.5625*scale))
        }
      }
      // Avoid rendering the invisible harp a second time in keyboard shots.
      lid.visible=orbit || (!portrait && !detail)
      board.visible=orbit || !portrait
    }
  }
}
