import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { catalogs, languages, type Language } from '../src/i18n'

async function openStudio(page:Page){
  await page.goto('./',{waitUntil:'domcontentloaded'})
  await expect(page.locator('#play')).toBeEnabled({timeout:90000})
}

async function checkLocale(page:Page,tag:Language,choice='auto'){
  const ui=catalogs[tag]
  await expect(page.locator('html')).toHaveAttribute('lang',tag)
  await expect(page).toHaveTitle('Pianora · '+ui.studio)
  await expect(page.locator('#language')).toHaveValue(choice)
  await expect(page.locator('#language')).toHaveAccessibleName(ui.language)
  await expect(page.locator('#heading')).toHaveText(ui.settings)
  await expect(page.locator('#import')).toHaveAccessibleName(ui.importSong)
  await expect(page.locator('#keys [data-midi="60"]')).toHaveAccessibleName(ui.playKey.replace('{pitch}','C4'))
}

async function changeSystem(page:Page,tags:string[]){
  await page.evaluate(tags=>{
    Object.defineProperty(navigator,'languages',{value:tags,configurable:true})
    Object.defineProperty(navigator,'language',{value:tags[0],configurable:true})
    window.dispatchEvent(new Event('languagechange'))
  },tags)
}

test.describe('follow the browser and persist the language choice',()=>{
  test.use({locale:'zh-HK'})
  test('switch languages in place, keep the live piano, and return to automatic selection',async({page})=>{
    await openStudio(page)
    await checkLocale(page,'zh-TW')
    await expect(page.locator('#language option')).toHaveText(['跟隨系統 · 繁體中文',...Object.values(languages)])
    await expect(page.locator('#stage')).toHaveClass(/ready/,{timeout:90000})
    const stage=await page.locator('#stage').elementHandle()
    await page.locator('#views button').nth(1).click()
    await page.locator('#labels').check()
    await page.click('#mute')
    await page.selectOption('#voice','light')
    await page.locator('#seek').fill('10100')
    for(const tag of Object.keys(languages) as Language[]){
      await page.selectOption('#language',tag)
      await checkLocale(page,tag,tag)
      const ui=catalogs[tag]
      await expect(page.locator('#title')).toHaveText(ui.elise)
      await expect(page.locator('#mute')).toHaveAccessibleName(ui.unmute)
      await expect(page.locator('#play')).toHaveAccessibleName(ui.play)
      await expect(page.locator('#seek')).toHaveValue('10100')
      await expect(page.locator('#labels')).toBeChecked()
      await expect(page.locator('#voice')).toHaveValue('light')
      await expect(page.locator('#views button[aria-pressed=true]')).toHaveText(ui.handsView)
      await page.click('#edit')
      await expect(page.locator('#modal-title')).toHaveText(ui.edit)
      await expect(page.locator('#preferred option').nth(1)).toHaveText('1 '+ui.thumb)
      await page.click('#close')
    }
    expect(await stage.evaluate(el=>el===document.getElementById('stage'))).toBe(true)
    await page.click('#play')
    await expect(page.locator('#play')).toHaveAccessibleName('일시 정지')
    await page.selectOption('#language','en')
    await expect(page.locator('#play')).toHaveAccessibleName('Pause')
    await expect.poll(async()=>Number(await page.inputValue('#seek'))).toBeGreaterThan(10100)
    await page.click('#play')
    await page.click('#reset')
    await checkLocale(page,'en','en')
    await page.reload({waitUntil:'domcontentloaded'})
    await checkLocale(page,'en','en')
    await page.selectOption('#language','auto')
    await checkLocale(page,'zh-TW')
    expect(await page.evaluate(()=>localStorage.getItem('pianora.language'))).toBeNull()
    await changeSystem(page,['fr','ja-JP','zh-CN'])
    await checkLocale(page,'ja')
    await changeSystem(page,['de'])
    await checkLocale(page,'en')
  })
})

