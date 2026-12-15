import type {Engraving, Glyph, Line} from './pdf-geometry'
import {clamp, keyOf, type Note} from '../music/score'

// Only use a private-use mapping if the page also has matching clefs,
// noteheads and regularly spaced staff rules. Unknown fonts go to OMR.
type Alphabet = {
  treble:string, bass:string, heads:string, rests:string, dot:string,
  accidentals:string, flags:string, common:string, digits:string, octave:string
}
const fonts:Alphabet[]=[
  {treble:'\ue19e',bass:'\ue19c\ue19d',heads:'\ue12d\ue12c\ue12b',
    rests:'\ue100\ue101\ue107\ue109\ue10a\ue10b',dot:'\ue127',
    accidentals:'\ue11a\ue114\ue113\ue10e\ue112',flags:'\ue190\ue194\ue191\ue195\ue192\ue196\ue193\ue197',
    common:'\ue1a4',digits:'0123456789',octave:'8'},
  {treble:'\uf026',bass:'\uf03f',heads:'\uf0cf\uf0fa\uf077',
    rests:'\uf0b7\uf0ee\uf0ce\uf0e4\uf0c5\uf0a8',dot:'\uf0aa',
    accidentals:'\uf0ba\uf062\uf06e\uf023\uf0dc',flags:'\uf06a\uf04a\uf072\uf052\uf0f0\uf0f1',
    common:'\uf063',digits:'\uf030\uf031\uf032\uf033\uf034\uf035\uf036\uf037\uf038\uf039',octave:'\uf0d2'},
  // SMuFL 1.4 (Bravura, Leland, etc.) with a valid ToUnicode map.
  {treble:'\ue050',bass:'\ue062',heads:'\ue0a4\ue0a3\ue0a2',
    rests:'\ue4e3\ue4e4\ue4e5\ue4e6\ue4e7\ue4e8\ue4e9',dot:'\ue1e7',
    accidentals:'\ue264\ue260\ue261\ue262\ue263',flags:'\ue240\ue241\ue242\ue243\ue244\ue245\ue246\ue247',
    common:'\ue08a\ue08b',digits:'\ue080\ue081\ue082\ue083\ue084\ue085\ue086\ue087\ue088\ue089',
    octave:'\ue510\ue511\ue512\ue513'}
]
type Staff={top:number,gap:number,left:number,right:number,clef:Glyph}
type Shift={from:number,to:number,staff:number,octaves:number}
type System={staves:Staff[],shifts:Shift[], left:number, right:number, gap:number, symbols:Glyph[],
  rules:Line[],beams:Line[],arcs:Line[],bars:number[],font:Alphabet,belonging:Map<Glyph,Staff>}
const byX=(a:{x:number},b:{x:number})=>a.x-b.x
const byY=(a:{y:number},b:{y:number})=>a.y-b.y
const abs=Math.abs
const between=(v:number,a:number,b:number)=>v>=a&&v<=b
const mid=(s:Staff)=>s.top+2*s.gap
function findStaves(page:Engraving,font:Alphabet){
  const rules:Line[]=[]
  const horizontal=page.lines.filter(l=>l.x>=-1&&l.y>=0&&l.y<=page.height&&l.x2<=page.width+1&&
    abs(l.y-l.y2)<.12&&l.x2-l.x>page.width*.03).sort(byX)
  for(const l of horizontal){
    const r=rules.find(r=>abs(r.y-l.y)<.18 && l.x<r.x2+1)
    if(r)r.x2=Math.max(r.x2,l.x2)
    else rules.push({...l})
  }
  const long=rules.filter(r=>r.x2-r.x>page.width*.24).sort(byY)
  const out:Staff[]=[]
  for(const first of long){
    if(out.some(s=>first.y<=s.top+4.3*s.gap))continue
    const near=long.filter(r=>abs(r.x-first.x)<3&&abs(r.x2-first.x2)<3&&r.y>=first.y)
    for(const next of near.slice(1)){
      const gap=next.y-first.y
      if(gap<1.7||gap>18)continue
      const rows=[2,3,4].map(i=>near.find(r=>abs((r.y-first.y)/gap-i)<.13))
      if(!rows[0]||!rows[1]||!rows[2])continue
      const g=(rows[2].y-first.y)/4
      const clef=page.glyphs.find(a=>between((a.x-first.x)/g,-.6,4.5)&&
        (font.treble.includes(a.char)&&abs(a.y-first.y-3*g)<g*.6||
         font.bass.includes(a.char)&&abs(a.y-first.y-g)<g*.6))
      if(!clef)continue
      out.push({top:first.y,gap:g,left:first.x,right:first.x2,clef})
      break
    }
  }
  return out
}

