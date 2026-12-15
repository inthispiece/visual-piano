/**
 * Stream the actual per-frame browser solution to Blender on stdout.
 * Re-index the glTF attributes before writing: export may split UV seams,
 * and Blender needs one position per source vertex in its original order.
 * Used by blender/build.py and blender/render.py via blender/motion.py.
 * The pose calculation needs no server, browser or GPU.
 */
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {once} from 'node:events'
import {Mesh,PerspectiveCamera} from 'three'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'
import {arrange} from '../src/music/fingering'
import {recital} from '../src/music/library'
import {fromMidi} from '../src/input/midi'
import {Rig} from '../src/stage/rig'
import {compose} from '../src/stage/camera'
import {shades,iris,hair,loftColor,handCoordinates,handMap} from '../src/stage/surfaces'

const [input='-',start='0',count='1',fps='30',view='0',artist='0']=process.argv.slice(2)
const index=Number(artist)
const song=input==='-'?recital(0,readFileSync('public/scores/elise.mid')):fromMidi(readFileSync(input),input)
const plan=arrange(song)
const bytes=gunzipSync(readFileSync('public/stage/concert.glb.gz'))
const {scene}=await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer,'')
// Bake the exact web skin colours, including the interpolated wrist seams,
// for the packed Cycles file. The animation still only streams XYZ+normal.
scene.traverse(obj=>{
  if(obj instanceof Mesh && /^(Arm|Digit|Palm|Nail)/.test(obj.name) && obj.geometry.attributes._loft)loftColor(obj)
})
const rig=new Rig(scene)
rig.look(index)
const lens=new PerspectiveCamera(29,16/9,.018,35)
const driven=['Head','Pelvis','Chest','Pedal2','AnkleR',...rig.keyObjects.map(o=>o.name)]
const matrices=driven.map(name=>scene.getObjectByName(name)!)
const eye=(scene.getObjectByName('Cornea'+index) as Mesh).geometry.attributes.uv
const centre=eye.getX(0)
const shadesToWrite:Buffer[]=[]
const shapes:{name:string,vertices:number,tinted:boolean,skin:boolean}[]=[]
const writers:(()=>Buffer)[]=[]
scene.traverseVisible(obj=>{
  if(!(obj instanceof Mesh))return
  const {position,normal,_point:ids}=obj.geometry.attributes
  if(!ids)return
  const vertices=new Set(ids.array).size
  const order=new Int32Array(vertices).fill(-1)
  for(let i=0;i<ids.count;i++)order[ids.getX(i)]=i
  if(order.includes(-1))throw Error('Incomplete Blender index '+obj.name)
  const array=new Float32Array(vertices*6)
  const rgb=obj.geometry.attributes.color
  const tinted=!!rgb && /^(Arm|Digit|Palm|Nail)/.test(obj.name)
  const skin=tinted&&!obj.name.startsWith('Nail')
  for(const channel of [tinted?rgb:null,skin?handCoordinates(obj):null]){
    if(!channel)continue
    const values=new Float32Array(vertices*3)
    for(let i=0;i<vertices;i++){
      const j=order[i]
      values[i*3]=channel.getX(j)
      values[i*3+1]=channel.getY(j)
      values[i*3+2]=channel.getZ(j)
    }
    shadesToWrite.push(Buffer.from(values.buffer))
  }
  shapes.push({name:obj.name,vertices,tinted,skin})
  writers.push(()=>{
    let k=0
    for(const attribute of [position,normal]){
      for(let i=0;i<vertices;i++){
        const j=order[i]
        array[k++]=attribute.getX(j)
        array[k++]=-attribute.getZ(j)
        array[k++]=attribute.getY(j)
      }
    }
    return Buffer.from(array.buffer)
  })
})
const stream=process.stdout
const write=async(data:Buffer)=>{ if(!stream.write(data))await once(stream,'drain') }
const json=async(value:unknown)=>write(Buffer.from(JSON.stringify(value)+'\n'))
const maps=[iris().image,hair().image,handMap().image]
const palette=Object.fromEntries(Object.entries(shades).map(([name,v])=>[name,v[index].slice(1)]))
await json({version:3,artist:index,shapes,palette,images:maps.map(t=>t.width)})
for(const tex of maps)await write(Buffer.from(tex.data as Uint8Array))
for(const tint of shadesToWrite)await write(tint)
for(let frame=0;frame<Number(count);frame++){
  const t=Number(start)+frame/Number(fps)
  rig.pose(plan,t)
  scene.updateMatrixWorld(true)
  const camera=compose(lens,plan,t,Number(view))
  lens.updateMatrix()
  const transforms=Object.fromEntries(matrices.map(o=>[o.name,o.matrix.elements]))
  const gaze=eye.getX(0)-centre
  await json({t,camera:{...camera,matrix:lens.matrix.elements,fov:lens.fov,near:lens.near},transforms,gaze})
  for(const next of writers)await write(next())
}
