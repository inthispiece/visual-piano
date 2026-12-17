// Projection-based staff detection for engraved pages and straight scans.
export interface Staff {left:number,right:number,top:number,bottom:number,unit:number}
export interface SheetLine extends Staff {grand:boolean}

export function staves(data:Uint8ClampedArray|Uint8Array,w:number,h:number,stride:1|4=4):Staff[] {
  const channel=stride===1?0:1
  const peaks:{y:number,left:number,right:number,end:number,count:number}[]=[]
  for(let y=0;y<h;y++){
    let count=0,left=w,right=0,run=0,longest=0
    for(let x=0;x<w;x++){
      if(data[stride*(y*w+x)+channel]<184){
        if(x<left) left=x
        run=x-right>3?1:run+1
        longest=Math.max(longest,run)
        right=x
        ++count
      }
    }
    // Dense beams and chords may cover most of the row *between* two
    // staff lines. Reject discontinuous ink before grouping thick lines.
    if(count<w*.20 || (count<(right-left)*.66 && longest<w*.16)) continue
    const last=peaks.at(-1)
    if(last && y-last.end<=1){
      last.end=y
      if(count>last.count) Object.assign(last,{y,left,right,count})
    }else peaks.push({y,left,right,end:y,count})
  }
  const found:Staff[]=[]
  for(let i=0;i+4<peaks.length;i++){
    const group=peaks.slice(i,i+5)
    const top=group[0].y,bottom=group[4].y
    const unit=(bottom-top)/4
    if(unit<3 || unit>w*.044) continue
    if(group.some((r,k)=>Math.abs(r.y-top-k*unit)>Math.max(2,unit*.21))) continue
    const left=group.map(r=>r.left).sort((a,b)=>a-b)[2]
    const right=group.map(r=>r.right).sort((a,b)=>a-b)[2]
    if(right-left<unit*13) continue
    found.push({top,bottom,left,right,unit})
    i+=4
  }
  return found
}

export function systems(staffs:Staff[],data:Uint8ClampedArray,w:number){
  function paired(a:Staff,b:Staff){
    const gap=(b.top-a.bottom)/a.unit
    if(gap>15 || b.unit/a.unit>1.3 || b.unit/a.unit<.74) return false
    // A connecting bar line crosses the gap between the two staves.
    for(let x=Math.min(a.left,b.left);x<=Math.max(a.right,b.right);x++){
      let hits=0
      for(let y=a.bottom+1;y<b.top;++y){
        const index=4*(y*w+x)+1
        if(Math.min(data[index],data[index+4],data[index-4])<160) hits++
      }
      if(hits>(b.top-a.bottom-1)*.86) return true
    }
    return false
  }
  const result:SheetLine[]=[]
  for(let i=0;i<staffs.length;i++){
    const a=staffs[i], b=staffs[i+1]
    const grand=!!b && paired(a,b)
    if(grand) i++
    result.push({top:a.top, bottom:grand?b.bottom:a.bottom, left:grand?Math.min(a.left,b.left):a.left,
      right:grand?Math.max(a.right,b.right):a.right,unit:a.unit,grand})
  }
  return result
}

export function extractLines(canvas:HTMLCanvasElement):Uint8Array<ArrayBuffer>[] {
  const w=canvas.width,h=canvas.height
  const ctx=canvas.getContext('2d',{willReadFrequently:true})!
  const data=ctx.getImageData(0,0,w,h).data
  const lines=systems(staves(data,w,h),data,w)
  const out=document.createElement('canvas')
  out.width=1280;out.height=256
  const draw=out.getContext('2d',{willReadFrequently:true})!
  return lines.map((s,i)=>{
    const left=Math.max(s.left-s.unit*1.24,0)
    const right=Math.min(s.right+s.unit*1.24,w)
    // Include unusually high ledger lines and ottava brackets, without
    // shrinking the ordinary systems to make room for a large fixed margin.
    function padding(origin:number,direction:number,boundary:number){
      const space=Math.abs(boundary-origin)
      const limit=Math.min(6.9*s.unit,space)
      let depth=s.unit*4.1
      for(let d=Math.floor(s.unit*3.65);d<limit;d++){
        const y=origin+d*direction
        let ink=0
        for(let x=Math.ceil(s.left+s.unit*3);x<s.right;x++)
          if(data[4*(y*w+x)+1]<187)ink++
        if(ink>s.unit*1.25)depth=Math.max(depth,d+s.unit*1.23)
      }
      return origin+direction*Math.min(depth,space)
    }
    const top=padding(s.top,-1,i?(lines[i-1].bottom+s.top)*.5:0)
    const bottom=padding(s.bottom,1,i+1<lines.length?(lines[i+1].top+s.bottom)*.5:h)
    const cw=right-left,ch=bottom-top
    const scale=Math.min(1280/cw,256/ch)
    draw.fillStyle='#fff';draw.fillRect(0,0,1280,256)
    draw.imageSmoothingQuality='high'
    draw.drawImage(canvas,left,top,cw,ch,0,Math.round((256-ch*scale)/2),Math.round(cw*scale),Math.round(ch*scale))
    const cropped=draw.getImageData(0,0,1280,256).data
    const grey=new Uint8Array(1280*256)
    for(let j=0;j<grey.length;j++) grey[j]=cropped[4*j+1]
    return grey
  })
}
