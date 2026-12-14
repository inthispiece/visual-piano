import { fromMidi } from '../input/midi'
import { score, type Note, type Song } from './score'

export const library=[
  {title:'致爱丽丝',by:'L. van Beethoven',name:'elise',work:'WoO 59'},
  {title:'C 大调前奏曲',by:'J. S. Bach',name:'prelude',work:'BWV 846'},
  {title:'海湾夜曲',by:'Pianora',name:'bay',work:'原创钢琴小品'},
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

export async function demo(i:number):Promise<Song> {
  if(i===2) return waltz()
  const item=library[i]
  const res=await fetch(import.meta.env.BASE_URL+'scores/'+item.name+'.mid')
  if (!res.ok) throw new Error('暂时无法载入示范曲。')
  return recital(i,new Uint8Array(await res.arrayBuffer()))
}

export function recital(i:number,bytes:Uint8Array):Song {
  const item=library[i]
  const song=fromMidi(bytes,item.title)
  // Shape the printed dynamics for the single-velocity recording set.
  for(const n of song.notes){
    const pulse=n.at*song.bpm/60
    n.velocity=Math.min(.92,n.velocity*(n.hint==='L'?.9:1.12)*(.95+.09*Math.cos(pulse*Math.PI/2))+.08)
    if(n.tail===n.off) n.tail+=Math.min(.15,(n.off-n.at)*.55)
  }
  return {...song,...item,source:'示范曲'}
}
