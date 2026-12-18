import { clamp, keys, pitch, safeName, score, timecode, upper, type Note } from '../music/score'
import { arrange, fingerConflict, type Plan, type Strike } from '../music/fingering'
import { toMidi } from '../input/midi'
import { $, button, dismiss, field, message, open, save } from './dom'
import { highlight } from '../stage/stage'
import type { Piano } from '../music/sound'
import { t } from '../i18n'
import { trackTitle } from './track'

export function editor(plan:Plan,position:number,piano:Piano,apply:(plan:Plan,at:number)=>void){
  const original=plan.song
  const notes=original.notes.map(n=>({...n}))
  let ix=clamp(upper(notes,position+.002,n=>n.at)-1,0,notes.length-1)
  const rows=keys.map(k=>'<option value="'+k.pitch+'">'+pitch(k.pitch)+'</option>').join('')
  const undo:(()=>void)[]=[]
  let draft:Plan|undefined=plan
  let assignments:(Strike|undefined)[]=plan.strikes
  let observer:ResizeObserver|undefined
  const fingers=[t('thumb'),t('indexFinger'),t('middleFinger'),t('ringFinger'),t('littleFinger')]
  const issue=(s:Strike|undefined)=>!s?t('merged'):s.finger<0?t('outOfReach'):
    s.hint&&s.hint!==s.side?t('sideConflict'):
    fingerConflict(s)?t('fingerConflict'):s.lift<s.off-.001?t('earlyLift'):''
  open(t('edit'),`
    <div class="edit-header"><p id="edit-title"></p><button id="save-midi" class="plain"><i data-lucide="download"></i>${t('saveMidi')}</button></div>
    <p class="helper">${t('editorHelp')}</p>
    <div class="fingering-row">
      <span id="assignment" aria-live="polite"></span>
      <button class="plain" id="next-issue" hidden><i data-lucide="circle-alert"></i><span id="issue-count"></span><i data-lucide="chevron-right"></i></button>
    </div>
    <div class="roll"><canvas id="roll" aria-label="${t('noteTimeline')}"></canvas></div>
    <input type="range" id="locate" aria-label="${t('selectNote')}" class="range" min="0" max="${notes.length-1}">
    <div id="finger-line" role="group" aria-label="${t('neighbors')}"></div>
    <div class="edit-tools">
      <div><button class="icon" id="prev-note" aria-label="${t('prevNote')}"><i data-lucide="chevron-left"></i></button>
      <span id="note-count"></span><button class="icon" id="next-note" aria-label="${t('nextNote')}"><i data-lucide="chevron-right"></i></button></div>
      <div><button class="icon" id="undo" title="${t('undo')}" aria-label="${t('undo')}"><i data-lucide="undo-2"></i></button>
      <button class="icon" id="add-note" aria-label="${t('addNote')}" title="${t('addNote')}"><i data-lucide="plus"></i></button>
      <button class="icon" id="remove-note" aria-label="${t('deleteNote')}" title="${t('deleteNote')}"><i data-lucide="trash-2"></i></button></div>
    </div>
    <form id="edit-form">
      <div class="field-grid edit-grid">
        <label>${t('pitch')}<select id="pitch">${rows}</select></label>
        <label>${t('onset')}<input id="note-start" required type="number" min="0" max="7200" step=".001"></label>
        <label>${t('duration')}<input id="note-length" required type="number" min=".01" max="7200" step=".001"></label>
        <label>${t('velocity')}<input id="velocity" required type="number" min="1" max="127" step="1"></label>
        <label>${t('handChoice')}<select id="side"><option value="">${t('auto')}</option><option value="L">${t('leftChoice')}</option><option value="R">${t('rightChoice')}</option></select></label>
        <label>${t('fingerChoice')}<select id="preferred"><option value="">${t('auto')}</option>
          ${fingers.map((name,i)=>'<option value="'+(i+1)+'">'+(i+1)+' '+name+'</option>').join('')}
        </select></label>
      </div>
      <p id="note-error" role="alert"></p>
      <div class="actions"><button type="button" id="hear" class="plain"><i data-lucide="volume-2"></i>${t('listen')}</button>
        <button id="discard" class="secondary" type="button">${t('cancel')}</button>
        <button type="submit" class="accent">${t('apply')}</button></div>
    </form>`,()=>{observer?.disconnect();piano.stop()},true)
  $('edit-title').textContent=trackTitle(original)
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
    const visible:{n:Note,i:number}[]=[]
    for(let i=0;i<notes.length && notes[i].at<=start+len;i++){
      if(notes[i].off>=start)visible.push({n:notes[i],i})
    }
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
      const s=assignments[i]
      g.fillStyle=i===ix?'#fff5ac':s && s.finger>=0?highlight[s.side]:'#e89e74'
      g.beginPath()
      g.roundRect(x,y,width,height,2)
      g.fill()
      if(issue(s)){g.fillStyle='#ffaf83';g.fillRect(x,y,Math.min(width,4),height)}
      hit.push({i,x,y,w:width,h:height})
    }
  }
  let flagged:number[]=[]
  function listIssues(){
    flagged=[]
    for(let i=0;i<notes.length;i++)if(issue(assignments[i]))flagged.push(i)
    $('next-issue').hidden=!flagged.length
    $('issue-count').textContent=t('reviewCount',{count:flagged.length})
  }
  function showFinger(){
    const s=assignments[ix]
    const details=$('assignment')
    const finger=s && s.finger>=0?t('assignment',{hand:t(s.side==='L'?'left':'right'),finger:fingers[s.finger],code:s.side+(s.finger+1)}):''
    details.textContent=[pitch(notes[ix].midi),finger,issue(s)].filter(Boolean).join(' · ')
    details.style.color=issue(s)?'#ffb78c':s?highlight[s.side]:''
    const line=$('finger-line')
    line.replaceChildren()
    if(!s)return
    // Follow one voice when the other hand plays in between. The current
    // note remains in the same column as the player steps through a run.
    line.style.setProperty('--hand',highlight[s.side])
    const add=(i:number,col:number)=>{
      const note=assignments[i]!
      const b=document.createElement('button')
      b.type='button'
      b.style.gridColumn=String(col)
      b.setAttribute('aria-current',String(i===ix))
      const label=note.finger<0?'–':String(note.finger+1)
      b.setAttribute('aria-label',t('fingerAria',{hand:t(note.side==='L'?'left':'right'),pitch:pitch(note.midi),finger:label}))
      const key=document.createElement('span')
      key.textContent=pitch(note.midi)
      const number=document.createElement('strong')
      number.textContent=label
      b.append(key,number)
      b.onclick=()=>{ix=i;refresh();listen();line.querySelector<HTMLButtonElement>('[aria-current=true]')?.focus({preventScroll:true})}
      line.append(b)
    }
    const before:number[]=[]
    for(let i=ix-1;i>=0 && before.length<3;i--)if(assignments[i]?.side===s.side)before.unshift(i)
    before.forEach((j,k)=>add(j,4-before.length+k))
    add(ix,4)
    for(let i=ix+1,col=5;i<assignments.length && col<=7;i++)if(assignments[i]?.side===s.side)add(i,col++)
  }
  // Selection, plot colours, and the stage share one fingering plan. A
  // duplicate created in the editor may be merged when the score is built.
  function revise(){
    try{
      draft=arrange(score({...original,notes}))
      const events=draft.strikes
      let k=0
      assignments=notes.map(n=>events[k]?.at===n.at && events[k]?.midi===n.midi?events[k++]:undefined)
      listIssues()
      refresh()
    }catch(e){
      draft=undefined
      assignments=[]
      refresh()
      $('next-issue').hidden=true
      $('assignment').textContent=t('checkNote')
      $('note-error').textContent=message(e)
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
    field('preferred').value=String(n.preferred??'')
    $('note-error').textContent=''
    showFinger()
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
    const preferred=(Number(field('preferred').value)||undefined) as Note['preferred']
    if(preferred===n.preferred && midi===n.midi && at===+n.at.toFixed(3) && length===Math.max(.01,+(n.off-n.at).toFixed(3))
      && velocity===Math.round(n.velocity*127) && hint===n.hint)return
    // Editing the pitch or hand should not quantise an untouched timestamp.
    const start=at===+n.at.toFixed(3)?n.at:at
    const duration=length===Math.max(.01,+(n.off-n.at).toFixed(3))?n.off-n.at:length
    const v={midi,at:start,off:start+duration,velocity:velocity===Math.round(n.velocity*127)?n.velocity:velocity/127,
      hint,preferred,tail:start+duration+(n.tail-n.off)}
    undo.push(()=>{notes[notes.indexOf(v)]=n;notes.sort(byTime);ix=notes.indexOf(n)})
    notes[ix]=v
    notes.sort(byTime)
    ix=notes.indexOf(v)
    revise()
  }
  function listen(){
    void piano.audition(notes[ix].midi).catch(e=>{if(form.isConnected)$('note-error').textContent=message(e)})
  }
  listIssues()
  refresh()
  observer=new ResizeObserver(plot)
  observer.observe(canvas)
  $('next-issue').onclick=()=>{
    ix=flagged.find(i=>i>ix)??flagged[0]
    refresh()
  }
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
  $('undo').onclick=()=>{undo.pop()?.();revise()}
  $('remove-note').onclick=()=>{
    if(notes.length===1)return
    const index=ix
    const [n]=notes.splice(ix,1)
    undo.push(()=>{notes.splice(index,0,n);ix=index})
    ix=Math.min(ix,notes.length-1);revise()
  }
  $('add-note').onclick=()=>{
    const source=notes[ix],at=source.off
    const added={...source,preferred:undefined,at,off:at+.3,tail:at+.3}
    undo.push(()=>{notes.splice(notes.indexOf(added),1);ix=notes.indexOf(source)})
    notes.push(added);notes.sort(byTime)
    ix=notes.indexOf(added);revise();field('pitch').focus()
  }
  function result(){
    record()
    return draft??arrange(score({...original,notes}))
  }
  $('save-midi').onclick=()=>{
    if(!form.reportValidity())return
    try{
      const updated=result()
      const midi=toMidi(updated.song,1,updated.strikes.map(n=>n.side))
      save(new Blob([midi],{type:'audio/midi'}),safeName(trackTitle(original))+'.mid')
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
