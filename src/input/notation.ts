import { t, UserError } from '../i18n'
import { clamp, score, type Note, type Song } from '../music/score'

// Indices emitted by homr model 617. Pitch includes the written accidentals
// in the current key. A chord separator joins simultaneous symbols.
export type Token = [rhythm:number, pitch:number, lift:number, staff:number, slur:number]
const lengths=[0,1,2,3,4,5,6,8,10,12,16,32,64,128]
const tuplets=[7,11,13,18,20,21,22,24,26,28,30,34,36,40,48,56,96]
const accidentals=[0,0,1,2,0,-1,-2]

export function beats(code:number) {
  const value=code-(code>=159?159:58)
  if(value<0 || value>100) return 0
  if(value>=84) return 4/tuplets[value-84]
  const n=lengths[Math.floor(value/6)]
  const length=(n===0?8:4/n)*[1,1.5,1.75][value%3]
  return value%6>=3?Math.min(.125,length*.23):length
}

// In a run of triplets, engravers often print the number 3 only above
// the first groups. Carry the rhythm across a barline for an identical
// number of notes if the other staff independently confirms the duration.
function continueTuplets(systems:Token[][]){
  const prev=new Map<number,{count:number,code:number}>()
  const tuplets=new Map([[82,94],[100,112],[118,149],[124,156]])
  return systems.map(system=>{
    const result=system.map(t=>[...t] as Token)
    let start=0
    for(let i=0;i<=result.length;i++){
      if(i<result.length && (result[i][0]<4 || result[i][0]>9))continue
      const bar=result.slice(start,i)
      start=i+1
      const voices=new Map<number,Token[]>()
      for(const [j,t] of bar.entries()){
        if(t[0]<58 || t[0]>=260)continue
        const part=t[3]
        if(!voices.has(part))voices.set(part,[])
        if(bar[j-1]?.[0]===3 && bar[j-2]?.[3]===part)continue
        voices.get(part)!.push(t)
      }
      if(!voices.size)continue
      for(const [part,voice] of voices){
        if(!voice.length)continue
        const count=voice.length,prior=prev.get(part),code=voice[0][0]
        const uniform=voice.every(t=>t[0]===code)
        if(uniform && count%3===0 && prior && prior.count===count && tuplets.get(code)===prior.code){
          const span=beats(prior.code)*count
          const confirms=[...voices].some(([p,v])=>p!==part &&
            Math.abs(v.reduce((n,t)=>n+beats(t[0]),0)-span)<.0001)
          if(confirms)for(const t of bar)if(t[3]===part && t[0]===code)t[0]=prior.code
        }
        prev.set(part,{count,code:uniform?voice[0][0]:-1})
      }
    }
    return result
  })
}

function midiOf(pitch:number,alter:number) {
  const index=71-pitch
  return pitch<2?0:12*(Math.floor(index/7)+1)+[0,2,4,5,7,9,11][index%7]+(accidentals[alter]||0)
}

export function notation(systems:Token[][],title:string,bpm:number,notices:string[]=[]):Song {
  const notes:Note[]=[]
  let now=0
  const seconds=60/bpm, ties=new Map<number,Note>()
  const octaves=[0,0],shifts=[0,0]
  let vel=.65
  for(const system of continueTuplets(systems)) {
    let continued:number[]=[]
    let last=now
    let stack:Token[]=[]
    const ornaments:Note[]=[]
    const resolveGrace=()=>{
      let end=now*seconds
      for(let i=ornaments.length-1;i>=0;--i){
        const n=ornaments[i]
        if(end<n.tail-n.at)break
        const delta=end-n.tail
        n.at+=delta
        n.off+=delta
        n.tail=end
        end=n.at
      }
      ornaments.length=0
    }
    const flush=()=>{
      if(!stack.length)return
      let advances=false
      for(const [code,p,l,part,slur] of stack) {
        const duration=beats(code)
        if(!duration) continue
        const grace=code<142 && (code-58)%6>=3
        if(!grace){
          resolveGrace()
          advances=true
          continued.push(duration)
          last=Math.max(last,now+duration)
        }
        if(code>=159 || p<2) continue
        const staff=part>=3?1:0
        const midi=midiOf(p,l)+12*(octaves[staff]+shifts[staff])
        const at=now*seconds, tail=(now+duration)*seconds
        const key=midi+staff*128
        const prev=ties.get(key)
        const bend=slur>=5?(slur-5)%4:slur-1
        const tied=prev && (bend===1||bend===3) && Math.abs(prev.tail-at)<.045
        const note:Note=tied?prev:{at,off:tail,tail,velocity:clamp(vel-(staff?.08:0),.24,1),
          midi,hint:staff?'L':'R'}
        note.off=tail-Math.min(.03,duration*seconds*.075)
        note.tail=tail
        if(!tied) notes.push(note)
        if(grace)ornaments.push(note)
        if(bend===1||bend===2)ties.set(key,note)
        else ties.delete(key)
      }
      if(advances && continued.length){
        const dt=Math.min(...continued)
        now+=dt
        continued=continued.map(v=>v-dt).filter(v=>v>.0001)
      }
      stack=[]
    }
    let same=false
    for(const tok of system){
      const [code,,,part]=tok, idx=part>=3?1:0
      if(code===3){same=true;continue}
      if(!same) flush()
      same=false
      if(code>=58 && code<260) stack.push(tok)
      else if(code>=4 && code<=9){
        resolveGrace()
        now=last=Math.max(last,now)
        continued=[]
      } else if(code>=13 && code<=23) octaves[idx]=0
      else if(code>=260 && code<269) vel=[.28,.32,.38,.46,.53,.62,.72,.82,.93][code-260]
      else if(code>=278 && code<=281) octaves[idx]=code%2?1:-1
      else if(code===282 || code===283) shifts[idx]=code===282?1:-1
      else if(code===284) shifts[idx]=0
    }
    flush()
    resolveGrace()
    now=Math.max(now,last)
    shifts.fill(0)
  }
  if(!notes.length) throw new UserError(t('staffEmpty'))
  const grand=notes.some(n=>n.hint==='L')
  if(!grand) notes.forEach(n=>{delete n.hint})
  return score({title,bpm,by:'PDF 乐谱 · '+bpm+' BPM',source:'PDF',notes,notices})
}
