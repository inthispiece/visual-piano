import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {engravedPage,musicContext} from '../src/input/engraving'
import {geometry,type Engraving} from '../src/input/pdf-geometry'

function page(){
  const p:Engraving={width:260,height:180,glyphs:[],lines:[],beams:[],arcs:[]}
  const line=(x:number,y:number,x2:number,y2:number)=>p.lines.push({x,y,x2,y2,weight:.5})
  const glyph=(char:string,x:number,y:number,width=7)=>p.glyphs.push({x,y,width,char,size:20,font:'fixture'})
  for(const top of [40,100])for(let i=0;i<5;i++){
    const y=top+5*i
    line(10,y,130,y);line(130,y,250,y)
  }
  for(const x of [10,130,250])line(x,40,x,120)
  return {p,glyph,line}
}

test('operator transforms, kerning and relative text positioning are retained',()=>{
  const codes={save:1,transform:2,beginText:3,setFont:4,setTextMatrix:5,showText:6,moveText:7,
    constructPath:8,endPath:9,restore:10}
  const g={unicode:'\ue12d',width:125}
  const p=geometry({width:260,height:180,transform:[1,0,0,-1,0,180]},
    {fnArray:[1,2,3,4,5,6,7,6,8,10,8],argsArray:[[],[.5,0,0,.5,10,20],[],['test',80],
      [Float32Array.of(1,0,0,1,20,180)],[[g,-125,g]],[80,-10],[[g]],
      [20,[Float32Array.of(0,4,1,1,4,21)]],[],[20,[Float32Array.of(0,0,0,1,10,0)]]]},codes)
  assert.deepEqual(p.glyphs.map(a=>[a.x,a.y,a.width]),[[20,70,5],[30,70,5],[60,75,5]])
  assert.deepEqual(p.lines.map(l=>[l.x,l.y,l.x2,l.y2]),[[12,149.5,12,159.5],[0,180,10,180]])
})

test('two clefs, bar accidentals, key signature, adjacent eighths and 5/4 change',()=>{
  const {p,glyph,line}=page()
  glyph('\ue19e',12,55);glyph('\ue19c',12,105)
  glyph('\ue10e',26,40);glyph('\ue10e',26,105)
  glyph('\ue12d',42,40);glyph('\ue12d',55,40)
  line(42.25,41,42.25,60);line(55.25,41,55.25,60)
  p.beams.push({x:42,y:60,x2:55.5,y2:60,weight:2.4})
  glyph('\ue113',63,40);glyph('\ue12d',70,40);glyph('\ue12c',96,40)
  glyph('\ue12b',42,105)
  glyph('5',138,50);glyph('4',138,60)
  glyph('\ue12b',154,40);glyph('\ue12d',224,60)
  const result=engravedPage(p,musicContext(),60)!
  assert.equal(result.bars,2)
  assert.equal(result.beats,9)
  assert.deepEqual(result.notes.map(n=>[n.at,n.midi,n.hint,n.tail]),[
    [0,78,'R',.5],[0,54,'L',4],[.5,78,'R',1],[1,77,'R',2],[2,77,'R',4],
    [4,78,'R',8],[8,64,'R',9]
  ])
})

test('Sibelius-style sixteenths, dotted release and tie across a barline',()=>{
  const {p,glyph,line}=page()
  glyph('\uf026',12,55);glyph('\uf03f',12,105)
  for(let i=0;i<4;i++){
    glyph('\uf0cf',35+10*i,50)
    line(35.2+10*i,51,35.2+10*i,68)
  }
  for(const y of [63.3,67])p.beams.push({x:35,y,x2:65.2,y2:y,weight:2.4})
  glyph('\uf0fa',83,55);glyph('\uf0aa',92,52.5)
  glyph('\uf077',140,55)
  p.arcs.push({x:90,y:58,x2:141,y2:58,weight:4})
  const result=engravedPage(p,musicContext(),120)!
  assert.equal(result.heads,6)
  assert.deepEqual(result.notes.map(n=>[n.at,n.tail]),[[0,.125],[.125,.25],[.25,.375],[.375,.5],[.5,4]])
})

test('the octave bracket stops before the adjacent note and the next page inherits time',()=>{
  const {p,glyph,line}=page()
  glyph('\ue050',12,55);glyph('\ue062',12,105)
  glyph('\ue510',36,22)
  line(80,17,80,24.5)
  glyph('\ue0a3',40,60);glyph('\ue0a3',88,60)
  const context=musicContext()
  const result=engravedPage(p,context,60,12)!
  assert.deepEqual(result.notes.map(n=>[n.at,n.midi]),[[12,76],[14,64]])
  p.glyphs.length=0
  glyph('\ue0a4',50,60)
  assert.equal(engravedPage(p,context,60),null)
  glyph('\ue050',12,55);glyph('\ue062',12,105)
  p.lines.length=0
  assert.equal(engravedPage(p,context,60),null)
})
