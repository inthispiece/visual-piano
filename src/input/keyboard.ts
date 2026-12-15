import { clamp, keyOf, type Note, type Side } from '../music/score'

/** Fixed front-on 88-key diagram. Distances are normalised to the frame. */
export type Keyboard={left:number,step:number,black:number,white:number}
type Pixels={data:ArrayLike<number>,width:number,height:number}
type Active={at:number,midi:number,hue:number}
export type Light=Active&{off:number}
export type Marked=Light&{hint:Side}
const dark:number[]=[],centers:number[]=[]
for(let midi=21,w=0;midi<=108;midi++){
  if(keyOf(midi).black){dark.push(w);centers.push(w)}
  else{centers.push(w+.5);w++}
}
const dist=(a:number,b:number)=>Math.acos(clamp(Math.cos(a-b),-1,1))

// Use the clumps of two and three black keys to disambiguate pitch. Fit
// scale and origin from many edges rather than assuming a camera crop.
function fit(xs:number[],width:number){
  let best=26,result:{left:number,step:number}|undefined
  for(let a=0;a<Math.min(xs.length,7);a++)for(let b=xs.length-1;b>=xs.length-7;b--){
    for(let s=0;s<3;s++)for(let e=dark.length-1;e>=dark.length-3;e--){
      const step=(xs[b]-xs[a])/(dark[e]-dark[s]),left=xs[a]-dark[s]*step
      if(step*52<width*.59||left<-.4*step||left+step*52>width+step*.4)continue
      let n=0,sx=0,sy=0,sxx=0,sxy=0,err=0,j=0
      for(const x of dark){
        const goal=left+step*x
        while(j+1<xs.length&&Math.abs(xs[j+1]-goal)<Math.abs(xs[j]-goal))j++
        const y=xs[j],d=Math.abs(y-goal)/step
        if(d>.24)continue
        n++;sx+=x;sy+=y;sxx+=x*x;sxy+=x*y;err+=d*d
      }
      if(n-err*3<=best)continue
      const scale=(n*sxy-sx*sy)/(n*sxx-sx*sx)
      best=n-err*3
      result={left:(sy-scale*sx)/n,step:scale}
    }
  }
  return result
}

export function detectKeyboard({data,width:w,height:h}:Pixels):Keyboard|null{
  if(w<410||h<50)return null
  const luma=(x:number,y:number)=>{
    const p=4*(y*w+Math.floor(x))
    return (data[p]+2*data[p+1]+data[p+2])/4
  }
  for(let y=1;y<h-4;y+=Math.max(2,Math.round(h/220))){
    const xs:number[]=[]
    let start=-1
    for(let x=0;x<w;x++){
      if(luma(x,y)<102){if(start<0)start=x}
      else if(start>=0){
        if(x-start>=Math.max(3,w*.004)&&x-start<w*.017)xs.push((x+start)/2)
        start=-1
      }
    }
    if(xs.length<28||xs.length>77)continue
    const grid=fit(xs,w)
    if(!grid)continue
    const {left,step}=grid
    const values=(v:number)=>{
      let whites=0,blacks=0
      for(let i=0;i<52;i++)if(luma(left+step*(i+.5),v)>148)whites++
      // Vertical separators between white keys are also dark at the
      // exact centre. Test both sides to require a real black key.
      for(const x of dark)if(luma(left+step*(x-.14),v)<107&&luma(left+step*(x+.14),v)<107)blacks++
      return {whites,blacks}
    }
    const alternating=(v:number)=>{
      const {whites,blacks}=values(v)
      return whites>=39&&blacks>=25
    }
    if(!alternating(y))continue
    let top=y,bottom=y
    while(top>0&&alternating(top-1))top--
    while(bottom+1<h&&alternating(bottom+1))bottom++
    if(bottom-top<step*.74)continue
    let end=bottom+1
    while(end<h&&values(end).whites>=38)end++
    if(end-bottom<step*.43)continue
    return {left:left/w,step:step/w,black:(top+(bottom-top)*.39)/h,white:(bottom+(end-bottom)*.58)/h}
  }
  return null
}