function systems(page:Engraving,font:Alphabet){
  const staves=findStaves(page,font)
  const out:System[]=[]
  const ledgers=page.lines.filter(l=>abs(l.y-l.y2)<.12&&l.x2-l.x>1&&l.x2-l.x<page.width*.09)
  // In dense systems a high ledger note may lie closer to the previous
  // bass staff. Check the short ledger rules between the head and the staff.
  const belonging=new Map<Glyph,Staff>()
  for(const a of page.glyphs){
    if(!font.heads.includes(a.char))continue
    let best=Infinity
    for(const s of staves){
      const d=abs(a.y-mid(s))/s.gap
      if(d>9||d>best+1)continue
      let cost=d+5*abs(2*d-Math.round(2*d))
      const x=a.x+.6*s.gap
      for(let k=3;k<d+.18;k++){
        const y=mid(s)+Math.sign(a.y-mid(s))*s.gap*k
        if(!ledgers.some(l=>l.x<x&&l.x2>x&&abs(l.y-y)<s.gap*.11))cost+=3
      }
      if(cost<best){best=cost;belonging.set(a,s)}
    }
  }
  const vertical=page.lines.filter(l=>abs(l.x2-l.x)<.2&&l.y2-l.y>1.5).sort(byX)
  const groups:Staff[][]=[]
  for(let i=0;i<staves.length;){
    const a=staves[i++],b=staves[i]
    const pair=b&&abs(a.gap/b.gap-1)<.1&&abs(a.left-b.left)<a.gap&&
      vertical.some(v=>between(v.x,a.left-1,a.right+1)&&v.y<=mid(a)&&v.y2>=mid(b))
    groups.push(pair?[a,staves[i++]]:[a])
  }
  for(const [i,group] of groups.entries()){
    const first=group[0],last=group.at(-1)!,{left,right,gap:g}=first
    const top=i?(mid(groups[i-1].at(-1)!)+mid(first))*.5:0
    const bottom=i+1<groups.length?(mid(groups[i+1][0])+mid(last))*.5:page.height
    const inSystem=(p:{x:number,y:number})=>between(p.x,left-g,right+g)&&between(p.y,top,bottom)
    const symbols=page.glyphs.filter(a=>belonging.has(a)?between(a.x,left-1,right+1)&&group.includes(belonging.get(a)!):
      inSystem(a)||between(a.y,top-4*g,bottom+4*g)&&between(a.x,left+4*g,right)&&/^[23567]$/.test(a.char)).sort(byX)
    const rules=vertical.filter(v=>between(v.x,left-g,right+g)&&v.y>top-5*g&&v.y2<bottom+5*g)
    const bars=[left]
    for(const l of rules){
      if(abs(l.y-first.top)>.3*g||abs(l.y2-last.top-4*last.gap)>.3*g)continue
      if(l.x>bars.at(-1)!+g*1.45 && l.x<right-g*1.4)bars.push(l.x)
    }
    bars.push(right)
    out.push({staves:group,left,right,gap:g,symbols,rules,bars,font,belonging,shifts:[],
      beams:page.beams.filter(inSystem),arcs:page.arcs.filter(inSystem)})
  }
  for(const a of page.glyphs){
    if(!font.octave.includes(a.char)||a.x<0||a.x>page.width||a.y<0||a.y>page.height)continue
    for(const sys of out){
      const g=sys.gap
      if(a.x<sys.left||a.x>sys.right||a.char==='8'&&(a.size<g*2.45||a.size>g*4))continue
      const end=vertical.find(v=>v.x>a.x+g&&v.x<sys.right+g&&between((v.y2-v.y)/g,1.15,1.94)&&
        Math.min(abs(v.y-a.y+g),abs(v.y2-a.y+g))<g*.57)
      if(!end)continue
      const up=abs(end.y-a.y+g)<abs(end.y2-a.y+g)
      const targets=sys.staves.map((s,staff)=>({staff,d:(mid(s)-a.y)*(up?1:-1)/g})).filter(t=>between(t.d,1.8,12))
      if(!targets.length)continue
      const staff=targets.sort((a,b)=>a.d-b.d)[0].staff
      sys.shifts.push({from:a.x-.1*g,to:end.x-.28*g,staff,octaves:up?1:-1})
      break
    }
  }
  return out
}

