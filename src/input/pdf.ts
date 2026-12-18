import { isUserError, joinList, ModelError, t, UserError } from '../i18n'
import { getDocument, GlobalWorkerOptions, OPS, type PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerPath from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import { score, type Note, type Song } from '../music/score'
import type { Progress, SheetOptions } from './import'
import { rollChords } from '../music/roll'
import { fromMidi } from './midi'
import { extractLines } from './staves'
import { notation, type Token } from './notation'
import { geometry } from './pdf-geometry'
import { engravedPage, musicContext, quarterTempo } from './engraving'
import { embeddedHands, writtenHands } from './written'

GlobalWorkerOptions.workerSrc=workerPath
type Optical=(rows:Uint8Array[],report:Progress)=>Promise<{lines:Token[][],skipped:number[]}>

async function raster(page:PDFPageProxy,signal:AbortSignal){
  const unit=page.getViewport({scale:1})
  const viewport=page.getViewport({scale:Math.min(2100/unit.width,3500/unit.height)})
  const canvas=document.createElement('canvas')
  canvas.width=Math.ceil(viewport.width)
  canvas.height=Math.ceil(viewport.height)
  try{
    const context=canvas.getContext('2d',{willReadFrequently:true})
    if(!context)throw new UserError(t('canvasMemory'))
    await page.render({canvas,viewport,canvasContext:context}).promise
    signal.throwIfAborted()
    return extractLines(canvas)
  }finally{canvas.width=canvas.height=1}
}

export function pdfError(e:unknown,page=0){
  const err=e instanceof Error?e:new Error(String(e))
  const prefix=page?t('pdfPage',{page})+' · ':''
  if(err.name==='PasswordException')return t('pdfPassword')
  if(err.name==='InvalidPDFException')return t('pdfInvalid')
  if(err.name==='NotReadableError')return t('pdfLocal')
  if(isUserError(e))return prefix+err.message
  if(/memory|Array buffer|allocation|canvas area/i.test(err.message))
    return prefix+t('pdfMemory')
  if(/fetch|import|worker|load|network|mime|module/i.test(err.message))
    return prefix+t('pdfComponent')
  return prefix+t('pdfParse')
}

export async function pdf(file:File,title:string,bpm:number,signal:AbortSignal,report:Progress,
    options:SheetOptions,optical:Optical):Promise<Song>{
  signal.throwIfAborted()
  const data=await file.arrayBuffer()
  signal.throwIfAborted()
  const root=new URL(import.meta.env.DEV?'/node_modules/pdfjs-dist/':import.meta.env.BASE_URL+'pdf/',document.baseURI)
  const task=getDocument({data,useSystemFonts:true,stopAtErrors:false,
    cMapUrl:root.href+'cmaps/',cMapPacked:true,standardFontDataUrl:root.href+'standard_fonts/',
    wasmUrl:root.href+'wasm/',useWorkerFetch:true})
  const stop=()=>{void task.destroy().catch(()=>{})}
  signal.addEventListener('abort',stop,{once:true})
  let current=0
  try{
    const doc=await task.promise
    const start=options.first??1,end=Math.min(options.last??doc.numPages,doc.numPages)
    if(start<1||start>end||!Number.isInteger(start)||!Number.isInteger(end))
      throw new UserError(t('pdfRange',{count:doc.numPages}))
    let embedded:Song|undefined
    if(!options.optical&&start===1&&end===doc.numPages){
      const attachments=await doc.getAttachments().catch(()=>null)
      // PDF.js returns a Map. The catalogue usually contains only
      // metadata, so request a MIDI stream by id, not by display name.
      for(const [id,entry] of attachments??[]){
        if(!/\.midi?$/i.test(entry.filename))continue
        try{
          const content=entry.content??await doc.getAttachmentContent(id)
          signal.throwIfAborted()
          if(!content?.length||content.length>32*1024*1024)continue
          embedded={...fromMidi(content,title),source:'PDF',by:'PDF 内嵌 MIDI',timing:'played'}
          break
        }catch{signal.throwIfAborted() /* Keep reading if one attachment is corrupt. */}
      }
    }

    const notes:Note[]=[],missing:number[]=[],notices:string[]=[],systems:Token[][]=[]
    const state=musicContext()
    let marked:number|undefined
    // For a page range, keep the opening tempo of the score when possible.
    if(options.autoTempo&&!options.optical&&start>1){
      let cover:PDFPageProxy|undefined
      try{
        cover=await doc.getPage(1)
        const ops=await cover.getOperatorList()
        marked=quarterTempo(geometry(cover.getViewport({scale:1}),ops,OPS))
        if(marked)bpm=marked
      }catch{signal.throwIfAborted()}
      finally{cover?.cleanup()}
    }
    let offset=0,engraved=0,scanned=0,trills=0,graces=0,unavailable='',reason=''
    const flush=()=>{
      if(!systems.length)return
      const song=notation(systems,title,bpm)
      systems.length=0
      let until=0
      for(const n of song.notes){
        notes.push({...n,at:offset+n.at,off:offset+n.off,tail:offset+n.tail})
        until=Math.max(until,n.tail)
      }
      offset+=until
      state.ties.clear()
    }
    for(let k=start;k<=end;k++){
      signal.throwIfAborted()
      current=k
      const message=t('pdfPageProgress',{index:k,total:doc.numPages})
      const progress:Progress=(p,t)=>report((k-start+p)/(end-start+1),message+' · '+t)
      progress(.01,options.optical?t('findStaff'):t('readNotation'))
      let page:PDFPageProxy|undefined
      try{
        page=await doc.getPage(k)
        if(!options.optical){
          try{
            const ops=await page.getOperatorList()
            signal.throwIfAborted()
            const drawing=geometry(page.getViewport({scale:1}),ops,OPS)
            if(drawing.glyphs.length&&drawing.lines.length){
              if(options.autoTempo&&!marked&&!engraved&&!scanned){
                marked=quarterTempo(drawing)
                if(marked)bpm=marked
              }
              const trial={...state,ties:new Map(state.ties)}
              const startTime=offset
              const found=engravedPage(drawing,trial,bpm,startTime)
              if(found){
                flush()
                for(const n of found.notes){
                  n.at+=offset-startTime;n.off+=offset-startTime;n.tail+=offset-startTime
                  notes.push(n)
                }
                offset+=found.beats*60/bpm
                Object.assign(state,trial)
                engraved++
                trills+=found.trills
                graces+=found.graces
                progress(1,t('readBars',{count:found.bars}))
                continue
              }
            }
          }catch(e){
            signal.throwIfAborted()
            console.warn('Pianora · 第 '+k+' 页转入图像识别',e)
          }
        }
        progress(.03,t('findStaff'))
        const rows=await raster(page,signal)
        if(!rows.length){missing.push(k);continue}
        if(unavailable){missing.push(k);continue}
        const result=await optical(rows,(p,t)=>progress(.05+.95*p,t))
        if(result.skipped.length)
          notices.push(t('skippedRows',{page:message,rows:joinList(result.skipped)}))
        if(!result.lines.some(line=>line.some(tok=>tok[0]>=58&&tok[0]<159&&tok[1]>=2))){
          missing.push(k);continue
        }
        systems.push(...result.lines)
        state.ties.clear()
        scanned++
      }catch(e){
        signal.throwIfAborted()
        console.warn('Pianora · '+message,e)
        reason=pdfError(e,k)
        if(e instanceof ModelError||e instanceof Error&&/WebAssembly/i.test(e.message))unavailable=reason
        missing.push(k)
      }finally{page?.cleanup()}
    }
    try{flush()}catch(e){if(!embedded)throw e}
    if(embedded){
      // A single MIDI track has no staff information. Keep the original
      // sound and timing but take parts from a matching printed score.
      const ordered=notes.sort((a,b)=>a.at-b.at||a.midi-b.midi)
      const merged=embeddedHands(embedded.notes,writtenHands(ordered,bpm))
      if(merged){
        embedded.notes=merged
        embedded.notices.push(t('embeddedMatch'))
      }else embedded.notices.push(t('embeddedFallback'))
      return embedded
    }
    if(!notes.length)throw new UserError(unavailable||reason||notices[0]||
      t('noSheet'))
    if(missing.length)notices.unshift(t('skippedPages',{pages:joinList(missing)}))
    if(unavailable||reason)notices.push(unavailable||reason)
    if(options.autoTempo)notices.push(t(marked?'scoreTempo':'defaultTempo',{bpm:marked||bpm}))
    if(trills||graces){
      const ornaments=[graces&&t('graceNotes',{count:graces}),trills&&t('trills',{count:trills})]
      notices.push(t('ornaments',{details:joinList(ornaments.filter(Boolean))}))
    }
    const method=engraved&&scanned?'混合识谱':engraved?'谱面直读':'图像识谱'
    const song=score({title,bpm,by:'PDF '+method+' · '+bpm+' BPM',source:'PDF',notes,notices})
    song.notes=writtenHands(song.notes,bpm)
    return options.roll===false?song:rollChords(song)
  }catch(e){
    signal.throwIfAborted()
    throw new UserError(pdfError(e,isUserError(e)?0:current),{cause:e})
  }finally{
    signal.removeEventListener('abort',stop)
    await task.destroy().catch(()=>{})
  }
}