export function aligned(a:Keyboard,b:Keyboard){
  return Math.abs(a.left-b.left)<a.step*.22&&Math.abs(a.step-b.step)*52<a.step*.28&&
    Math.abs(a.black-b.black)<.018&&Math.abs(a.white-b.white)<.018
}

function hue(r:number,g:number,b:number){
  const high=Math.max(r,g,b),chroma=high-Math.min(r,g,b)
  if(high<90||chroma<35||chroma/high<.18)return NaN
  return Math.atan2(1.73205*(g-b),2*r-g-b)
}

// Only two thin rows need to leave the video decoder after calibration.
// The chroma can change during a fade. Track a colour until the key rises,
// or until the other hand strikes it without a blank frame in between.
export class KeyTracker{
  readonly lights:Light[]=[]
  private held: (Active|undefined)[]=[]
  private previous=0
  private count=0
  private valid=0
  constructor(private frame:Keyboard){}
  read({data,width}:Pixels,at:number){
    const edge=this.count?Math.max(0,at-Math.min(.032,(at-this.previous)/2)):Math.max(0,at)
    this.previous=at
    this.count++
    let white=0,black=0
    const colors:number[]=[]
    for(let i=0;i<88;i++){
      const isBlack=keyOf(i+21).black
      const x=Math.floor(width*(this.frame.left+this.frame.step*centers[i]))
      const p=4*(x+(isBlack?0:width))
      const r=data[p],g=data[p+1],b=data[p+2]
      if(!isBlack&&g>132)white++
      if(isBlack&&g<108)black++
      colors.push(hue(r,g,b))
    }
    const visible=white>=34&&black>=23&&colors.filter(Number.isFinite).length<=16
    if(visible)this.valid++
    for(let i=0;i<88;i++){
      const tint=visible?colors[i]:NaN
      const held=this.held[i]
      if(held&&(!Number.isFinite(tint)||dist(held.hue,tint)>.62)){
        if(edge>held.at)this.lights.push({...held,off:edge})
        this.held[i]=undefined
      }
      if(!this.held[i]&&Number.isFinite(tint))this.held[i]={at:edge,midi:i+21,hue:tint}
    }
  }
  finish(end:number){
    for(const h of this.held)if(h&&h.at<end)this.lights.push({...h,off:end})
    if(this.count<8||this.valid<this.count*.73||this.lights.length>100000)return []
    return splitColors(this.lights)
  }
}

// Estimate the palette for each performance. Hand colours vary across apps.
export function splitColors(lights:Light[]):Marked[]{
  if(lights.length<8)return []
  const bins=new Array<number>(36).fill(0)
  const scale=Math.PI/18
  for(const a of lights)bins[(Math.round(a.hue/scale)+36)%36]++
  const peak=()=>bins.indexOf(Math.max(...bins))*scale
  let a=peak()
  for(let i=0;i<36;i++)if(dist(a,i*scale)<.72)bins[i]=0
  let b=peak()
  const group=(n:Light)=>dist(a,n.hue)<=dist(b,n.hue)?0:1
  const mean=(cluster:Light[])=>Math.atan2(cluster.reduce((s,p)=>s+Math.sin(p.hue),0),cluster.reduce((s,p)=>s+Math.cos(p.hue),0))
  let clusters:Light[][]=[]
  for(let k=0;k<3;k++){
    clusters=[[],[]]
    for(const n of lights)if(Math.min(dist(a,n.hue),dist(b,n.hue))<.51)clusters[group(n)].push(n)
    if(clusters.some(c=>c.length<Math.max(2,lights.length*.035)))return []
    a=mean(clusters[0]);b=mean(clusters[1])
  }
  if(dist(a,b)<.7||clusters[0].length+clusters[1].length<.87*lights.length)return []
  const pitch=(v:Light[])=>v.reduce((s,n)=>s+n.midi,0)/v.length
  const diff=pitch(clusters[0])-pitch(clusters[1])
  if(Math.abs(diff)<3)return []
  const left=diff<0?0:1
  const marked:Marked[]=[]
  for(let i=0;i<2;i++)for(const n of clusters[i])marked.push({...n,hint:i===left?'L':'R'})
  return marked.sort((a,b)=>a.at-b.at||a.midi-b.midi)
}

