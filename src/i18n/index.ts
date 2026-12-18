import en from './en.json' with {type:'json'}
import zhCN from './zh-CN.json' with {type:'json'}
import zhTW from './zh-TW.json' with {type:'json'}
import ja from './ja.json' with {type:'json'}
import ko from './ko.json' with {type:'json'}

export const languages={'zh-CN':'简体中文','zh-TW':'繁體中文',en:'English',ja:'日本語',ko:'한국어'}
export type Language=keyof typeof languages
export type Preference=Language|'auto'
export type Key=keyof typeof zhCN
export type Values=Record<string,string|number>
export const catalogs:Record<Language,Record<Key,string>>={'zh-CN':zhCN,'zh-TW':zhTW,en,ja,ko}

export function preference(value:unknown):Preference{
  return typeof value==='string'&&Object.hasOwn(languages,value)?value as Language:'auto'
}

// Respect the order of the browser's language list. An explicit script
// takes precedence over geography, e.g. zh-Hans-HK and zh-Hant-CN.
export function systemLanguage(tags:readonly string[]):Language{
  for(const tag of tags){
    try{
      const {language,region,script}=new Intl.Locale(tag.trim().replaceAll('_','-'))
      if(language==='zh'){
        const traditional=script==='Hant'||!script&&['TW','HK','MO'].includes(region??'')
        return traditional?'zh-TW':'zh-CN'
      }
      if(language==='en'||language==='ja'||language==='ko')return language
    }catch{ /* Ignore malformed tags and try the next preference. */ }
  }
  return 'en'
}

let current:Language='zh-CN'
export function setLanguage(lang:Language){current=lang}
export function language(){return current}

// Named values can be reordered by translators. English additionally
// supports {count:note:notes} for the singular and plural word forms.
export function t(key:Key,values?:Values){
  const template=catalogs[current][key]
  if(!values)return template
  return template.replace(/\{(\w+)(?::([^:}]*):([^}]*))?\}/g,(_,name,one,many)=>
    one===undefined?String(values[name]):values[name]===1?one:many)
}

export function joinList(items:(string|number)[]){
  return items.join(current==='zh-CN'||current==='zh-TW'||current==='ja'?'、':', ')
}

// Only explicitly authored messages should appear in the UI. Raw errors
// from codecs, PDF.js and the browser may use any language.
export class UserError extends Error {}
export class ClipError extends RangeError {}
export class ModelError extends UserError {}
export const isUserError=(e:unknown):e is Error=>e instanceof UserError||e instanceof ClipError
