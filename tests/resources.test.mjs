import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {spellingItems,installSpelling} from '../spelling.mjs'

test('correction targets the active word and custom spelling enters the dictionary',()=>{
  const replaced=[],added=[]
  const w={isDestroyed:()=>false,replaceMisspelling:s=>replaced.push(s),
    session:{addWordToSpellCheckerDictionary:s=>added.push(s)}}
  const items=spellingItems(w,{misspelledWord:'варинт',dictionarySuggestions:['вариант','варит','вариант'],editFlags:{canPaste:true}})
  assert.deepEqual(items.slice(0,2).map(i=>i.label),['вариант','варит'])
  assert.equal(items[2].type,'separator')
  items[0].click()
  items.find(i=>i.label==='Добавить в словарь').click()
  assert.deepEqual(replaced,['вариант'])
  assert.deepEqual(added,['варинт'])
  assert.equal(items.find(i=>i.role==='paste').enabled,true)
})

test('keep existing languages and leave non-editor context menus alone',()=>{
  let menuHandler,shown=false,languages
  const win={webContents:{session:{
    availableSpellCheckerLanguages:['en-US','ru','uk'],getSpellCheckerLanguages:()=>['uk'],
    setSpellCheckerLanguages:l=>languages=l
  },on:(_,fn)=>menuHandler=fn},isDestroyed:()=>false}
  installSpelling(win,{buildFromTemplate:()=>({popup:()=>shown=true})})
  if(process.platform!=='darwin')assert.deepEqual(languages,['ru','en-US','uk'])
  menuHandler({}, {isEditable:false})
  assert.equal(shown,false)
  menuHandler({preventDefault(){}},{isEditable:true,editFlags:{}})
  assert.equal(shown,true)
})

test('every bundled resource is named, unique and decodable by file type',()=>{
  const base=new URL('../public/media-library/',import.meta.url)
  const catalog=JSON.parse(readFileSync(new URL('index.json',base)))
  const seen=new Set()
  for(const group of ['icons','stickers','emoji','gif','photos']){
    assert.ok(catalog[group].length>20)
    for(const {name,file,source} of catalog[group]){
      assert.ok(name && file.startsWith(group+'-') && !seen.has(file))
      seen.add(file)
      const bytes=readFileSync(new URL(file,base))
      if(file.endsWith('.jpg')) {
        assert.ok(source.startsWith('https://commons.wikimedia.org/wiki/File:'))
        assert.equal(bytes.readUInt16BE(0),0xffd8)
      } else if(file.endsWith('.gif')) assert.equal(bytes.toString('ascii',0,3),'GIF')
      else if(file.endsWith('.png')) assert.equal(bytes.toString('ascii',1,4),'PNG')
      else {
        assert.match(bytes.toString(),/<svg/)
        assert.doesNotMatch(bytes.toString(),/<script|<foreignObject|onload=/i)
      }
    }
  }
})

test('library is independent of map and workshop assets',()=>{
  assert.doesNotMatch(readFileSync(new URL('../public/media-browser.js',import.meta.url),'utf8'),/currentPlaces|getPhotos|reference-map|atlas\.json|workshop\.icons/)
})
