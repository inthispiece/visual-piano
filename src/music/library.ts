import { t, UserError } from '../i18n'
import { fromMidi } from '../input/midi'
import { score, type Note, type Song } from './score'

export const library=[
  {title:'致爱丽丝',by:'L. van Beethoven',name:'elise',work:'WoO 59'},
  {title:'C 大调前奏曲',by:'J. S. Bach',name:'prelude',work:'BWV 846'},
  {title:'海湾夜曲',by:'Pianora',name:'bay',work:'原创钢琴小品'},
  {title:'流光练习曲',by:'Pianora',name:'etude',work:'双手跑动、转指与轮指'},
]

// A small original waltz. The written notes also provide an offline demo.
export function waltz():Song {
  const chords=[
    [38,45,53, [69,74,76,77]],[34,41,50,[77,76,74]],[41,48,57,[72,69,67,69]],
    [36,43,52,[67,64]],[38,45,53,[65,69,72,74]],[34,41,50,[74,72,69]],
    [31,38,46,[70,69,67,65]],[33,40,49,[64,61,64]],
    [38,45,53,[69,74,76,77]],[34,41,50,[81,79,77]],
    [41,48,57,[76,77,76,72]],[36,43,52,[74,72]],
    [34,41,50,[70,69,67,65]],[33,40,49,[64,69,67]],[38,45,53,[65,64,62]],[38,45,53,[62]]
  ] as const
  let cursor=0
  const notes: Note[]=[]
  const bpm=84
  chords.forEach(([root,fifth,third,melody],index)=>{
    const beat=(60/bpm)*(index===15?1.25:(index%8===7?1.08:1))
    const add=(midi:number,offset:number,hint:'L'|'R',velocity:number,duration:number)=>{
      const at=cursor+offset*beat
      const off=at+duration*beat
      notes.push({at,midi,off,tail:Math.max(off,cursor+beat*2.95),hint,velocity})
    }
    add(root,0,'L',.58,.93)
    add(fifth,.5,'L',.38,.46)
    add(third,1,'L',.45,.45)
    if(index<15){
      add(fifth,1.5,'L',.35,.45)
      add(third,2,'L',.43,.44)
      add(fifth,2.5,'L',.32,.46)
    }
    const offsets=[[],[0],[0,2],[0,1,2],[0,1,1.5,2]][melody.length]
    melody.forEach((p,i)=>add(p,offsets[i],'R',.66+.1*Math.cos((index+i)*.8),((offsets[i+1]??3)-offsets[i])*.94))
    if(index===15) add(69,0,'R',.46,2.96)
    cursor+=beat*3
  })
  return score({...library[2],source:'示范曲',bpm,notes})
}

// A short original étude for inspecting thumb turns from the player's
// side. Supply only pitches, time and hand, like an ordinary two-track
// score. No assigned fingers or baked movements in the demonstration.
export function etude():Song {
  const notes:Note[]=[]
  const bpm=152,unit=60/bpm/4
  const emit=(hint:'L'|'R',midi:number,i:number,duration:number,velocity:number,tail=0)=>{
    const at=.28+i*unit,off=at+duration*unit
    notes.push({hint,midi,at,off,tail:off+tail*unit,velocity})
  }
  const scale=[60,62,64,65,67,69,71,72,74,76,77,79,81,83,84]
  const arch=(a:number[])=>a.concat(a.slice(0,-1).reverse())
  const bass=(bar:number,root:number,colour:number[])=>{
    for(const i of [0,8]){
      emit('L',root,bar+i,2.85,i?.51:.59,3.8)
      for(const n of colour)emit('L',n,bar+i+4,2.46,.44,1.25)
    }
  }
  arch(scale).forEach((m,i)=>{
    const volume=.48+.27*Math.sin(Math.PI*i/29)+(i%4?0:.082)
    for(const side of ['L','R'] as const){
      const left=side==='L'
      const release=i===28 && left
      emit(side,m-(left?12:0),i,i===28?(release?2.06:2.76):1.06,volume-(left?.126:0),release?.83:.13)
    }
  })
  for(const [i,root] of [60,57].entries()){
    const bar=32+i*16
    const third=i?3:4
    bass(bar,root-24,[root-17,root-12])
    const up=[0,third,7,12,12+third,19,24]
    arch(up).forEach((m,j)=>emit('R',root+m,bar+j,j===12?2.45:.965,.57+.012*m,.6))
  }
  // A chromatic crescendo, then an echo of repeated Ds over the dominant.
  bass(64,38,[45,53])
  bass(80,43,[47,53])
  for(let i=0;i<=24;i++)emit('R',59+i,64+i,i===24?2.65:.93,.47+i*.014)
  for(const [i,m] of [81,79,77,76].entries())emit('R',m,92+i,.83,.69-.05*i)
  bass(96,43,[47,53])
  for(let i=0;i<9;i++)emit('R',74,96+i,.64,.48+.036*i+(i%3?0:.052))
  for(const [i,m] of [72,71,69,67].entries())emit('R',m,106+i,1,.76-.038*i)
  bass(112,36,[43,52])
  for(let i=0;i<12;i++)emit('R',i%2?69:67,112+i,.86,.62+(i%4?0:.094))
  for(const [i,m] of [67,69,71].entries())emit('R',m,124+i,.93,.61+.067*i)
  // Contrary motion fans the hands out from the middle of the keyboard.
  for(const [i,m] of scale.entries()){
    const duration=i===14?2.65:.92
    emit('R',m,128+i,duration,.53+.02*i,.37)
    emit('L',scale[14-i]-36,128+i,duration,.46+.017*i,.51)
  }
  for(const n of [36,43,48,64,67,72])emit(n<60?'L':'R',n,148,6.5,.67,4)
  for(const n of [36,48,72,76,79,84])emit(n<60?'L':'R',n,158,9,.86,7)
  return score({...library[3],source:'示范曲',bpm,notes})
}

export async function demo(i:number):Promise<Song> {
  if(i===3) return etude()
  if(i===2) return waltz()
  const item=library[i]
  const res=await fetch(import.meta.env.BASE_URL+'scores/'+item.name+'.mid')
  if (!res.ok) throw new UserError(t('demoError'))
  return recital(i,new Uint8Array(await res.arrayBuffer()))
}

export function recital(i:number,bytes:Uint8Array):Song {
  const item=library[i]
  const song=fromMidi(bytes,item.title)
  // Give the printed melody a little more weight than its accompaniment.
  for(const n of song.notes){
    const pulse=n.at*song.bpm/60
    n.velocity=Math.min(.92,n.velocity*(n.hint==='L'?.9:1.12)*(.95+.09*Math.cos(pulse*Math.PI/2))+.08)
    if(n.tail===n.off) n.tail+=Math.min(.15,(n.off-n.at)*.55)
  }
  return {...song,...item,source:'示范曲'}
}