type Mark={glyph:Glyph,x:number,y:number,staff:number,rest:boolean,beats:number,stem?:Line,
  dir:number,shift:number,dots:number,midi?:number,alter?:number,degree?:number}
type Column={x:number,marks:Mark[],d:number,at:number}
type Bar={sys:System,marks:Mark[],chars:Glyph[],cols:Column[],left:number,right:number,time:number}
function nearest(staves:Staff[],y:number){
  return staves.length>1&&abs(y-mid(staves[1]))<abs(y-mid(staves[0]))?1:0
}
function stemOf(sys:System,m:Mark){
  const {gap:g,font}=sys
  // Seconds put one head on the opposite side of the shared stem.
  const w=clamp(m.glyph.width/g,.96,1.36)
  let best=Infinity
  for(const l of sys.rules){
    const dx=(l.x-m.x)/g
    if(dx<-.19||dx>w+.19||l.y2-l.y<g*1.48)continue
    const edge=Math.min(abs(dx-.05),abs(dx-w+.05))
    if(edge>.18)continue
    for(const dir of [-1,1]){
      const dy=dir*(m.y-(dir===1?l.y:l.y2))/g
      if(dy<-.34||dy>(l.y2-l.y)/g-1.15)continue
      const reverse=dir===1?dx>w/2:dx<w/2
      const penalty=edge*2+Math.min(.7,abs(dy+.16))+(reverse?.24:0)
      if(penalty<best){
        best=penalty;m.stem=l;m.dir=dir
      }
    }
  }
  if(!m.stem||m.beats!==1)return
  const x=m.stem.x,end=m.dir===1?m.stem.y2:m.stem.y
  const levels:number[]=[]
  for(const b of sys.beams){
    if(!between(x,b.x-.12*g,b.x2+.12*g)||!between(b.weight/g,.28,.82))continue
    const y=b.y+(b.y2-b.y)*(x-b.x)/(b.x2-b.x)
    const t=(end-y)*m.dir/g
    if(between(t,-.4,2.95)&&!levels.some(v=>abs(v-t)<.33))levels.push(t)
  }
  let count=0
  for(const t of levels.sort((a,b)=>a-b)){
    if(t>count*1.04+.52)break
    count++
  }
  if(!count)for(const f of sys.symbols){
    const k=font.flags.indexOf(f.char)
    if(k>=0 && abs(f.x-x)<g*.32&&abs(f.y-end)<g*1.18&&m.dir===(k%2?1:-1))count=1+(k>>1)
  }
  m.beats=2**-Math.min(count,5)
}
function symbolsIn(sys:System,left:number,right:number){
  const {font,staves,gap:g}=sys
  const chars=sys.symbols.filter(a=>a.x>=left-.05*g&&a.x<right-.05*g)
  const marks:Mark[]=[]
  const dots=chars.filter(q=>q.char===font.dot)
  for(const a of chars){
    const head=font.heads.indexOf(a.char),rest=font.rests.indexOf(a.char)
    if(head<0&&rest<0)continue
    const m:Mark={glyph:a,x:a.x,y:a.y,staff:sys.belonging.has(a)?staves.indexOf(sys.belonging.get(a)!):nearest(staves,a.y),rest:rest>=0,
      beats:head>=0?2**head:4*2**-rest,dir:0,shift:0,dots:0}
    if(head===0||head===1)stemOf(sys,m)
    if(head>=0&&a.size<staves[m.staff].clef.size*.7)m.beats=.0625
    marks.push(m)
  }
  const stems=new Map<Line,Mark[]>()
  for(const m of marks){
    if(!m.stem)continue
    const shared=stems.get(m.stem)??[]
    shared.push(m)
    stems.set(m.stem,shared)
  }
  for(const [stem,chord] of stems){
    if(chord.length<2)continue
    const y=chord.reduce((sum,m)=>sum+m.y,0)/chord.length
    const dir=abs(stem.y-y)<abs(stem.y2-y)?1:-1
    const origin=dir===1?stem.x-.05*g:stem.x-1.27*g
    const ref=chord.reduce((a,b)=>abs(a.x-origin)<abs(b.x-origin)?a:b)
    const staff=chord.every(m=>m.staff===chord[0].staff)?chord[0].staff:nearest(staves,y)
    for(const m of chord){m.x=ref.x;m.staff=staff;m.dir=dir;m.beats=ref.beats}
  }
  for(const dot of dots){
    const targets=marks.filter(m=>between((dot.x-m.glyph.x)/g,.56,3.45)&&abs(dot.y-m.y)<.66*g)
    const target=targets.sort((a,b)=>abs(dot.y-a.y)-abs(dot.y-b.y)+.35*(b.x-a.x)+.24*g*(a.dots-b.dots))[0]
    if(target)target.dots++
  }
  for(const m of marks){
    const dots=m.stem?Math.max(...stems.get(m.stem)!.map(n=>n.dots)):m.dots
    if(dots)m.beats*=dots>=2?1.75:1.5
  }
  return {marks:marks.sort(byX),chars}
}

