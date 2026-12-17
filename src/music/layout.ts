import hand from './hand.json' with {type:'json'}
import { keyOf, type Side } from './score'

export const sides: Side[] = ['L','R']
export const sign = (s: Side) => s==='L'?-1:1
export const spread = [-.061,-.025,0,.025,.052] // rest offsets from palm centre
export const pads = hand.radius
export const bases = hand.knuckle
export const lengths = hand.length
const whiteInset=[.017,.030,.033,.03,.022]
const blackInset=[.012,.019,.022,.019,.012]
export function insetFor(midi:number,finger:number) {
  return (keyOf(midi).black?blackInset:whiteInset)[finger]
}

export const combinations = Array.from({length:6},(_,count)=>{
  const out:number[][]=[]
  for(let m=0;m<32;m++){
    const digits=[0,1,2,3,4].filter(i=>m&(1<<i))
    if(digits.length===count) out.push(digits)
  }
  return out
})

// The large thumb-index gap in particular is useful for broken octaves.
export function span(first:number,last:number){
  const delta=last-first
  if(!delta)return 0
  if(first===0)return Math.min(.214,.071+.036*delta)
  if(delta===1)return first===2?.062:.073
  return .035*delta+.027
}

// A dense grip can arch from a white middle-finger contact to a raised
// outer key. Reserve the extra 7 mm for chords, not successive notes.
export function chordSpan(a:number,b:number,middle:number,outside:number,count:number){
  // A white-key octave with a neighbouring inner voice can use 1–2–5.
  // The index and little finger reach opposite ends of their existing
  // contact ranges. Do not use this limit for leaps between attacks.
  if(count===3&&a===1&&b===4&&!keyOf(middle).black&&!keyOf(outside).black)
    return outer[b]-inner[a]+1e-6
  if(count>=4 && a===2 && b===4 && !keyOf(middle).black && keyOf(outside).black)return .104
  return span(a,b)
}

// Palm centres admitting contact with a key, in the direction of the little
// finger. The thumb can oppose the hand and pass under a longer digit.
export const inner=[-.101,-.058,-.043,-.021,.002]
export const outer=[.013,.018,.038,.055,.083]
export const baseZ=[-.027,-.007,-.004,-.007,-.010]
export const baseY=[-.019,-.002,0,-.002,-.0075]
