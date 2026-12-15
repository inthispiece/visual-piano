import {Box3,BufferAttribute,Frustum,Matrix4,Mesh,type Object3D,type PerspectiveCamera} from 'three'
import {MeshoptSimplifier} from 'meshoptimizer/meshopt_simplifier.module.js'

// Never decimate the keyboard, face, hands or jewellery. The optional
// second index buffer shares the original vertices: cuffs still follow the
// animated arm and no positions are re-sampled or cached across frames.
const soft=/^(Arm[LR]|Cap[LR]|Sleeve[LR]|Bodice|Skirt|Trouser|Jacket|BenchSeat|Buttons|Welt|Roots\d|Locks\d)/
const casts=/^(Arm|Digit|Palm|Bodice|Jacket|Cap|Sleeve|Skirt|Trouser|Cheek|Rim|Lining|Board|Felt|Lid|Face|Locks|Leg|Tail|KeyBeam|KeyBed|Ivory keys|Ebony keys|Bridge|Braid|Heel|Oxford|Pedal|BenchSeat|Microphone)/

type Alternate={mesh:Mesh,original:BufferAttribute,light:BufferAttribute}
type Fixed={mesh:Mesh,box:Box3,layers:number}

export class Preview {
  private alternate:Alternate[]=[]
  private shadow:Mesh[]=[]
  private fixed:Fixed[]=[]
  private frustum=new Frustum()
  private vp=new Matrix4()

  async prepare(root:Object3D){
    root.updateWorldMatrix(true,true)
    const reduce=MeshoptSimplifier.supported && await MeshoptSimplifier.ready.then(()=>true,()=>false)
    root.traverse(o=>{
      if(!(o instanceof Mesh)||!o.visible)return
      if(!casts.test(o.name) && o.castShadow)this.shadow.push(o)
      // Long, narrow parts of the instrument have enclosing spheres nearly
      // as wide as the piano. Test their stationary boxes against the actual
      // shot before submitting them to the main pass. Preserve mirror layers.
      if(o.parent?.name==='Grand' && !casts.test(o.name) && o.layers.isEnabled(0)){
        const g=o.geometry
        if(!g.boundingBox)g.computeBoundingBox()
        this.fixed.push({mesh:o,box:g.boundingBox!.clone().applyMatrix4(o.matrixWorld),layers:o.layers.mask})
      }
      if(!reduce || !soft.test(o.name))return
      const g=o.geometry,index=g.index,position=g.attributes.position
      if(!index || index.count<2000 || !(position instanceof BufferAttribute) ||
        position.itemSize!==3 || !(position.array instanceof Float32Array))return
      const [indices]=MeshoptSimplifier.simplify(Uint32Array.from(index.array),position.array,3,
        Math.floor(index.count/12)*3,.0028,['LockBorder'])
      if(indices.length>index.count*.92 || !indices.length)return
      const packed=position.count<65535?Uint16Array.from(indices):indices
      this.alternate.push({mesh:o,original:index,light:new BufferAttribute(packed,1)})
    })
  }

  begin(camera:PerspectiveCamera){
    camera.updateMatrixWorld()
    this.frustum.setFromProjectionMatrix(this.vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    for(const {mesh,box} of this.fixed)if(!this.frustum.intersectsBox(box))mesh.layers.disable(0)
    for(const mesh of this.shadow)mesh.castShadow=false
    for(const {mesh,light} of this.alternate)mesh.geometry.setIndex(light)
  }

  // Always restore the source triangles, including on a context loss. The
  // next deformation computes normals on the full topology at any quality.
  end(){
    for(const {mesh,original} of this.alternate)mesh.geometry.setIndex(original)
    for(const mesh of this.shadow)mesh.castShadow=true
    for(const {mesh,layers} of this.fixed)mesh.layers.mask=layers
  }
}
