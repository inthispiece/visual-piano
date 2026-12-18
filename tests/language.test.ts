import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  catalogs, language, languages, preference, setLanguage, systemLanguage, t, type Key, type Language,
  ClipError, ModelError, UserError
} from '../src/i18n'
import { clipRange } from '../src/input/audio'
import { fromMidi } from '../src/input/midi'
import { waltz } from '../src/music/library'
import { message } from '../src/ui/dom'
import { trackCredit, trackTitle } from '../src/ui/track'

const tags=Object.keys(languages) as Language[]

test('match browser preferences in order, with Chinese script overriding region',()=>{
  for(const locale of ['zh','zh-CN','zh-SG','zh_Hans_HK','zh-Hans-TW','ZH-my']){
    assert.equal(systemLanguage([locale]),'zh-CN',locale)
  }
  for(const locale of ['zh-TW','ZH_hk','zh-mo','zh-Hant','zh-Hant-CN','zh-Hant-TW-u-nu-hanidec']){
    assert.equal(systemLanguage([locale]),'zh-TW',locale)
  }
  assert.equal(systemLanguage(['fr-FR','ja-JP','ko']),'ja')
  assert.equal(systemLanguage(['','bad tag','ko-KR','en']),'ko')
  assert.equal(systemLanguage(['en-GB','zh-HK']),'en')
  assert.equal(systemLanguage(['de-DE','fr']),'en')
  assert.equal(systemLanguage([]),'en')
  for(const tag of tags)assert.equal(preference(tag),tag)
  for(const value of ['zh','__proto__','constructor','auto','',null,1])assert.equal(preference(value),'auto')
})

test('all translations cover the interface and use the same named parameters',()=>{
  const reference=catalogs['zh-CN']
  const keys=Object.keys(reference).sort() as Key[]
  const names=(template:string)=>[...new Set(Array.from(template.matchAll(/\{(\w+)(?::[^{}:]*:[^{}:]*)?\}/g),m=>m[1]))].sort()
  const html=readFileSync('index.html','utf8')
  for(const [,id] of html.matchAll(/data-(?:i18n|label|title|tooltip|alt)="([^"]+)"/g)){
    assert.ok(Object.hasOwn(reference,id),id)
    assert.deepEqual(names(reference[id as Key]),[],id)
  }
  const previous=language()
  try{
    for(const tag of tags){
      const catalog=catalogs[tag]
      assert.deepEqual(Object.keys(catalog).sort(),keys)
      setLanguage(tag)
      for(const id of keys){
        assert.ok(catalog[id].trim(),tag+' '+id)
        assert.deepEqual(names(catalog[id]),names(reference[id]),tag+' '+id)
        const values=Object.fromEntries(names(reference[id]).map(k=>[k,2]))
        assert.doesNotMatch(t(id,values),/[{}]|undefined/,tag+' '+id)
      }
    }
    setLanguage('en')
    assert.equal(t('noteCount',{count:1}),'1 note')
    assert.equal(t('noteCount',{count:0}),'0 notes')
    assert.equal(t('noteCount',{count:2}),'2 notes')
  }finally{setLanguage(previous)}
})

test('translated demo labels, file metadata and actionable errors follow the current language',()=>{
  const demo=waltz()
  const previous=language()
  try{
    for(const tag of tags){
      setLanguage(tag)
      assert.equal(trackTitle(demo),t('bay'))
      assert.equal(trackCredit(demo),'Pianora')
      const userSong={...demo,by:'本地 MIDI',source:'MIDI' as const}
      assert.equal(trackTitle(userSong),'海湾夜曲')
      assert.equal(trackCredit(userSong),t('localMidi'))
      assert.equal(trackCredit({...demo,source:'PDF',by:'PDF '+catalogs['zh-CN'].pdfScan+' · 96 BPM'}),'PDF '+t('pdfScan')+' · 96 BPM')
      assert.throws(()=>fromMidi(new Uint8Array(1),'test'),e=>e instanceof UserError&&message(e)===t('badMidi'))
      assert.throws(()=>clipRange({start:3,end:1},10),e=>e instanceof ClipError&&message(e)===t('clipRangeError'))
      assert.equal(message(new ModelError(t('workerStart'))),t('workerStart'))
      assert.equal(message(new Error('unrecognized error')),t('fallbackError'))
    }
    assert.equal(demo.title,'海湾夜曲')
  }finally{setLanguage(previous)}
})
