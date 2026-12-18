import { language, languages, preference, setLanguage, systemLanguage, t, type Key, type Preference } from '../i18n'
import { $, modal, toast } from './dom'

const storageKey='pianora.language'

function saved():Preference{
  try{return preference(localStorage.getItem(storageKey))}
  catch{return 'auto'}
}

const attributes={'data-label':'aria-label','data-title':'title','data-tooltip':'data-tip','data-alt':'alt'}

// Text nodes, accessibility names and tooltips change in place. Do not
// reconstruct inputs, the live WebGL canvas or the audio transport.
function translate(){
  document.documentElement.lang=language()
  document.title='Pianora · '+t('studio')
  document.querySelector<HTMLMetaElement>('meta[name="description"]')!.content=t('description')
  for(const el of document.querySelectorAll<HTMLElement>('[data-i18n]')){
    el.textContent=t(el.dataset.i18n as Key)
  }
  for(const [key,attribute] of Object.entries(attributes)){
    for(const el of document.querySelectorAll('['+key+']')){
      el.setAttribute(attribute,t(el.getAttribute(key) as Key))
    }
  }
  for(const el of document.querySelectorAll<HTMLButtonElement>('#keys [data-midi]')){
    el.setAttribute('aria-label',t('playKey',{pitch:el.title}))
  }
}

export function setupLanguage(refresh:()=>void){
  const select=$<HTMLSelectElement>('language')
  const auto=new Option('','auto')
  select.append(auto)
  for(const [tag,label] of Object.entries(languages)){
    const option=new Option(label,tag)
    option.lang=tag
    select.append(option)
  }
  let choice=saved(),pending=false
  function apply(){
    // A system or cross-tab change should not rebuild a dialog while
    // someone edits notes, imports a score or exports a performance.
    if(modal().open){pending=true;return}
    pending=false
    const system=systemLanguage([...(navigator.languages??[]),navigator.language])
    setLanguage(choice==='auto'?system:choice)
    select.value=choice
    auto.title=t('followSystem')
    select.title=choice==='auto'?auto.title:t('language')
    auto.text=t('autoOption',{language:languages[system]})
    $('toast').hidden=true
    translate()
    refresh()
  }
  select.onchange=()=>{
    choice=preference(select.value)
    apply()
    try{
      if(choice==='auto')localStorage.removeItem(storageKey)
      else localStorage.setItem(storageKey,choice)
    }catch{toast(t('storageFailed'))}
  }
  window.addEventListener('languagechange',apply)
  window.addEventListener('storage',event=>{
    if(event.key===storageKey||event.key===null){
      choice=saved()
      apply()
    }
  })
  modal().addEventListener('close',()=>{if(pending)apply()})
  apply()
}