function columns(marks:Mark[],g:number){
  const groups:Column[]=[]
  for(const m of marks){
    const prev=groups.at(-1)
    if(prev&&m.x-prev.x<.47*g){
      prev.marks.push(m)
      prev.d=Math.min(prev.d,m.beats)
    }else groups.push({x:m.x,marks:[m],d:m.beats,at:0})
  }
  return groups
}

function meter(sys:System,chars:Glyph[],x:number){
  const {font,staves,gap:g}=sys
  const s=staves[0]
  const symbols=chars.filter(a=>a.x<x&&abs(a.y-mid(s))<=g*2.35)
  if(symbols.some(a=>font.common.includes(a.char)))return 4
  const digits=symbols.filter(a=>font.digits.includes(a.char)&&a.size>g*2.8)
  const read=(upper:boolean)=>Number(digits.filter(a=>(a.y<=mid(s)+g*.35)===upper)
    .map(a=>font.digits.indexOf(a.char)).join(''))
  const top=read(true),bottom=read(false)
  if(top>0&&top<=24&&[2,4,8,16,32].includes(bottom))return top*4/bottom
}
function alphabet(page:Engraving){
  return fonts.find(font=>page.glyphs.some(a=>font.heads.includes(a.char))&&
    page.glyphs.some(a=>font.treble.includes(a.char)||font.bass.includes(a.char)))
}
function measures(page:Engraving,initial=4){
  const font=alphabet(page)
  if(!font)return []
  let time=initial
  const result:Bar[]=[]
  for(const sys of systems(page,font)){
    for(let i=1;i<sys.bars.length;i++){
      const left=sys.bars[i-1],right=sys.bars[i]
      const {marks,chars}=symbolsIn(sys,left,right)
      const first=marks[0]?.x??right
      time=meter(sys,chars,first)??time
      if(!marks.length)continue
      tuplets(sys,marks,chars)
      const cols=columns(marks.filter(m=>!m.rest||m.beats<4),sys.gap)
      fitRhythm(cols,time,right,sys.gap)
      result.push({sys,marks,chars,cols,left,right,time})
    }
  }
  return result
}

