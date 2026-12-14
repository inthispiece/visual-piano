import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import test from 'node:test'
import {Mesh,type Object3D} from 'three'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import {packStage} from '../tools/stage-pack'
import {recital} from '../src/music/library'
import {arrange} from '../src/music/fingering'
import {Rig} from '../src/stage/rig'

const load=async(source:Buffer)=>{
  const glb=Uint8Array.from(gunzipSync(source))
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  return (await loader.parseAsync(glb.buffer,'')).scene
}

function identical(a:Object3D,b:Object3D){
  a.updateMatrixWorld(true)
  b.updateMatrixWorld(true)
  const objects=(root:Object3D)=>root.getObjectsByProperty('type','Mesh')
  const expected=objects(a),other=objects(b)
  assert.equal(other.length,expected.length)
  for(const obj of expected){
    const match=b.getObjectByName(obj.name)
    assert.ok(obj instanceof Mesh && match instanceof Mesh,obj.name)
    assert.equal(obj.parent?.name,match.parent?.name)
    assert.deepEqual(obj.matrixWorld.elements,match.matrixWorld.elements,obj.name)
    assert.equal(obj.material.name,match.material.name)
    const aa=obj.geometry,bb=match.geometry
    assert.deepEqual(Object.keys(aa.attributes).sort(),Object.keys(bb.attributes).sort())
    for(const name of [...Object.keys(aa.attributes),'index']){
      const x=name==='index'?aa.index:aa.attributes[name]
      const y=name==='index'?bb.index:bb.attributes[name]
      assert.equal(x.itemSize,y.itemSize)
      assert.equal(x.array.constructor,y.array.constructor)
      const bytes=(v:typeof x)=>Buffer.from(v.array.buffer,v.array.byteOffset,v.array.byteLength)
      assert.ok(bytes(x).equals(bytes(y)),obj.name+' '+name)
    }
  }
}

test('the smaller first download and lazy portraits give byte-identical meshes and animated poses',async()=>{
  const full=readFileSync('public/stage/concert.glb.gz')
  const assets=await packStage()
  assert.equal(assets.length,3)
  assert.ok(assets[0].source.length<full.length*.5)
  const [source,core,male,long]=await Promise.all([load(full),...assets.map(p=>load(p.source))])
  assert.equal(core.getObjectByName('Face1'),undefined)
  assert.equal(core.getObjectByName('Face2'),undefined)
  const a=new Rig(source),b=new Rig(core)
  b.addPortrait(2,long.children[0])
  b.addPortrait(1,male.children[0])
  identical(source,core)
  const plan=arrange(recital(0,readFileSync('public/scores/elise.mid')))
  for(const [artist,t] of [[1,.4],[2,19],[0,36.39],[2,100.69]]){
    for(const rig of [a,b]){rig.look(artist);rig.pose(plan,t)}
    identical(source,core)
  }
})
