import { clamp, keys, pitch, safeName, score, timecode, upper, type Note } from '../music/score'
import { arrange, type Plan } from '../music/fingering'
import { toMidi } from '../input/midi'
import { $, button, dismiss, field, message, open, save } from './dom'
import { highlight } from '../stage/stage'
import type { Piano } from '../music/sound'

export function editor(plan:Plan,position:number,piano:Piano,apply:(plan:Plan,at:number)=>void){
  const original=plan.song
  const notes=original.notes.map(n=>({...n}))
  let ix=clamp(upper(notes,position+.002,n=>n.at)-1,0,notes.length-1)
  const rows=keys.map(k=>'<option value="'+k.pitch+'">'+pitch(k.pitch)+'</option>').join('')
  const undo:(()=>void)[]=[]
  const warning=plan.unassigned?'超出双手范围 '+plan.unassigned+' 音。':''
  open('校对音符',`
    <div class="edit-header"><p id="edit-title"></p><button id="save-midi" class="plain"><i data-lucide="download"></i>另存 MIDI</button></div>
    <p class="helper">${warning}点击音符可选中并试听。每次修改会在应用后重新分配指法。</p>
    <div class="roll"><canvas id="roll" aria-label="可点选的音符时间轴"></canvas></div>
    <input type="range" id="locate" aria-label="选择音符" class="range" min="0" max="${notes.length-1}">
    <div class="edit-tools">
      <div><button class="icon" id="prev-note" aria-label="上一个音符"><i data-lucide="chevron-left"></i></button>
      <span id="note-count"></span><button class="icon" id="next-note" aria-label="下一个音符"><i data-lucide="chevron-right"></i></button></div>
      <div><button class="icon" id="undo" title="撤销" aria-label="撤销"><i data-lucide="undo-2"></i></button>
      <button class="icon" id="add-note" aria-label="添加音符" title="添加音符"><i data-lucide="plus"></i></button>
      <button class="icon" id="remove-note" aria-label="删除音符" title="删除音符"><i data-lucide="trash-2"></i></button></div>
    </div>
    <form id="edit-form">
      <div class="field-grid edit-grid">
        <label>音高<select id="pitch">${rows}</select></label>
        <label>起音（秒）<input id="note-start" required type="number" min="0" max="7200" step=".001"></label>
        <label>时值（秒）<input id="note-length" required type="number" min=".01" max="7200" step=".001"></label>
        <label>力度<input id="velocity" required type="number" min="1" max="127" step="1"></label>
        <label>优先用手<select id="side"><option value="">自动</option><option value="L">左手</option><option value="R">右手</option></select></label>
      </div>
      <p id="note-error" role="alert"></p>
      <div class="actions"><button type="button" id="hear" class="plain"><i data-lucide="volume-2"></i>试听</button>
        <button id="discard" class="secondary" type="button">取消</button>
        <button type="submit" class="accent">应用修改</button></div>
    </form>`,()=>piano.stop(),true)
  $('edit-title').textContent=original.title
  const canvas=$<HTMLCanvasElement>('roll'), g=canvas.getContext('2d')!
  const form=$<HTMLFormElement>('edit-form')
  const byTime=(a:Note,b:Note)=>a.at-b.at || a.midi-b.midi
  const seek=field('locate')
  let hit:{i:number,x:number,y:number,w:number,h:number}[]=[]
  function plot(){
    const w=canvas.clientWidth,h=canvas.clientHeight,dpr=Math.min(devicePixelRatio,2)
    canvas.width=Math.floor(w*dpr);canvas.height=Math.floor(h*dpr)
    g.scale(dpr,dpr)
    const start=Math.max(0,notes[ix].at-2.45)
    const len=w>480?6.5:4.7
    const visible=notes.map((n,i)=>({n,i})).filter(({n})=>n.off>=start && n.at<=start+len)
    const low=visible.reduce((a,{n})=>Math.min(a,n.midi-2),notes[ix].midi-6)
    const high=visible.reduce((a,{n})=>Math.max(a,n.midi+2),notes[ix].midi+6)
    const dy=(h-22)/(high-low+1),dx=(w-32)/len
    const px=(v:number)=>32+(v-start)*dx
    const py=(v:number)=>20+(high-v)*dy
    g.fillStyle='#121319';g.fillRect(0,0,w,h)
    g.textAlign='center';g.font='10px "Segoe UI",sans-serif'
    for(let k=low;k<=high;k++) {
      if(k%12===0){
        g.fillStyle='#333340';g.fillRect(29,py(k)+dy*.5,w-29,.8)
        g.fillStyle='#b0aabc';g.fillText(pitch(k),14,py(k)+dy*.5+3)
      }else if(keys[k-21]?.black){
        g.fillStyle='#16171f';g.fillRect(30,py(k),w-30,dy)
      }
    }
    for(let k=Math.ceil(start);k<=start+len;k++){
      g.fillStyle='#9090a4';g.fillText(timecode(k),px(k),13)
      g.fillStyle='#2d2d36';g.fillRect(px(k),18,.7,h-18)
    }
    g.fillStyle='#eadfff92';g.fillRect(px(notes[ix].at),17,1,h-17)
    hit=[]
    for(const {n,i} of visible){
      const x=Math.max(30,px(n.at)), y=py(n.midi),width=Math.max(4,px(n.off)-x-1),height=Math.max(3,dy-.9)
      g.fillStyle=i===ix?'#fff5ac':highlight[n.hint??(n.midi<60?'L':'R')]
      g.beginPath()
      g.roundRect(x,y,width,height,2)
      g.fill()
      hit.push({i,x,y,w:width,h:height})
    }
  }
  function refresh(){
    const n=notes[ix]
    button('undo').disabled=!undo.length
    button('prev-note').disabled=ix===0
    button('next-note').disabled=ix===notes.length-1
    button('remove-note').disabled=notes.length===1
    $('note-count').textContent=(ix+1)+' / '+notes.length
    seek.max=String(notes.length-1)
    seek.value=String(ix)
    seek.style.setProperty('--pct',100*ix/Math.max(1,notes.length-1)+'%')
    field('pitch').value=String(n.midi)
    field('note-start').value=n.at.toFixed(3)
    field('note-length').value=Math.max(.01,n.off-n.at).toFixed(3)
    field('velocity').value=String(Math.round(n.velocity*127))
    field('side').value=n.hint||''
    $('note-error').textContent=''
    plot()
  }
  function record(){
    if(!form.checkValidity())return
    const n=notes[ix]
    const midi=Number(field('pitch').value)
    const at=Number(field('note-start').value)
    const length=Number(field('note-length').value)
    const velocity=Number(field('velocity').value)
    const hint=(field('side').value||undefined) as Note['hint']
    if(midi===n.midi && at===+n.at.toFixed(3) && length===+(n.off-n.at).toFixed(3)
      && velocity===Math.round(n.velocity*127) && hint===n.hint)return
    const v={midi,at,off:at+length,velocity:velocity/127,hint,tail:at+length+(n.tail-n.off)}
    undo.push(()=>{notes[notes.indexOf(v)]=n;notes.sort(byTime);ix=notes.indexOf(n)})
    notes[ix]=v
    notes.sort(byTime)
    ix=notes.indexOf(v)
    refresh()
  }
  function listen(){
    void piano.audition(notes[ix].midi).catch(e=>{$('note-error').textContent=message(e)})
  }
  refresh()
  form.onchange=e=>{
    record()
    if(e.target===field('pitch'))listen()
  }
  $('hear').onclick=listen
  canvas.onclick=e=>{
    const {offsetX:x,offsetY:y}=e
    const found=hit.find(v=>x>=v.x-1 && x<=v.x+v.w+1 && y>=v.y-1 && y<=v.y+v.h+1)
    if(found){ix=found.i;refresh();listen()}
  }
  seek.oninput=()=>{ix=Number(seek.value);refresh()}
  $('prev-note').onclick=()=>{ix--;refresh()}
  $('next-note').onclick=()=>{ix++;refresh()}
  $('discard').onclick=dismiss
  $('undo').onclick=()=>{undo.pop()?.();refresh()}
  $('remove-note').onclick=()=>{
    if(notes.length===1)return
    const index=ix
    const [n]=notes.splice(ix,1)
    undo.push(()=>{notes.splice(index,0,n);ix=index})
    ix=Math.min(ix,notes.length-1);refresh()
  }
  $('add-note').onclick=()=>{
    const source=notes[ix],at=source.off
    const added={...source,at,off:at+.3,tail:at+.3}
    undo.push(()=>{notes.splice(notes.indexOf(added),1);ix=notes.indexOf(source)})
    notes.push(added);notes.sort(byTime)
    ix=notes.indexOf(added);refresh();field('pitch').focus()
  }
  function result(){
    record()
    return arrange(score({...original,notes}))
  }
  $('save-midi').onclick=()=>{
    if(!form.reportValidity())return
    try{
      const updated=result()
      const song={...updated.song,notes:updated.strikes.map(n=>({...n,hint:n.side}))}
      save(new Blob([toMidi(song)],{type:'audio/midi'}),safeName(original.title)+'.mid')
    }catch(e){$('note-error').textContent=message(e)}
  }
  form.onsubmit=e=>{
    e.preventDefault()
    try{
      const updated=result()
      dismiss()
      apply(updated,notes[ix].at)
    }catch(e){$('note-error').textContent=message(e)}
  }
}
