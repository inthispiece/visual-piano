import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { gzipSync, gunzipSync } from 'node:zlib'
import { MeshoptEncoder } from 'meshoptimizer'

// Only the static, single-buffer GLB emitted by blender/build.py is accepted.
// Keep the original data for editing. Split two alternate portraits at their
// parents and compress buffer views reversibly. No quantization or reordering.
type SceneNode={name:string,mesh?:number,children?:number[]}
type Primitive={attributes:Record<string,number>,indices:number}
type Model={
  asset:unknown,scene:number,scenes:{nodes:number[]}[],nodes:SceneNode[],materials:unknown[]
  meshes:{primitives:Primitive[]}[],accessors:{bufferView:number,count:number,byteOffset?:number}[]
  bufferViews:{byteOffset?:number,byteLength:number,byteStride?:number,target:number}[]
}
const extension='EXT_meshopt_compression'
const align=(n:number)=>(n+3)&~3

function pack(g:Model,data:Buffer,artist:number){
  const nodes:SceneNode[]=[],meshes:Model['meshes']=[],accessors:Model['accessors']=[]
  const views:unknown[]=[],blocks:Buffer[]=[]
  const remap=new Map<number,number>()
  let total=0,expanded=0
  const encode=(id:number)=>{
    if(remap.has(id))return remap.get(id)!
    const a=g.accessors[id]
    const v=g.bufferViews[a.bufferView]
    const stride=v.byteLength/a.count
    if(a.byteOffset||v.byteStride||!Number.isInteger(stride)||![34962,34963].includes(v.target))
      throw new Error('Unexpected Blender buffer layout for accessor '+id)
    const offset=v.byteOffset??0
    const raw=data.subarray(offset,offset+v.byteLength)
    // A triangle codec can rotate the starting vertex of each triangle.
    // Use INDICES to preserve even the exact order used to compute normals.
    const mode=v.target===34963?'INDICES':'ATTRIBUTES'
    const bytes=MeshoptEncoder.encodeGltfBuffer(raw,a.count,stride,mode)
    const descriptor={buffer:0,byteOffset:total,byteLength:bytes.byteLength,
      byteStride:stride,count:a.count,mode}
    const view=views.length
    views.push({buffer:1,byteOffset:expanded,byteLength:v.byteLength,target:v.target,
      extensions:{[extension]:descriptor}})
    blocks.push(Buffer.from(bytes),Buffer.alloc(align(bytes.length)-bytes.length))
    total+=align(bytes.length)
    expanded+=align(v.byteLength)
    const next=accessors.length
    remap.set(id,next)
    accessors.push({...a,bufferView:view})
    return next
  }
  function add(index:number){
    const source=g.nodes[index]
    const id=nodes.length
    const node={...source}
    nodes.push(node)
    if(source.mesh!==undefined){
      const mesh=g.meshes[source.mesh]
      node.mesh=meshes.length
      meshes.push({...mesh,primitives:mesh.primitives.map(p=>({
        ...p,indices:encode(p.indices),attributes:Object.fromEntries(
          Object.entries(p.attributes).map(([name,i])=>[name,encode(i)]))
      }))})
    }
    if(!artist && /^Actor[12]$/.test(node.name))delete node.children
    else if(source.children)node.children=source.children.map(add)
    return id
  }
  const roots=artist?[g.nodes.findIndex(n=>n.name==='Actor'+artist)]:g.scenes[g.scene].nodes
  const scenes=[{...g.scenes[g.scene],nodes:roots.map(add)}]
  const json=JSON.stringify({asset:g.asset,scene:0,scenes,nodes,materials:g.materials,meshes,
    accessors,bufferViews:views,extensionsUsed:[extension],extensionsRequired:[extension],
    buffers:[{byteLength:total},{byteLength:expanded,extensions:{[extension]:{fallback:true}}}]})
  const padded=Buffer.alloc(align(Buffer.byteLength(json)),32)
  padded.write(json)
  const words=(...values:number[])=>{
    const out=Buffer.alloc(values.length*4)
    values.forEach((v,i)=>out.writeUInt32LE(v,i*4))
    return out
  }
  const header=words(0x46546c67,2,28+padded.length+total,padded.length,0x4e4f534a)
  const glb=Buffer.concat([header,padded,words(total,0x004e4942),...blocks])
  const source=gzipSync(glb,{level:9})
  const hash=createHash('sha256').update(source).digest('hex').slice(0,12)
  return {fileName:'stage/'+(artist?'portrait-'+artist:'recital')+'-'+hash+'.glb.gz',source}
}

export async function packStage(){
  const file=await readFile('public/stage/concert.glb.gz')
  const bytes=gunzipSync(file)
  const end=20+bytes.readUInt32LE(12)
  const g=JSON.parse(bytes.toString('utf8',20,end)) as Model
  const data=bytes.subarray(end+8)
  await MeshoptEncoder.ready
  return [0,1,2].map(i=>pack(g,data,i))
}
