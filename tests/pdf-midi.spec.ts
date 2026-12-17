import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { fromMidi } from '../src/input/midi'

// Same public-domain three bars as bwv846.pdf, with the first 48 notes
// from prelude.mid on one track. Its attachment id differs from its name.
// The 60 BPM performance has seven velocity levels and no hand hints.
test('PDF catalogue attachment keeps its timing and takes hands from the printed grand staff',async({page})=>{
  await page.goto('./',{waitUntil:'domcontentloaded'})
  await expect(page.locator('#stage')).toHaveClass(/ready/,{timeout:90000})
  await page.locator('#file').setInputFiles('tests/fixtures/bwv846-performance.pdf')
  await page.click('#pdf-params [type=submit]')
  await expect(page.locator('#modal-title')).toHaveText('演奏已生成',{timeout:130000})
  await expect(page.locator('.notices')).toContainText('内嵌 MIDI 与谱面对齐')
  await page.click('#review')
  const downloading=page.waitForEvent('download')
  await page.click('#save-midi')
  const song=fromMidi(await readFile(await (await downloading).path()),'transferred')
  const original=fromMidi(await readFile('public/scores/prelude.mid'),'reference').notes.slice(0,48)
  expect(song.notes.map(n=>n.midi)).toEqual(original.map(n=>n.midi))
  expect(song.notes.map(n=>n.hint)).toEqual(original.map(n=>n.hint))
  for(const [i,n] of song.notes.entries()){
    expect(Math.abs(n.at-original[i].at)).toBeLessThan(.001)
    expect(Math.abs(n.velocity-(.39+(i%7)*.071))).toBeLessThan(.005)
  }
})