// Tuplet numbers can live on the far side of a beam or cross the grand
// staff. Match a group of equally valued stems by its actual centre line.
function tuplets(sys:System,marks:Mark[],chars:Glyph[]){
  const g=sys.gap,used=new Set<Line>()
  for(const a of chars){
    if(!/^[3567]$/.test(a.char)||a.size>g*2.3||a.x<sys.left+4*g)continue
    const count=+a.char
    let best=3.7,chosen:Mark[]=[]
    for(const dir of [-1,1]){
      const seen=new Set<Line>()
      const line=marks.filter(m=>{
        if(!m.stem||m.dir!==dir||m.beats>1||seen.has(m.stem))return false
        seen.add(m.stem)
        return true
      }).sort((m,n)=>m.stem!.x-n.stem!.x)
      for(let j=0;j+count<=line.length;j++){
        const group=line.slice(j,j+count)
        if(group.some(m=>m.beats!==group[0].beats||used.has(m.stem!)))continue
        const head=group[0].stem!,last=group.at(-1)!.stem!
        const y=(m:Mark)=>dir===1?m.stem!.y2:m.stem!.y
        const dx=abs((head.x+last.x)/2-a.x-a.width/2)/g
        if(dx>1.42)continue
        const dy=(a.y-a.size*.27-(y(group[0])+y(group.at(-1)!))*.5)/g
        if(abs(dy)>4||dy*dir<-.35)continue
        const jump=Math.max(...group.slice(1).map((m,k)=>abs(y(m)-y(group[k]))/g))
        const cost=dx*1.42+abs(abs(dy)-1.4)*.44+Math.max(0,jump-1)
        if(cost<best){chosen=group;best=cost}
      }
    }
    if(!chosen.length)continue
    for(const m of chosen)used.add(m.stem!)
    for(const m of marks)if(m.stem&&chosen.some(n=>n.stem===m.stem))
      m.beats*=(count===3?2:4)/count
  }
}

const same=(a:number,b:number)=>abs(a-b)<.0001
const sum=(ds:number[])=>ds.reduce((a,b)=>a+b,0)
// Start with the union of both staves. If there are displaced heads or
// overlapping voices, the densest complete voice supplies beat anchors.
function fitRhythm(cols:Column[],time:number,right:number,g:number){
  if(!cols.length)return
  const raw=cols.map(c=>c.d)
  const place=(lengths:number[])=>{
    let at=0
    for(const [i,c] of cols.entries()){c.at=at;at+=lengths[i]}
  }
  if(same(sum(raw),time)){place(raw);return}
  const remaining:number[]=[]
  const pulse=cols.map(c=>{
    remaining.push(...c.marks.map(m=>m.beats))
    const dt=Math.min(...remaining)
    for(let k=remaining.length-1;k>=0;k--){
      remaining[k]-=dt
      if(remaining[k]<.0001)remaining.splice(k,1)
    }
    return dt
  })
  if(same(sum(pulse),time)){place(pulse);return}
  type Anchor={index:number,at:number}
  let anchors:Anchor[]=[{index:0,at:0}],best=1
  for(const side of [0,1])for(const dir of [0,-1,1])for(const rests of [true,false]){
    let at=0
    const seq:Anchor[]=[]
    for(const [index,c] of cols.entries()){
      const group=c.marks.filter(m=>m.staff===side&&(!m.rest||rests)&&(!dir||m.dir===dir||!m.dir))
      if(!group.length)continue
      seq.push({index,at})
      at+=Math.min(...group.map(m=>m.beats))
    }
    if(!same(at,time))continue
    const value=seq.length-(cols[seq[0].index].x-cols[0].x)/g
    if(value>best){anchors=seq;best=value}
  }
  anchors.push({index:cols.length,at:time})
  for(let i=1;i<anchors.length;i++){
    const a=anchors[i-1],b=anchors[i],part=cols.slice(a.index,b.index)
    const end=cols[b.index]?.x??right,span=b.at-a.at
    const durations=fill(part,span,end,g)
    let at=a.at
    for(const [j,c] of part.entries()){c.at=at;at+=durations[j]}
  }
}

