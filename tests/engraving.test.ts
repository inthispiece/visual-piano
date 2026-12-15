import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {engravedPage,musicContext,quarterTempo} from '../src/input/engraving'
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

test('a hookless octave rule must reach the right edge and apply only to its own staff',()=>{
  const {p,glyph,line}=page()
  glyph('\ue050',12,55);glyph('\ue062',12,105)
  glyph('\ue510',36,22)
  glyph('\ue0a3',40,60);glyph('\ue0a3',88,60)
  glyph('\ue0a2',160,60);glyph('\ue0a2',160,105)
  assert.deepEqual(engravedPage(p,musicContext(),60)!.notes.map(n=>n.midi),[64,64,64,53])
  line(45,17,250,17)
  const result=engravedPage(p,musicContext(),60)!
  assert.deepEqual(result.notes.map(n=>n.midi),[76,76,76,53])
})

test('a re-strike in a second voice carries an existing tie across a bar without a third attack',()=>{
  const {p,glyph}=page()
  glyph('\ue19e',12,55);glyph('\ue19c',12,105)
  glyph('\ue12b',40,55);glyph('\ue12d',40,45)
  glyph('\ue12d',62,55);glyph('\ue12d',84,45);glyph('\ue12d',106,45)
  glyph('\ue12b',144,55)
  p.arcs.push({x:48,y:58,x2:144,y2:58,weight:4})
  const result=engravedPage(p,musicContext(),60)!
  const same=result.notes.filter(n=>n.midi===67)
  assert.equal(same.length,2)
  assert.ok(same[1].at>0&&same[1].at<4)
  assert.ok(same[1].off<4)
  assert.equal(same[1].tail,8)
})

test('printed tempo needs a quarter note, an adjacent equals sign and a plausible BPM',()=>{
  const {p,glyph}=page()
  glyph('q',42,22);glyph('=',53,22);glyph('8',63,22);glyph('5',70,22)
  assert.equal(quarterTempo(p),undefined)
  p.glyphs[0].font='Music'
  assert.equal(quarterTempo(p),85)
  p.glyphs[0].char='♩'
  p.glyphs[2].char='1'
  glyph('2',77,22)
  assert.equal(quarterTempo(p),152)
  p.glyphs[2].char='3'
  assert.equal(quarterTempo(p),undefined)
  p.glyphs[2].char='1'
  p.glyphs[1].y+=30
  assert.equal(quarterTempo(p),undefined)
})

test('a marked trill follows the key signature and ends exactly on the next beat',()=>{
  const {p,glyph}=page()
  glyph('\ue19e',12,55);glyph('\ue19c',12,105)
  glyph('\ue10e',26,40);glyph('\ue10e',26,105)
  glyph('\ue12b',40,42.5);glyph('\ue171',41,26);glyph('\ue17f',46,22)
  glyph('\ue12b',140,55);glyph('\ue171',141,30)
  const result=engravedPage(p,musicContext(),80)!
  assert.equal(result.trills,1)
  assert.equal(result.beats,8)
  const {notes}=result
  assert.equal(notes.length,26)
  for(let i=0;i<25;i++){
    const n=notes[i]
    assert.equal(n.midi,i%2?78:76)
    assert.ok(n.at<n.off&&n.off<n.tail)
    assert.ok(Math.abs(n.tail-notes[i+1].at)<1e-6)
  }
  assert.equal(notes[25].at,3)
  assert.equal(notes[25].midi,67)
})

test('small grace chords borrow time before the main beat without moving the accompaniment',()=>{
  const {p,glyph}=page()
  glyph('\uf026',12,55);glyph('\uf03f',12,105)
  glyph('\uf077',32,55)
  for(const y of [50,60]){
    glyph('\uf0cf',139,y)
    p.glyphs.at(-1)!.size=12
  }
  glyph('\uf077',156,55);glyph('\uf077',156,110)
  const r=engravedPage(p,musicContext(),60)!
  assert.equal(r.graces,2)
  assert.deepEqual(r.notes.map(n=>n.at),[0,3.895,3.895,4,4])
  assert.deepEqual(r.notes.map(n=>n.tail),[4,4,4,8,8])
})

test('an initial grace, a trill and its written termination all fit inside the measure',()=>{
  const {p,glyph}=page()
  glyph('\uf026',12,55);glyph('\uf03f',12,105)
  glyph('\uf0cf',32,57.5);p.glyphs.at(-1)!.size=12
  glyph('\uf0fa',44,55);glyph('\uf0d9',44,41)
  glyph('\uf077',44,105)
  glyph('\uf0cf',83,57.5);p.glyphs.at(-1)!.size=12
  glyph('\uf0fa',95,50)
  const r=engravedPage(p,musicContext(),60)!
  assert.equal(r.graces,2)
  assert.equal(r.trills,1)
  const right=r.notes.filter(n=>n.hint==='R')
  assert.ok(right.every(n=>n.at>=0&&n.at<n.tail))
  assert.equal(right[0].at,0)
  assert.equal(right[1].at,.105)
  assert.ok(Math.abs(right.at(-3)!.tail-1.895)<1e-6)
  assert.equal(right.at(-2)!.at,1.895)
  assert.equal(right.at(-1)!.at,2)
  assert.equal(r.notes.find(n=>n.hint==='L')!.at,0)
})

test('a mid-bar G clef on the bottom rule is stable on either side of a PDF rounding boundary',()=>{
  for(const dy of [0,-.0001,.0001]){
    const {p,glyph}=page()
    glyph('\ue19e',12,55);glyph('\ue19c',12,105)
    glyph('\ue12d',34,120)
    glyph('\ue19e',46,120+dy)
    glyph('\ue12d',62,120);glyph('\ue12d',82,125)
    glyph('\ue19c',93,105)
    glyph('\ue12d',110,120)
    assert.deepEqual(engravedPage(p,musicContext(),60)!.notes.map(n=>n.midi),[43,67,64,43])
  }
})
