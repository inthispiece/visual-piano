import { t } from '../i18n'
import { chordSpan, combinations } from './layout'
import { keyOf, score, type Note, type Song } from './score'

// Only printed music has a flexible performance time. A tenth in the bass
// or two superposed octaves may ask one hand to reach beyond the thumb.
// Try every unchanged two-hand split first, including cross-staff playing.
function fits(line:Note[],left:boolean){
  if(line.length<2)return true
  if(line.length>5)return false
  const notes=left?line.slice().reverse():line
  const x=notes.map(n=>keyOf(n.midi).x)
  if(Math.abs(x[0]-x.at(-1)!)>.214)return false
  return combinations[line.length].some(digits=>digits.every((d,i)=>
    !i||Math.abs(x[i]-x[i-1])<=chordSpan(digits[i-1],d,notes[i-1].midi,notes[i].midi,line.length)))
}

function playable(line:Note[]){
  for(let i=Math.max(0,line.length-5);i<=Math.min(5,line.length);i++)
    if(fits(line.slice(0,i),true)&&fits(line.slice(i),false))return true
  return false
}

export function rollChords(song:Song){
  if(song.source!=='PDF'||song.timing==='played')return song
  const notes=song.notes.slice()
  let count=0
  for(let i=0;i<notes.length;){
    const at=notes[i].at,start=i
    while(i<notes.length&&notes[i].at-at<.001)i++
    if(i-start<3||i-start>10)continue
    const group=notes.slice(start,i)
    if(playable(group))continue
    // Let the low part sound through the upper notes. Leave actual flight
    // time for the hand and never move a strike ahead of the previous one.
    const lead=Math.min(.106,8/song.bpm,at,at-(notes[start-1]?.at??-1)-.04)
    if(lead<.058)continue
    for(let k=1;k<=Math.min(3,group.length-2);k++){
      const bass=group.slice(0,k)
      if(!fits(bass,true)||!playable(group.slice(k)))continue
      for(const [j,n] of bass.entries()){
        notes[start+j]={...n,at:at-lead,off:at-.60*lead,hint:'L'}
      }
      count++
      break
    }
  }
  if(!count)return song
  return score({...song,notes,notices:[...song.notices,t('rollNotice',{count})]})
}
