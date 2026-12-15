// Read positions before PDF.js combines nearby text into words. Music fonts
// put the baseline of each head on the pitch it represents. Spacing and the
// relative positions of drawn lines carry the rhythm.
type Matrix = ArrayLike<number>
type Point = {x:number,y:number}
export type Glyph = Point & {char:string, width:number, size:number, font:string}
export type Line = {x:number, y:number, x2:number, y2:number, weight:number}
export type Engraving = {
  width:number, height:number, glyphs:Glyph[], lines:Line[], beams:Line[], arcs:Line[]
}
type Graphics = {transform:Matrix, width:number, height:number}
type Operators = {fnArray: number[], argsArray: unknown[][]}
type PdfGlyph = {unicode?:string, width:number, isSpace:boolean}
const identity=[1,0,0,1,0,0]
function multiply(a:Matrix,b:Matrix){
  return [a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],
          a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],
          a[0]*b[4]+a[2]*b[5]+a[4],a[1]*b[4]+a[3]*b[5]+a[5]]
}
function position(m:Matrix,x:number,y:number){
  return {x:m[0]*x+m[2]*y+m[4],y:m[1]*x+m[3]*y+m[5]}
}

// PDF.js 6 packs the path as moveTo(0), lineTo(1), cubic(2),
// quadratic(3) and close(4). Ignore unrelated illustrations and clip paths.
function path(page:Engraving,m:Matrix,points:Matrix,weight:number){
  if(!points||points.length<6)return
  let line:Point[]=[], bend:Point|undefined
  const finish=()=>{
    if(line.length<2)return
    const [a,b,c,d]=line
    if(bend){
      if(b.x>a.x+.25)page.arcs.push({...a,x2:b.x,y2:b.y,weight:bend.y-a.y})
    }else if(line.length===2){
      const [p,q]=a.x<b.x||a.x===b.x&&a.y<b.y?[a,b]:[b,a]
      page.lines.push({...p,x2:q.x,y2:q.y,weight})
    }else if(line.length>=4 && line.length<=5){
      const [p,q,r,s]=[a,b,c,d].sort((u,v)=>u.x-v.x||u.y-v.y)
      const w=s.x-p.x,h=Math.abs(q.y-p.y)
      if(Math.abs(p.x-q.x)>.1||Math.abs(r.x-s.x)>.1||Math.abs(h-Math.abs(s.y-r.y))>.15)return
      if(w<1.6 && h>2)
        page.lines.push({x:p.x+w/2,y:p.y,x2:p.x+w/2,y2:q.y,weight:w})
      else if(w>2 && h<1.5 && Math.abs(p.y-r.y)<.1)
        page.lines.push({x:p.x,y:p.y+h/2,x2:r.x,y2:r.y+h/2,weight:h})
      if(w>=1.2&&h>=.8&&h<12)
        page.beams.push({x:p.x,y:(p.y+q.y)/2,x2:r.x,y2:(r.y+s.y)/2,weight:h})
    }
  }
  for(let i=0;i<points.length;){
    const command=points[i++]
    if(command===0||command===4){
      finish()
      line=[]
      bend=undefined
      if(command===4)continue
    }else if(command===2||command===3){
      bend??=position(m,points[i],points[i+1])
      i+=command===2?4:2
    }else if(command!==1)return
    line.push(position(m,points[i],points[i+1]))
    i+=2
  }
  finish()
}

export function geometry(view:Graphics,ops:Operators,O:Readonly<Record<string,number>>):Engraving{
  const page:Engraving={width:view.width,height:view.height,glyphs:[],lines:[],beams:[],arcs:[]}
  let st={ctm:view.transform,text:identity as Matrix,lineWidth:1,font:'',size:0,leading:0,scale:1,
    rise:0,charSpace:0,wordSpace:0,x:0,y:0,start:0}
  const stack:typeof st[]=[]
  const move=(dx:number,dy:number)=>{st.x=st.start+=dx;st.y+=dy}
  function show(text:(PdfGlyph|number)[]){
    const m=multiply(st.ctm,st.text)
    const unit=Math.hypot(m[0],m[1])*st.scale
    for(const g of text){
      if(typeof g==='number'){st.x-=g*.001*st.size*st.scale;continue}
      const advance=g.width*.001*st.size
      if(g.unicode?.trim())page.glyphs.push({
        ...position(m,st.x,st.y+st.rise),char:g.unicode,width:Math.abs(advance*unit),
        size:Math.abs(st.size)*Math.hypot(m[2],m[3]),font:st.font
      })
      st.x+=(advance+st.charSpace+(g.isSpace?st.wordSpace:0))*st.scale
    }
  }
  for(let i=0;i<ops.fnArray.length;i++){
    const fn=ops.fnArray[i], a=ops.argsArray[i] as number[]
    switch(fn){
      case O.save:stack.push({...st});break
      case O.paintFormXObjectBegin:{
        stack.push({...st})
        const matrix=ops.argsArray[i][0] as Matrix
        if(matrix)st.ctm=multiply(st.ctm,matrix)
        break
      }
      case O.restore:case O.paintFormXObjectEnd:st=stack.pop()??st;break
      case O.transform:st.ctm=multiply(st.ctm,a);break
      case O.setLineWidth:st.lineWidth=a[0];break
      case O.constructPath:{
        if(a[0]===O.endPath)break
        const paths=ops.argsArray[i][1] as Matrix[]
        if(paths)for(const pts of paths)path(page,st.ctm,pts,st.lineWidth*Math.hypot(st.ctm[0],st.ctm[1]))
        break
      }
      case O.beginText:st.text=identity;st.x=st.y=st.start=0;break
      case O.setFont:st.font=String(a[0]);st.size=a[1];break
      case O.setLeading:st.leading=a[0];break
      case O.setHScale:st.scale=a[0]*.01;break
      case O.setTextRise:st.rise=a[0];break
      case O.setCharSpacing:st.charSpace=a[0];break
      case O.setWordSpacing:st.wordSpace=a[0];break
      case O.setTextMatrix:st.text=typeof a[0]==='number'?a:ops.argsArray[i][0] as Matrix;st.x=st.y=st.start=0;break
      case O.setLeadingMoveText:st.leading=-a[1];move(a[0],a[1]);break
      case O.moveText:move(a[0],a[1]);break
      case O.nextLine:move(0,-st.leading);break
      case O.showText:case O.showSpacedText:show(ops.argsArray[i][0] as (PdfGlyph|number)[]);break
    }
  }
  return page
}
