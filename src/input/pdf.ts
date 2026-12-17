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
    if(!context)throw new Error('浏览器没有足够的画布内存。请关闭其他标签页后按页导入。')
    await page.render({canvas,viewport,canvasContext:context}).promise
    signal.throwIfAborted()
    return extractLines(canvas)
  }finally{canvas.width=canvas.height=1}
}

export function pdfError(e:unknown,page=0){
  const err=e instanceof Error?e:new Error(String(e))
  const prefix=page?'第 '+page+' 页 · ':''
  if(err.name==='PasswordException')return 'PDF 设有密码，请使用可直接打开的文件。'
  if(err.name==='InvalidPDFException')return 'PDF 无法打开，请检查文件是否完整。'
  if(err.name==='NotReadableError')return '浏览器无法读取文件，请先将它保存到本机，再重新选择。'
  if(/[\u4e00-\u9fff]/.test(err.message))return prefix+err.message
  if(/memory|Array buffer|allocation|canvas area/i.test(err.message))
    return prefix+'内存不足。请先导入 1 至 2 页，或关闭其他标签页。'
  if(/fetch|import|worker|load|network|mime|module/i.test(err.message))
    return prefix+'PDF 组件未能载入。请联网刷新页面后重新导入。'
  return prefix+'无法解析 PDF 内容。请改用图像识别，或重新导出为标准 PDF。'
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
      throw new Error('这份 PDF 有 '+doc.numPages+' 页，请检查起止页码。')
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
      const message='第 '+k+' / '+doc.numPages+' 页'
      const progress:Progress=(p,t)=>report((k-start+p)/(end-start+1),message+' · '+t)
      progress(.01,options.optical?'定位五线谱':'读取谱线和音符')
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
                progress(1,'读到 '+found.bars+' 个小节')
                continue
              }
            }
          }catch(e){
            signal.throwIfAborted()
            console.warn('Pianora · 第 '+k+' 页转入图像识别',e)
          }
        }
        progress(.03,'定位五线谱')
        const rows=await raster(page,signal)
        if(!rows.length){missing.push(k);continue}
        if(unavailable){missing.push(k);continue}
        const result=await optical(rows,(p,t)=>progress(.05+.95*p,t))
        if(result.skipped.length)
          notices.push(message+' 的第 '+result.skipped.join('、')+' 行过于密集，已跳过。')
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
        if(/载入|识别模型|下载|启动|WebAssembly/.test(reason))unavailable=reason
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
        embedded.notices.push('已将内嵌 MIDI 与谱面对齐，按写出的声部分手。')
      }else embedded.notices.push('未能将谱面与内嵌 MIDI 可靠对齐，按 MIDI 音轨安排左右手。')
      return embedded
    }
    if(!notes.length)throw new Error(unavailable||reason||notices[0]||
      '没有读到可演奏的五线谱。请使用清晰、正向的钢琴谱，暂不支持简谱或手写谱。')
    if(missing.length)notices.unshift('第 '+missing.join('、')+' 页未读出音符，已跳过。')
    if(unavailable||reason)notices.push(unavailable||reason)
    if(options.autoTempo)notices.push(marked?'按谱面速度记号演奏，'+marked+' BPM。':
      '使用默认速度 '+bpm+' BPM。导入时可以手动填写速度。')
    if(trills||graces)notices.push('已按主拍安排 '+[graces&&graces+' 个倚音',trills&&trills+' 处颤音'].filter(Boolean).join(' 和 ')+'。装饰音时值为估计值。')
    const method=engraved&&scanned?'混合识谱':engraved?'谱面直读':'图像识谱'
    const song=score({title,bpm,by:'PDF '+method+' · '+bpm+' BPM',source:'PDF',notes,notices})
    song.notes=writtenHands(song.notes,bpm)
    return options.roll===false?song:rollChords(song)
  }catch(e){
    signal.throwIfAborted()
    throw new Error(pdfError(e,current&&!(e instanceof Error&&/[\u4e00-\u9fff]/.test(e.message))?current:0),{cause:e})
  }finally{
    signal.removeEventListener('abort',stop)
    await task.destroy().catch(()=>{})
  }
}