test.describe('language changes during editing',()=>{
  test.use({locale:'ja-JP'})
  test('keep a user title and unsaved notes intact across a change in browser language',async({page})=>{
    await openStudio(page)
    await checkLocale(page,'ja')
    await page.setInputFiles('#file',{
      name:'致爱丽丝.mid',mimeType:'audio/midi',buffer:await readFile('tests/fixtures/chords.mid')
    })
    await expect(page.locator('#title')).toHaveText('致爱丽丝')
    await expect(page.locator('#composer')).toHaveText(catalogs.ja.localMidi)
    await page.click('#edit')
    await page.selectOption('#pitch','61')
    await changeSystem(page,['ko-KR'])
    await expect(page.locator('#modal-title')).toHaveText('音符を編集')
    await expect(page.locator('#pitch')).toHaveValue('61')
    await page.click('#edit-form [type=submit]')
    await checkLocale(page,'ko')
    await expect(page.locator('#title')).toHaveText('致爱丽丝')
    await expect(page.locator('#composer')).toHaveText(catalogs.ko.localMidi)
    await page.selectOption('#language','en')
    await changeSystem(page,['zh-CN'])
    await checkLocale(page,'en','en')
    await expect(page.locator('#composer')).toHaveText('Local MIDI')
    await page.click('#edit')
    await expect(page.locator('#edit-title')).toHaveText('致爱丽丝')
    await expect(page.locator('#pitch')).toHaveValue('61')
    await page.click('#discard')
    const otherTab=await page.context().newPage()
    await openStudio(otherTab)
    await checkLocale(otherTab,'en','en')
    await otherTab.selectOption('#language','zh-TW')
    await checkLocale(page,'zh-TW','zh-TW')
    await otherTab.selectOption('#language','auto')
    await checkLocale(otherTab,'ja')
    await checkLocale(page,'zh-CN')
    await otherTab.close()
  })
})

test.describe('fallback and localized dialogs',()=>{
  test.use({locale:'fr-FR',viewport:{width:360,height:780}})
  test('show English when unavailable and localize errors, help and export on mobile',async({page})=>{
    await page.addInitScript(()=>localStorage.setItem('pianora.language','missing'))
    await openStudio(page)
    await checkLocale(page,'en')
    await page.setInputFiles('#file','tests/fixtures/bwv846.pdf')
    await expect(page.locator('#modal-title')).toHaveText('Read PDF score')
    await page.fill('#pdf-first','2')
    await page.click('#pdf-params [type=submit]')
    await expect(page.locator('#issue')).toContainText('This PDF has 1 page.')
    await page.click('#close')
    await page.selectOption('#language','ko')
    await page.setInputFiles('#file','tests/fixtures/chords.mp4')
    await expect(page.locator('#modal-title')).toHaveText(catalogs.ko.readMp4)
    await page.fill('#clip-from','3')
    await page.fill('#clip-to','1')
    await page.click('#audio-params [type=submit]')
    await expect(page.locator('#clip-error')).toHaveText(catalogs.ko.clipInvalid)
    await page.click('#close')
    await page.setInputFiles('#file',{name:'bad.mid',mimeType:'audio/midi',buffer:Buffer.of(42)})
    await expect(page.locator('#issue')).toHaveText(catalogs.ko.badMidi)
    await page.click('#close')
    await page.selectOption('#language','en')
    await expect(page.locator('#stage')).toHaveClass(/ready/,{timeout:90000})
    for(const button of ['#help','#import','#export','#edit']){
      await page.click(button)
      await expect(page.locator('#dialog')).toBeVisible()
      expect(await page.locator('#dialog').innerText()).not.toMatch(/[\u3400-\u9fff]|undefined|\{\w+\}/)
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
      await page.click('#close')
    }
  })
})

test.describe('restricted storage',()=>{
  test.use({locale:'ko-KR'})
  test('a blocked storage API does not prevent choosing a language',async({page})=>{
    await page.addInitScript(()=>{
      Object.defineProperty(window,'localStorage',{get(){throw new DOMException('Blocked','SecurityError')}})
    })
    await openStudio(page)
    await checkLocale(page,'ko')
    await page.selectOption('#language','zh-CN')
    await checkLocale(page,'zh-CN','zh-CN')
    await expect(page.locator('#toast')).toHaveText(catalogs['zh-CN'].storageFailed)
  })
})
