import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {authorData,mergeAuthor} from '../public/author-sync.js'

const source = JSON.parse(readFileSync(new URL('../public/initial-map.json',import.meta.url)))
const initial = authorData(source)
const localCopy = () => structuredClone({...initial, workshop:{icons:initial.icons,iconOrder:['mine']}})

test('only marker data and icon dependencies are imported',()=>{
  assert.deepEqual(Object.keys(initial),['markers','pins','categories','icons'])
  assert.throws(()=>authorData({...source,markers:[{key:'invalid',changes:{x:9,y:0}}]}))
  assert.throws(()=>authorData({...source,progress:[]}))
})

test('update unchanged markers, keep overrides, and never restore local deletions',()=>{
  const local = localCopy(), next = structuredClone(initial)
  const [a,b,c,d] = next.markers.filter(m=>m.changes?.x)
  const find = (data,id)=>data.markers.find(m=>m.key===id)
  find(local,a.key).changes.x = .314
  Object.assign(find(local,b.key),{deleted:true})
  for(const item of [a,b,c]) item.changes.x=.618
  Object.assign(d,{deleted:true})
  next.markers.push({key:'extra',changes:{name:'extra'}})
  const merged=mergeAuthor(local,next,initial)
  assert.equal(find(merged,a.key).changes.x,.314)
  assert.equal(find(merged,b.key).deleted,true)
  assert.equal(find(merged,c.key).changes.x,.618)
  assert.equal(find(merged,d.key).deleted,true)
  assert.ok(find(merged,'extra'))
  assert.equal(mergeAuthor(merged,next,next).changed,0)
})

test('legacy local pins and icons take priority and new entries merge once',()=>{
  const local=localCopy(), next=structuredClone(initial)
  local.pins[0].name='mine'
  next.pins.push({...next.pins[0],id:'new'})
  local.categories[0][1].key='mine'
  next.icons.extra={source:'new'}
  const merged=mergeAuthor(local,next)
  assert.equal(merged.pins[0].name,'mine')
  assert.equal(merged.pins.at(-1).id,'new')
  assert.equal(merged.categories[0][1].key,'mine')
  assert.deepEqual(merged.workshop.iconOrder,['mine'])
  assert.deepEqual(merged.workshop.icons.extra,next.icons.extra)
  assert.equal(mergeAuthor(merged,next,next).changed,0)
})
