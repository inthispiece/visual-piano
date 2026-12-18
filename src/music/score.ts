import { t, UserError } from '../i18n'
import keyboard from './keyboard.json' with {type:'json'}

export type Side = 'L' | 'R'
export type Source = 'MIDI' | 'PDF' | 'MP4' | '示范曲'
// The container may change after saving a transcription as MIDI.
export type Timing = 'played' | 'transcribed' | 'notated'
export type Note = {
  midi: number
  at: number
  off: number    // Physical key-up.
  tail: number   // End of the damper / sustain pedal.
  velocity: number
  hint?: Side
  preferred?: 1|2|3|4|5  // Pianist's fingering, independent of left/right.
}

// The imported File never leaves the browser or goes into an exported MIDI.
export type Recording={file:File,duration:number,offset?:number}
export type Song = {
  title: string
  by: string
  source: Source
  timing?: Timing
  recording?: Recording
  notes: Note[]
  length: number
  bpm: number
  notices: string[]
}

export function timingOf(song:Song):Timing {
  return song.timing??(song.source==='MP4'?'transcribed':song.source==='MIDI'?'played':'notated')
}

export type Key = (typeof keyboard)[number]
export const keys = keyboard
export const keyOf = (midi: number) => keys[midi - 21]
export const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v))
export const mix = (a: number, b: number, t: number) => a + (b - a) * t
export const smooth = (t: number) => (t = clamp(t), t*t*(3 - 2*t))
export const pitch = (midi: number) =>
  ['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][midi%12] + (Math.floor(midi/12)-1)
export const timecode = (seconds: number) => {
  const sec = Math.max(0, Math.floor(seconds))
  return [Math.floor(sec/60),sec%60].map(v => String(v).padStart(2,'0')).join(':')
}
export const safeName = (title: string) => title.replace(/[\\/:*?"<>|]/g, '_').slice(0,96) || 'Pianora'

export function upper<T>(list: T[], t: number, get: (v:T) => number) {
  let a = 0, b = list.length
  while (a < b) {
    const m = (a+b)>>>1
    if (get(list[m]) > t) b=m
    else a=m+1
  }
  return a
}

export function score(input: Omit<Song,'length'|'notices'> & { notices?: string[] }): Song {
  const notices = [...(input.notices ?? [])]
  const seq = input.notes.filter(n => keyOf(n.midi) && [n.at,n.off,n.tail,n.velocity].every(Number.isFinite)
    && n.velocity>0 && n.off>n.at && n.at>=0).sort((a,b) => a.at-b.at || a.midi-b.midi)
  if (!seq.length) throw new UserError(t('noNotes'))
  const dropped = input.notes.length-seq.length
  if (dropped) notices.push(t('droppedNotes',{count:dropped}))
  if (seq.length>100000 || seq[seq.length-1].at>7200)
    throw new UserError(t('scoreLimit'))
  const last = new Map<number,Note>()
  const notes: Note[]=[]
  for (const raw of seq) {
    const n = {...raw, velocity: clamp(raw.velocity,.02,1), tail: Math.max(raw.off,raw.tail)}
    const prev = last.get(n.midi)
    if (prev && n.at-prev.at < .012) {
      prev.velocity=Math.max(prev.velocity,n.velocity)
      prev.off=Math.max(prev.off,n.off)
      prev.tail=Math.max(prev.tail,n.tail)
      continue
    }
    if (prev) {
      // A new attack on the same physical string damps the old one.
      prev.off=Math.min(prev.off,n.at-Math.min(.018,(n.at-prev.at)*.2))
      prev.tail=Math.min(prev.tail,n.at)
    }
    notes.push(n)
    last.set(n.midi,n)
  }
  const extra=input.recording?.offset===undefined ? .8 : 0
  const length = Math.max(input.recording?.duration??0,notes.reduce((m,n)=>Math.max(m,n.tail),0)+extra)
  if (length>7250) throw new UserError(t('lengthError'))
  return { ...input, notes, notices, length }
}
