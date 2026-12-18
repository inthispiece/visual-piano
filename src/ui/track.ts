import { catalogs, t, type Key } from '../i18n'
import type { Song } from '../music/score'

// Titles on imported files and composer names are user data. Keep original
// metadata stable even when a demo or its generated credit is relabelled.
const original=catalogs['zh-CN']
const demoNames=['elise','prelude','bay','etude'] as const
const credits=['localMidi','pdfEmbedded','mp4Colors','mp4Quick','mp4Piano','mp4ColorAudio','mp4Sheet'] as const

function label(value:string,keys:readonly Key[]){
  const key=keys.find(id=>original[id]===value)
  return key?t(key):value
}
export const demoTitle=(title:string)=>label(title,demoNames)
export const trackTitle=(song:Song)=>song.source==='示范曲'?demoTitle(song.title):song.title
export function workName(work:string){
  return label(work,['originalPiece','etudeSkills'])
}
export function trackCredit(song:Song){
  if(song.source==='示范曲')return song.by
  if(song.source==='PDF'){
    const match=/^PDF (.+) · (\d+(?:\.\d+)?) BPM$/.exec(song.by)
    if(match)return 'PDF '+label(match[1],['pdfDirect','pdfScan','pdfMixed','pdfScore'])+' · '+match[2]+' BPM'
  }
  return label(song.by,credits)
}
