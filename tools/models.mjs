// Pin version and SHA256 of the recognition weights for Pages and localhost.
import { createHash } from 'node:crypto'
import { readFile, mkdir, writeFile,rename } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const destination=fileURLToPath(new URL('../public/models/',import.meta.url))
await mkdir(destination,{recursive:true})
const digest=buffer=>createHash('sha256').update(buffer).digest('hex')
for(const [file,hash] of [
  ['basic-pitch.onnx','2c3c1d144bfa61ad236e92e169c13535c880469a12a047d4e73451f2c059a0ec'],
  ['piano-3c0d3779.onnx','3c0d3779ed5db448cfe99c815d54bee771476e3d478b5d31dc9035ded6db0cf9']
]){
  if(digest(await readFile(join(destination,file)))!==hash)throw Error('Unexpected checksum for '+file)
  console.log('Verified',file)
}
const version='pytorch_model_617-b37c78a93962ecd3b4d64c17c1e4e9452e695497'
for(const [model,id,hash] of [
  ['encoder',790799912,'788a5a12836a4ec650ce1003f804ca9bcedfef748a2731bae403fd7be950cf89'],
  ['decoder',790801248,'92de68e9e5c83164e23c65b8e07f6ace3cc8df86eac26635bceeed7e6a33c978']
]){
  const path=join(destination,'homr-'+model+'.zip')
  try{if(digest(await readFile(path))===hash) {console.log('Verified',model);continue}}catch{}
  for(let attempt=0;attempt<4;attempt++){
    try{
      const urls=[
        'https://github.com/liebharc/homr/releases/download/onnx_checkpoints/'+model+'_'+version+'.zip',
        'https://api.github.com/repos/liebharc/homr/releases/assets/'+id
      ]
      console.log('Fetching homr',model)
      const response=await fetch(urls[attempt%2],{headers:{Accept:'application/octet-stream'},signal:AbortSignal.timeout(360000)})
      if(!response.ok) throw Error(response.statusText)
      const bytes=Buffer.from(await response.arrayBuffer())
      if(digest(bytes)!==hash) throw Error('Unexpected checksum for '+model)
      await writeFile(path+'.part',bytes)
      await rename(path+'.part',path)
      break
    }catch(e){
      if(attempt===3) throw e
      console.warn(e.message)
    }
  }
}