// A bar can have separate glyph columns for one physical attack (seconds,
// opposite stems, unisons). Prefer the written spacing and subdivision
// over stretching the timing of every other note in the measure.
function fill(cols:Column[],span:number,right:number,g:number){
  if(cols.length===1)return [span]
  const ds=cols.map(c=>c.d)
  if(same(sum(ds),span))return ds
  const widths=cols.map((c,j)=>Math.max(.05,((cols[j+1]?.x??right)-c.x)/g))
  const mean=sum(widths)/widths.length
  const start=cols[0].x
  const projected=(x:number)=>(x-start)/(right-start)*span
  // Track only plausible onset grids. The cap prevents malformed sheets
  // with thousands of symbols on a single line from monopolising the UI.
  type Route={cost:number,at:number,prev?:Route}
  let routes:Route[]=[{cost:0,at:0}]
  for(let j=0;j<cols.length;j++){
    const c=cols[j],width=widths[j],last=j===cols.length-1
    const target=last?span:projected(cols[j+1].x)
    const options=new Set([c.d,.125,.25,.5,1,1.5,2,span/cols.length])
    if(c.d<=.125)options.add(.0625)
    if(!last&&width<Math.max(1.42,.66*mean))options.add(0)
    const next=new Map<number,Route>()
    for(const route of routes){
      const left=span-route.at
      if(left<.0001)continue
      for(const d of last?[left]:options){
        if(!last&&d>left-.002)continue
        const at=route.at+d
        const scale=Math.max(span/cols.length,.125)
        const error=(target-at)/scale
        let cost=route.cost+.14*Math.min(5,error*error)
        if(d===0){
          cost+=.44+Math.max(0,width-1.26)*3
          if(c.marks.some(m=>cols[j+1].marks.some(n=>n.staff===m.staff&&n.dir===m.dir&&n.dir)))cost+=1.65
        }else if(!same(d,c.d)){
          const diff=Math.log2(d/c.d)
          cost+=(diff>0?1.4:.87)+.65*abs(diff)
          if(!last&&width<mean*.62&&diff>0)cost+=.8
        }
        const key=Math.round(at*3360)
        if(cost<(next.get(key)?.cost??Infinity))next.set(key,{at,cost,prev:route})
      }
    }
    routes=[...next.values()].sort((a,b)=>a.cost-b.cost).slice(0,64)
    if(!routes.length)return ds.map(d=>span*d/sum(ds))
  }
  let route=routes[0]
  const result:number[]=[]
  while(route.prev){result.push(route.at-route.prev.at);route=route.prev}
  return result.reverse()
}

const pitchClasses=[0,2,4,5,7,9,11]
const letter=(d:number)=>(d%7+7)%7
function degrees(a:{x:number,y:number},staff:Staff,sys:System){
  const {font}=sys
  let clef=staff.clef
  for(const s of sys.symbols){
    if(s.x>=a.x)break
    if((font.bass.includes(s.char)||font.treble.includes(s.char))&&abs(s.y-mid(staff))<2*staff.gap)clef=s
  }
  const bottom=font.treble.includes(clef.char)?30:18 // E4 or G2
  return bottom+Math.round(2*(staff.top+staff.gap*4-a.y)/staff.gap)
}

function pitches(bar:Bar,previous:number[]){
  const {sys,chars,marks,left}=bar
  const {font,gap:g,staves}=sys
  let key=left===sys.left?[0,0,0,0,0,0,0]:previous
  const changes=chars.filter(a=>font.accidentals.includes(a.char))
  const signs=new Set<Glyph>()
  const before=changes.filter(a=>a.x<marks[0].x-.4*g)
  // Key signatures repeat on both staves and survive bar lines. Local
  // accidentals are scoped to one written octave of a single staff.
  for(const a of before){
    if(abs(mid(staves[0])-a.y)>3.2*g)continue
    const other=staves[1]&&before.find(b=>b.char===a.char&&abs(a.x-b.x)<.33*g&&abs(mid(staves[1])-b.y)<3.2*g)
    if(staves.length>1&&!other||!other&&marks[0].x-a.x<g*2.1)continue
    if(!signs.size)key=[0,0,0,0,0,0,0]
    signs.add(a)
    if(other)signs.add(other)
    key[letter(degrees(a,staves[0],sys))]=font.accidentals.indexOf(a.char)-2
  }
  for(const a of changes){
    if(signs.has(a))continue
    const dest=marks.filter(m=>!m.rest&&between((m.glyph.x-a.x)/g,.2,6.5)&&abs(m.y-a.y)<g*.24)
      .sort((m,n)=>m.glyph.x-n.glyph.x)[0]
    if(dest)dest.alter=font.accidentals.indexOf(a.char)-2
  }
  const local=new Map<number,number>()
  for(const m of marks){
    if(m.rest)continue
    const d=degrees(m,staves[m.staff],sys),k=m.staff*128+d
    if(m.alter!=null)local.set(k,m.alter)
    const alter=local.get(k)??key[letter(d)]??0
    m.shift=sys.shifts.find(z=>m.staff===z.staff&&between(m.x,z.from,z.to))?.octaves??0
    m.degree=d
    m.midi=12*(Math.floor(d/7)+1+m.shift)+pitchClasses[letter(d)]+alter
  }
  return key
}