// Match pitches before accepting a colour as evidence. Shift by the median
// video/audio offset, preserving the finer attack times heard in the audio.
// A colour may stay on across repeated attacks on the very same piano key.
export function combineKeyboard(audio:Note[],lights:Marked[]){
  if(lights.length<8||audio.length<8)return null
  const lanes=Array.from({length:88},()=>[] as Note[])
  for(const n of audio)if(keyOf(n.midi))lanes[n.midi-21].push(n)
  for(const lane of lanes)lane.sort((a,b)=>a.at-b.at)
  const closest=(midi:number,at:number)=>{
    const lane=lanes[midi-21]
    if(!lane?.length)return
    let lo=0,hi=lane.length
    while(lo<hi){
      const i=(lo+hi)>>1
      if(lane[i].at<at)lo=i+1
      else hi=i
    }
    if(!lo||lo<lane.length&&lane[lo].at-at<at-lane[lo-1].at)return lane[lo]
    return lane[lo-1]
  }
  const differences:number[]=[]
  for(const n of lights){
    const near=closest(n.midi,n.at)
    if(near&&Math.abs(near.at-n.at)<.19)differences.push(near.at-n.at)
  }
  if(differences.length<lights.length*.42)return null
  differences.sort((a,b)=>a-b)
  const delta=differences[differences.length>>1]
  const used=new Set<Note>()
  const events=lights.map(l=>{
    const start=Math.max(0,l.at+delta),end=l.off+delta
    const n=closest(l.midi,start)
    const attacks:Note[]=[]
    if(n&&!used.has(n)&&Math.abs(n.at-start)<.066){
      attacks.push(n)
      used.add(n)
    }
    return {start,end,l,attacks}
  })
  const aligned=used.size
  if(aligned<lights.length*.48||aligned<audio.length*.32)return null
  const detailed=aligned>=lights.length*.79&&aligned>=audio.length*.62
  for(const {start,end,l,attacks} of events){
    const lane=lanes[l.midi-21]
    const first=attacks[0]?.at??start
    let lo=0,hi=lane.length
    while(lo<hi){
      const i=(lo+hi)>>1
      if(lane[i].at<first+.049)lo=i+1
      else hi=i
    }
    for(let i=lo;i<lane.length&&lane[i].at<end-.065;i++){
      const n=lane[i]
      if(!used.has(n)){
        attacks.push(n);used.add(n)
      }
    }
  }
  const notes:Note[]=[]
  let repeated=0
  for(const {start,end,l,attacks} of events){
    // If the first attack was missed in the audio, a later re-strike
    // must not consume the earlier colour transition.
    const addFirst=detailed&&end-start>.035&&(!attacks.length||attacks[0].at-start>.066)
    if(addFirst){
      const off=attacks.length?Math.min(end,attacks[0].at-.018):end
      notes.push({at:start,off,tail:off,midi:l.midi,hint:l.hint,velocity:.53})
    }
    repeated+=Math.max(0,attacks.length-(addFirst?0:1))
    for(const [i,n] of attacks.entries()){
      const next=attacks[i+1]
      const limit=next?next.at-.018:end
      const off=clamp(n.off,n.at+.027,Math.max(n.at+.027,limit))
      notes.push({...n,hint:l.hint,off,tail:Math.max(off,n.tail)})
    }
  }
  if(!detailed)for(const n of audio)if(!used.has(n))notes.push(n)
  notes.sort((a,b)=>a.at-b.at||a.midi-b.midi)
  return {notes,aligned,repeated,delta}
}
