import type { Token } from './notation'

// A cropped ottava hook can be much smaller than a notehead. Recover a
// missing stop only when a dashed line ends mid-system at a matching
// octave discontinuity in the written melody.
function dashed(row:Uint8Array,above:boolean){
  let end=0,first=0,span=0,right=0
  for(let y=0;y<256;++y){
    const edge=row.subarray(y*1280,(y+1)*1280)
    const runs:{x:number,length:number}[]=[]
    let ink=0,last=0
    for(let x=0;x<1280;){
      if(edge[x]>217){x++;continue}
      const begin=x
      while(edge[x]<=217 && x<1280)++x
      ink+=x-begin
      last=x
      if(x-begin>1 && x-begin<=19)runs.push({x:begin,length:x-begin})
    }
    if(ink>420)right=Math.max(last,right)
    if((above?y>80:y<176) || runs.length<6)continue
    for(let i=0;i+5<runs.length;i++){
      const a=runs[i],step=runs[i+1].x-a.x
      if(step<a.length+1 || step>36)continue
      let j=i+1
      while(j<runs.length && Math.abs(runs[j].x-runs[j-1].x-step)<=2 &&
        Math.abs(runs[j].length-a.length)<=3)j++
      const finish=runs[j-1].x+runs[j-1].length
      if(j-i>=6 && finish-a.x>span){
        span=finish-a.x;first=a.x;end=finish
      }
    }
  }
  return span>60 && right-end>26 ? (end-first)/(right-first) : 0
}

export function closeOttava(tokens:Token[],row:Uint8Array){
  for(let i=0;i<tokens.length;i++){
    const [code,,,part]=tokens[i]
    if(code!==282 && code!==283)continue
    const lower=part>=3
    const notes:number[]=[]
    let closed=false
    for(let j=i+1;j<tokens.length;++j){
      const [type,p,,st]=tokens[j]
      if((st>=3)!==lower)continue
      if(type>=282){closed=true;break}
      if(type>=58 && type<159 && p>=2)notes.push(j)
    }
    if(closed || notes.length<3)continue
    const fraction=dashed(row,code===282)
    if(!fraction)continue
    const centre=fraction*notes.length
    let distance=1.25+notes.length*.08,stop=-1
    for(let j=1;j<notes.length;++j){
      const jump=(tokens[notes[j-1]][1]-tokens[notes[j]][1])*(code===282?1:-1)
      if(Math.abs(jump-7)>1 || Math.abs(j-centre)>distance)continue
      distance=Math.abs(j-centre)
      stop=notes[j]
    }
    if(stop>=0 && tokens[stop-1][0]!==3)tokens.splice(stop,0,[284,1,1,part,1])
  }
  return tokens
}
