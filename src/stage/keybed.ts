import {BufferAttribute, DynamicDrawUsage, Mesh} from 'three'
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js'

// Keep the 88 independent Blender pivots as the source of truth for labels,
// animation and offline rendering. Submit two surfaces to WebGL instead of
// 88 separate objects for each of the camera, shadow and reflection passes.
export function keybed(keys:Mesh[]){
  const batches=[false,true].map(black=>{
    const group=keys.filter(key=>!Array.isArray(key.material) && (key.material.name==='Ebony')===black)
    const sample=group[0]
    const geo=mergeGeometries(group.map(key=>key.geometry))
    const mesh=new Mesh(geo,sample.material)
    mesh.name=black?'Ebony keys':'Ivory keys'
    mesh.frustumCulled=false
    mesh.castShadow=sample.castShadow
    mesh.receiveShadow=sample.receiveShadow
    mesh.layers.mask=sample.layers.mask
    sample.parent!.add(mesh)
    const position=geo.attributes.position as BufferAttribute
    const normal=geo.attributes.normal as BufferAttribute
    position.setUsage(DynamicDrawUsage)
    normal.setUsage(DynamicDrawUsage)
    const p=position.array,n=normal.array
    let index=0
    const updates=group.map(key=>{
      key.visible=false
      const src=key.geometry.attributes
      const v=src.position.array,m=src.normal.array
      const start=index
      index+=v.length
      let last=NaN
      return ()=>{
        const a=key.rotation.x
        if(last===a)return false
        last=a
        const c=Math.cos(a),s=Math.sin(a),offset=key.position
        for(let i=0;i<v.length;i+=3){
          const j=start+i
          p[j]=v[i]+offset.x
          p[j+1]=offset.y+v[i+1]*c-v[i+2]*s
          p[j+2]=offset.z+v[i+1]*s+v[i+2]*c
          n[j]=m[i]
          n[j+1]=m[i+1]*c-m[i+2]*s
          n[j+2]=m[i+1]*s+m[i+2]*c
        }
        position.addUpdateRange(start,v.length)
        normal.addUpdateRange(start,v.length)
        return true
      }
    })
    return ()=>{
      let changed=false
      for(const update of updates)if(update())changed=true
      if(changed)position.needsUpdate=normal.needsUpdate=true
    }
  })
  return ()=>{for(const batch of batches)batch()}
}