function dynamics(b:Bar){
  const signs:{x:number,value:number}[]=[]
  const {gap:g,staves}=b.sys
  const velocities:Record<string,number>={ppp:.29,pp:.37,p:.45,mp:.53,mf:.63,f:.73,ff:.82,fff:.9}
  const letters=b.chars.filter(c=>/^[mpf]$/.test(c.char)&&between(c.size/g,1.78,4.1)&&
    between(c.y,staves[0].top-1.5*g,staves.at(-1)!.top+9*g))
  for(let i=0;i<letters.length;i++){
    const start=letters[i]
    let word=start.char
    while(i+1<letters.length){
      const end=letters[i],n=letters[i+1]
      if(n.font!==start.font||abs(n.y-start.y)>.28*g||n.x-end.x-end.width>.48*g)break
      word+=n.char
      i++
    }
    if(velocities[word])signs.push({x:start.x,value:velocities[word]})
  }
  return signs
}

function hasTie(m:Mark,sys:System,start:boolean){
  const g=sys.gap
  return sys.arcs.some(a=>{
    if(abs(a.y-a.y2)>.34*g||abs(a.weight)>2.65*g)return false
    const dy=(a.y-m.y)*Math.sign(a.weight)/g
    const dx=((start?a.x:a.x2)-m.glyph.x)/g
    return between(dy,.1,1.02)&&(start?between(dx,.59,2.75):between(dx,-.85,.96))
  })
}

export type MusicContext={meter:number,velocity:number,key:number[],ties:Map<number,Note>}
export const musicContext=():MusicContext=>({meter:4,velocity:.63,key:[],ties:new Map()})
export type MusicPage={notes:Note[],beats:number,bars:number,heads:number}
// Keep one clock across pages, even if the final measure ends in a rest.
export function engravedPage(page:Engraving,ctx:MusicContext,bpm:number,offset=0):MusicPage|null{
  const bars=measures(page,ctx.meter)
  if(!bars.length)return null
  const {font}=bars[0].sys
  const visible=page.glyphs.filter(a=>font.heads.includes(a.char)&&between(a.x,0,page.width)&&between(a.y,0,page.height))
  const matched=bars.reduce((count,b)=>count+b.marks.filter(m=>!m.rest).length,0)
  if(matched<visible.length*.9)return null
  const notes:Note[]=[],seconds=60/bpm
  let beats=0,heads=0
  for(const bar of bars){
    const {sys,time}=bar
    ctx.meter=time
    ctx.key=pitches(bar,ctx.key)
    const signs=dynamics(bar)
    for(const c of bar.cols){
      while(signs.length&&signs[0].x<=c.x+sys.gap)ctx.velocity=signs.shift()!.value
      const at=offset+(beats+c.at)*seconds
      const headsHere=c.marks.filter(m=>m.midi!=null)
      const highest=Math.max(...headsHere.map(m=>m.midi!))
      for(const m of headsHere){
        heads++
        const id=m.staff*128+m.degree!
        const old=ctx.ties.get(id)
        const tail=offset+(beats+Math.min(time,c.at+m.beats))*seconds
        const off=tail-Math.min(.035,(tail-at)*.09)
        if(old&&abs(old.tail-at)<.035&&(old.midi===m.midi||m.alter==null)&&hasTie(m,sys,false)){
          old.tail=tail
          old.off=off
          if(!hasTie(m,sys,true))ctx.ties.delete(id)
          continue
        }
        ctx.ties.delete(id)
        if(!keyOf(m.midi!)||off<=at)continue
        const accent=same(c.at,0)?.04:same(c.at,Math.round(c.at))?.014:-.015
        const melody=highest===m.midi&&(!m.staff||headsHere.length>1)
        const velocity=clamp(ctx.velocity+accent+(melody?.035:-.028)-(m.staff?.055:0)
          +.022*Math.sin((beats+c.at)*1.75),.18,.98)
        const note:Note={at,midi:m.midi!,off,tail,velocity}
        if(sys.staves.length===2)note.hint=m.staff?'L':'R'
        notes.push(note)
        if(hasTie(m,sys,true))ctx.ties.set(id,note)
      }
    }
    beats+=time
  }
  return heads&&notes.length>=.5*heads?{notes,beats,bars:bars.length,heads}:null
}
