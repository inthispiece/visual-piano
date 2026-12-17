import type { Side } from '../music/score'
import { staves, systems, type Staff } from './staves'

// Read hand evidence, not new audio events. At 360p a staff space is often
// only 4–5 pixels high. Sample at half-space intervals on the original grid,
// keeping subpixel staff positions instead of rounding a resized image.
export type Head={
  x:number, y:number, side:Side, step:number, solid:boolean, stem:number, strength:number, beam?:boolean
}
export type StaffRow={unit:number,heads:Head[]}
export type Picture={data:Uint8ClampedArray,width:number,height:number}
export type ScorePage={start:number,end:number,rows:StaffRow[]}

function rules({data,width:w,height:h}:Picture,s:Staff){
  let weighted=0,origin=0
  const edge=Math.round(s.unit*.37)
  // Fit all five rules, including the grey pixels of an antialiased scan.
  for(let i=0;i<5;i++){
    const center=Math.round(s.top+s.unit*i)
    let sum=0,moment=0
    for(let y=Math.max(0,center-edge);y<h&&y<=center+edge;y++){
      let ink=0
      for(let x=s.left;x<s.right;x+=2)ink+=255-data[(y*w+x)*4+1]
      const weight=Math.max(0,ink-(s.right-s.left)*13)
      sum+=weight
      moment+=y*weight
    }
    const mid=sum>0?moment/sum:center
    origin+=mid/5
    weighted+=(i-2)*mid/10
  }
  const gap=Math.abs(weighted-s.unit)<.35?weighted:s.unit
  return {middle:origin,gap}
}

// A pair of beams can enclose a tiny white patch. A hollow note
// cannot have a continuous, thick diagonal running through its rim
// more than a staff space to both sides of the putative head.
function insideBeam(p:(dx:number,dy:number)=>number){
  for(const slope of [-.48,-.34,-.22,.22,.34,.48]){
    for(const edge of [-.38,-.22,.22,.38]){
      let sum=0
      for(let i=-6;i<=6;i++){
        const x=i*.25,y=edge+slope*x
        const ink=.5*p(x,y)+.25*(p(x,y-.135)+p(x,y+.135))
        if(ink<.5)break
        sum+=ink
      }
      if(sum>11.55)return true
    }
  }
  return false
}

function candidates(picture:Picture,s:Staff,side:Side,from:number,to:number){
  const {data,width:w,height:h}=picture
  const {middle,gap:g}=rules(picture,s)
  const ink=(x:number,y:number)=>{
    const i=Math.floor(x),j=Math.floor(y),index=(j*w+i)*4+1,u=x-i,v=y-j
    const a=data[index]*(1-u)+data[index+4]*u,b=data[index+4*w]*(1-u)+data[index+4*w+4]*u
    return 1-(a*(1-v)+b*v)/255
  }
  const output:Head[]=[]
  const limit=Math.min(w-1.2*g,s.right-.7*g)
  for(let step=-14;step<=14;step++){
    const y=middle-step*g*.5
    if(y<Math.max(g,from)||y>=Math.min(h-g-1,to))continue
    for(let x=Math.ceil(s.left+3.1*g);x<limit;x++){
      const p=(dx:number,dy:number)=>ink(x+dx*g,y+dy*g)
      // Compare the ascending oval to its surroundings. A rule through
      // the middle of a note also goes through the two reference patches.
      const core=(p(0,0)+p(.22,-.19)+p(-.22,.19)+p(-.23,-.20)+p(.23,.20))/5
      if(core<.74&&core>.61)continue
      const rim=(p(-.43,.08)+p(.43,-.08)+p(-.33,.26)+p(.33,-.26))/4
      const hollow=core<.61
      if(hollow?rim<.33:rim<.57)continue
      const vertical=(p(0,-.74)+p(0,.74)+p(.21,.63)+p(-.21,-.63))/4
      const sides=(p(.91,-.21)+p(-.91,.21)+p(.82,.25)+p(-.82,-.25))/4
      let strength=core*.57+rim*.43-.51*vertical-.32*sides
      if(hollow){
        const wall=(d:number)=>Math.max(...[.48,.6].map(dx=>
          (p(dx*d,.18)+p(dx*d,-.18)+p(.485*d,-.23*d))/3))
        const left=wall(-1),right=wall(1)
        if(Math.min(left,right)<.41)continue
        const ring=(left+right+p(0,-.42)+p(0,.42))/4
        strength=ring-.43*core-.35*vertical-.23*sides
        if(strength<.29||ring<.48||insideBeam(p))continue
      }else if(strength<.68)continue
      // A continuous stem alongside a head is a much better indication
      // of a moving voice than ink density (clefs, accents, pedal marks).
      let stem=0,best=.42
      for(const d of [-1,1]){
        for(let k=0;k<3;k++){
          let total=0
          const sx=x+d*(.39+k*.145)*g
          for(let j=0;j<7;j++){
            const sy=y-d*(.65+j*.305)*g
            if(sy<0||sy>=h-1)break
            total+=Math.max(ink(sx,sy),ink(sx+.55,sy),ink(sx-.55,sy))
          }
          if(total/7>best){stem=d;best=total/7}
        }
      }
      if(!hollow&&!stem&&strength<.78)continue
      if(hollow&&!stem&&strength<.33)continue
      output.push({x,y,side,step,solid:!hollow,stem,strength:strength+(stem?.18:0)})
    }
  }
  const selected:Head[]=[]
  for(const n of output.sort((a,b)=>b.strength-a.strength)){
    if(!selected.some(m=>Math.abs(n.x-m.x)<.97*g&&Math.abs(n.y-m.y)<.82*g))selected.push(n)
  }
  return selected
}

