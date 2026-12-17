import type { Token } from './notation'
import { staves } from './staves'

// A cropped ottava hook can be much smaller than a notehead. Recover a
// missing stop only when a dashed line ends mid-system at a matching
// octave discontinuity in the written melody.
function dashed(row:Uint8Array,top:number,bottom:number,min=6,after=0){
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
      if(begin>=after && x-begin>1 && x-begin<=19)runs.push({x:begin,length:x-begin})
    }
    if(ink>420)right=Math.max(last,right)
    if(y<top || y>bottom || runs.length<min)continue
    for(let i=0;i+min<=runs.length;i++){
      const a=runs[i],step=runs[i+1].x-a.x
      if(step<a.length+1 || step>36)continue
      let j=i+1
      while(j<runs.length && Math.abs(runs[j].x-runs[j-1].x-step)<=2 &&
        Math.abs(runs[j].length-a.length)<=3)j++
      const finish=runs[j-1].x+runs[j-1].length
      if(j-i>=min && finish-a.x>span){
        span=finish-a.x;first=a.x;end=finish
      }
    }
  }
  return {span,first,end,right}
}

// A small measure number between the clefs can be read as a second
// 8va. Only reject an open-ended bass shift on a multi-bar system when
// the printed bracket is above the treble and the lower mark is an
// isolated digit in the left margin. An uncertain crop keeps its tokens.
function checkOpeningShift(tokens:Token[],row:Uint8Array){
  const index=tokens.findIndex(([code,,,part])=>code===282&&part>=3)
  if(index<0)return
  const prefix=tokens.slice(0,index)
  if(!prefix.some(([code,,,part])=>code===14&&part>=3)||
     prefix.some(([code])=>code>=58&&code<260))return
  const rest=tokens.slice(index+1)
  const bar=rest.findIndex(([code])=>code>=4&&code<=9)
  if(bar<0||!rest.slice(bar+1).some(([code,p,,part])=>part>=3&&code>=58&&code<159&&p>=2)||
     rest.some(([code,,,part])=>part>=3&&code>=282)||
     !rest.some(([code,,,part])=>part<3&&code===282))return
  const rules=staves(row,1280,256,1)
  if(rules.length!==2)return
  const [upper,lower]=rules,g=lower.unit
  if(lower.top-upper.bottom<5*g||dashed(row,0,upper.top-1).span<6*g||
     dashed(row,upper.bottom+1,lower.top-1,4,lower.left+4*g).span>3*g)return
  const mid=(upper.bottom+lower.top)/2
  let left=Infinity,right=-1,top=Infinity,bottom=-1
  for(let y=Math.round(mid-1.45*g);y<=mid+1.45*g;y++){
    for(let x=Math.ceil(lower.left+2.2*g);x<Math.min(1280,lower.left+7*g);x++){
      if(row[y*1280+x]>192)continue
      left=Math.min(left,x);right=Math.max(right,x)
      top=Math.min(top,y);bottom=Math.max(bottom,y)
    }
  }
  if(right-left>=.4*g&&right-left<=1.45*g&&bottom-top>=.72*g&&bottom-top<1.7*g&&
     right<lower.left+5*g)tokens.splice(index,1)
}

export function closeOttava(tokens:Token[],row:Uint8Array){
  checkOpeningShift(tokens,row)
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
    const {span,first,end,right}=code===282?dashed(row,0,80):dashed(row,176,255)
    if(span<=60||right-end<=26)continue
    const fraction=(end-first)/(right-first)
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
