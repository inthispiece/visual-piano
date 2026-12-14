import {BufferAttribute, type BufferGeometry} from 'three'

// Dynamic high-resolution hands are indexed triangle lists with tightly
// packed XYZ positions. Accumulate area-weighted normals directly in those
// arrays and normalise once per vertex. Other assets keep Three's fallback.
export function normals(geometry:BufferGeometry){
  const {position,normal}=geometry.attributes,index=geometry.index
  if(!index || !(position instanceof BufferAttribute)||!(normal instanceof BufferAttribute)){
    geometry.computeVertexNormals()
    return
  }
  const p=position.array,n=normal.array,ids=index.array
  n.fill(0)
  for(let i=0;i<ids.length;i+=3){
    const a=ids[i]*3,b=ids[i+1]*3,c=ids[i+2]*3
    const x=p[b]-p[a],y=p[b+1]-p[a+1],z=p[b+2]-p[a+2]
    const u=p[c]-p[a],v=p[c+1]-p[a+1],w=p[c+2]-p[a+2]
    const nx=y*w-z*v,ny=z*u-x*w,nz=x*v-y*u
    n[a]+=nx;n[a+1]+=ny;n[a+2]+=nz
    n[b]+=nx;n[b+1]+=ny;n[b+2]+=nz
    n[c]+=nx;n[c+1]+=ny;n[c+2]+=nz
  }
  for(let i=0;i<n.length;i+=3){
    const length=Math.sqrt(n[i]*n[i]+n[i+1]*n[i+1]+n[i+2]*n[i+2])
    if(length>0){
      n[i]/=length;n[i+1]/=length;n[i+2]/=length
    }
  }
  normal.needsUpdate=true
}