// Stems terminate on a common slanted beam. Look for ink well away from
// both stems and across the space between them, on the same side of the
// heads. The span may cross the gap between the staves.
function beams({data,width:w,height:h}:Picture,heads:Head[],g:number){
  const tips=new Map<Head,number>()
  for(const n of heads){
    if(!n.solid||!n.stem)continue
    const x=Math.round(n.x+n.stem*g*.54),r=Math.ceil(g*.16)
    let last=0
    for(let dy=Math.round(g*1.5);dy<g*7;dy++){
      const y=Math.round(n.y)-n.stem*dy
      if(y<0||y>=h)break
      let found=false
      for(let j=x-r;j<=x+r;j++)if(data[(w*y+j)*4+1]<161){found=true;break}
      if(found)last=dy
      else if(dy-last>Math.max(1,g*.22))break
    }
    if(last>g*2.23)tips.set(n,n.y-n.stem*(last-.19*g))
  }
  for(const [i,n] of heads.entries()){
    const a=tips.get(n)
    if(a===undefined)continue
    for(let j=i+1;j<heads.length;j++){
      const m=heads[j],dx=m.x-n.x
      if(dx>6*g)break
      const b=tips.get(m)
      if(dx<1.2*g||m.stem!==n.stem||b===undefined||Math.abs(a-b)>dx*.65)continue
      let hits=0
      for(let k=1;k<8;k++){
        const y=Math.round(a+(b-a)*k/8),x=Math.round(n.x+n.stem*g*.54+dx*k/8)
        if(data[(w*y+x)*4+1]<123)hits++
      }
      if(hits>=6)n.beam=m.beam=true
    }
  }
}

function locate(picture:Picture){
  const {data,width,height}=picture
  const found=staves(data,width,height)
  const pairs=systems(found,data,width).filter(s=>s.grand)
  // The gaps between white rules on a dark page can themselves look
  // like five black rules. Check the paper inside the system, avoiding
  // black borders or a dark keyboard inset outside it.
  let dark=0,total=0
  const area=pairs[0]??{left:0,right:width,top:0,bottom:height}
  for(let y=area.top;y<area.bottom;y++)for(let x=area.left+3;x<area.right;x+=31){
    total++
    if(data[4*(y*width+x)+1]<110)dark++
  }
  if(dark<total*.5)return {picture,found,pairs}
  const negative=new Uint8ClampedArray(data.length)
  for(let i=1;i<data.length;i+=4)negative[i]=255-data[i]
  const lines=staves(negative,width,height)
  const inverted=systems(lines,negative,width).filter(s=>s.grand)
  return inverted.length?{picture:{data:negative,width,height},found:lines,pairs:inverted}:{picture,found,pairs}
}

export function readStaves(frame:Picture):StaffRow[]{
  const {picture,found,pairs}=locate(frame)
  const rows:StaffRow[]=[]
  for(const system of pairs){
    const i=found.findIndex(staff=>staff.top===system.top)
    const upper=found[i],lower=found[i+1]
    const mid=(upper.bottom+lower.top)/2
    const heads=[
      ...candidates(picture,upper,'R',i?(found[i-1].bottom+upper.top)/2:0,mid),
      ...candidates(picture,lower,'L',mid,found[i+2]?(lower.bottom+found[i+2].top)/2:picture.height)
    ].sort((a,b)=>a.x-b.x||b.y-a.y)
    if(heads.length>=5){
      beams(picture,heads,system.unit)
      rows.push({unit:system.unit,heads})
    }
  }
  return rows
}

// Ignore movement in a pianist/keyboard inset outside the system. Use a
// sparse comparison so a moving playhead or a few tinted notes do not
// count as page turns. No video frames are kept after a turn is confirmed.
export function scoreBand(frame:Picture){
  const {pairs:rows}=locate(frame)
  if(!rows.length)return
  return {top:rows[0].top,bottom:rows.at(-1)!.bottom}
}

export class PageTracker{
  readonly pages:ScorePage[]=[]
  private last?:Picture
  private start=0
  private previous=0
  private confirmed=false
  private current?:ScorePage
  constructor(private band:{top:number,bottom:number}){}

  private same(frame:Picture,prior:Picture){
    const {width:w,data}=frame
    const {top,bottom}=this.band
    const stride=Math.max(2,Math.floor(w/260))
    let total=0,changed=0
    for(let y=top;y<bottom;y+=stride)for(let x=0;x<w;x+=stride){
      const i=(y*w+x)*4+1
      if(Math.abs(data[i]-prior.data[i])>55)changed++
      total++
    }
    return changed<total*.038
  }

  read(frame:Picture,t:number){
    const middle=(t+this.previous)*.5
    this.previous=t
    if(!this.last||!this.same(frame,this.last)){
      if(this.current)this.current.end=middle
      this.current=undefined
      this.start=this.last?middle:0
      this.last=frame
      this.confirmed=false
      return
    }
    if(this.confirmed)return
    const rows=readStaves(frame)
    this.confirmed=true
    if(rows.length){
      this.current={start:this.start,end:t,rows}
      this.pages.push(this.current)
    }
  }

  finish(end:number){
    if(this.current)this.current.end=end
    this.last=undefined
    return this.pages
  }
}
