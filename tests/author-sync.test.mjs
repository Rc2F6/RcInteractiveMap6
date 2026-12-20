import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {authorData,mergeAuthor,deletedKey,pinsKey} from '../public/author-sync.js'
import {prepare,Notice} from '../author-local/publish.mjs'

const source = JSON.parse(readFileSync(new URL('../public/initial-map.json',import.meta.url)))
const initial = authorData(source)
const localCopy = () => {
  const copy = structuredClone(initial)
  copy.workshop = {icons:structuredClone(initial.icons),iconOrder:['mine']}
  return copy
}
const find = (data,id) => data.markers.find(m=>m.key===id)
const keysOf = list => list.map(item=>item.key ?? item.id)

test('only marker data and icon dependencies are imported',()=>{
  assert.deepEqual(Object.keys(initial),['markers','pins','categories','icons','deleted'])
  assert.throws(()=>authorData({...source,markers:[{key:'invalid',changes:{x:9,y:0}}]}))
  assert.throws(()=>authorData({...source,progress:[]}))
  assert.throws(()=>authorData({...source,progress:[...source.progress,[deletedKey,'broken']]}))
})

test('deleted ids are read from a separate progress list and marker records',()=>{
  const raw = structuredClone(source)
  const [a,b] = raw.markers.filter(m=>m.changes)
  const pin = new Map(raw.progress).get(pinsKey)[0]
  raw.markers = raw.markers.map(m=>m.key===a.key?{key:a.key,deleted:true}:m)
  raw.progress.push([deletedKey,[b.key,pin.id]])
  const data = authorData(raw)
  assert.ok(data.deleted.includes(a.key))
  assert.ok(data.deleted.includes(b.key))
  assert.ok(data.deleted.includes(pin.id))
  assert.equal(new Set(data.deleted).size,data.deleted.length)
})

test('update unchanged markers, keep overrides, and never restore local deletions',()=>{
  const local = localCopy(), next = structuredClone(initial)
  const [a,b,c,d] = next.markers.filter(m=>m.changes?.x)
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

test('deleted list is authoritative for markers and pins and blocks remote resurrection',()=>{
  const local=localCopy(), next=structuredClone(initial)
  const target=next.markers.find(m=>m.changes?.x && !m.deleted)
  const pin=local.pins[0]
  local.markers=local.markers.filter(m=>m.key!==target.key && m.key!==pin.id)
  local.deleted=[target.key,pin.id]
  next.markers=next.markers.map(m=>m.key===target.key?{...m,changes:{...m.changes,x:.777}}:m)
  const merged=mergeAuthor(local,next)
  assert.equal(find(merged,target.key).deleted,true)
  assert.ok(!merged.pins.some(p=>p.id===pin.id))
  assert.ok(merged.deleted.includes(target.key))
  assert.ok(merged.deleted.includes(pin.id))
  assert.deepEqual(keysOf(merged.markers).sort(),[...new Set(keysOf(merged.markers))].sort())
  const later=structuredClone(next)
  later.markers=later.markers.map(m=>m.key===target.key?{key:m.key,changes:{x:.1,y:.2,name:'again'}}:m)
  const again=mergeAuthor(merged,later,next)
  assert.equal(find(again,target.key).deleted,true)
  assert.ok(!again.pins.some(p=>p.id===pin.id))
  assert.equal(mergeAuthor(again,later,later).changed,0)
})

test('remote deletions apply without a baseline for markers and pins',()=>{
  const local=localCopy(), next=structuredClone(initial)
  const target=next.markers.find(m=>m.changes?.x && !m.deleted)
  const pin=local.pins[0]
  next.markers=next.markers.map(m=>m.key===target.key?{key:m.key,deleted:true}:m)
  next.markers.push({key:pin.id,deleted:true})
  next.pins=next.pins.filter(p=>p.id!==pin.id)
  const merged=mergeAuthor(local,next)
  assert.equal(find(merged,target.key).deleted,true)
  assert.ok(!merged.pins.some(p=>p.id===pin.id))
  assert.ok(merged.deleted.includes(target.key))
  assert.ok(merged.deleted.includes(pin.id))
})

test('edited and moved markers are kept untouched with or without a baseline',()=>{
  const local=localCopy(), next=structuredClone(initial)
  const [a,b]=next.markers.filter(m=>m.changes?.x && !m.deleted)
  const edited=find(local,a.key)
  edited.changes.x=.222; edited.changes.y=.333; edited.changes.name='my moved marker'
  const kept=structuredClone(edited)
  next.markers=next.markers.map(m=>m.key===a.key?{...m,changes:{...m.changes,x:.888,y:.999,name:'remote moved'}}
    :m.key===b.key?{...m,changes:{...m.changes,x:.432}}:m)
  for(const previous of [initial,undefined]){
    const merged=mergeAuthor(local,next,previous)
    assert.deepEqual(find(merged,a.key),kept)
    assert.equal(find(merged,b.key).changes.x,previous?next.markers.find(m=>m.key===b.key).changes.x:find(local,b.key).changes.x)
    assert.equal(keysOf(merged.markers).filter(key=>key===a.key).length,1)
    assert.equal(new Set(keysOf(merged.markers)).size,merged.markers.length)
  }
})

test('edited and moved personal pins are not duplicated or overwritten',()=>{
  const local=localCopy(), next=structuredClone(initial)
  const pin=local.pins[0]
  const id=pin.id
  pin.x=.111; pin.y=.222; pin.name='my moved pin'; pin.name_en='my moved pin'
  const kept=structuredClone(pin)
  next.pins=next.pins.map(p=>p.id===id?{...p,x:.999,y:.888,name:'remote pin',name_en:'remote pin'}:p)
  next.pins.push({...initial.pins[0],id:'new-pin',name:'new remote pin',name_en:'new remote pin'})
  for(const previous of [initial,undefined]){
    const merged=mergeAuthor(local,next,previous)
    const mine=merged.pins.filter(p=>p.id===id)
    assert.equal(mine.length,1)
    assert.deepEqual(mine[0],kept)
    assert.equal(merged.pins.filter(p=>p.id==='new-pin').length,1)
  }
  local.deleted=[id]
  const removed=mergeAuthor(local,next,initial)
  assert.ok(!removed.pins.some(p=>p.id===id))
  assert.ok(removed.deleted.includes(id))
})

test('publishing carries the deleted list, keeps local edits and never restores deleted records',()=>{
  const remote=structuredClone(source)
  const progress=new Map(remote.progress)
  const snapshot={
    markers:remote.markers.filter(m=>!m.deleted).map(m=>structuredClone(m)),
    pins:structuredClone(progress.get(pinsKey)||[]),
    categories:structuredClone(progress.get('leonida.category-icons.v1.reference')||[]),
    icons:structuredClone(progress.get('leonida.icon-workshop.v1')?.icons||{}),
    deleted:[],
  }
  const active=snapshot.markers.find(m=>m.changes?.x)
  const moved=snapshot.markers.find(m=>m.changes?.x && m!==active)
  const remoteDeleted=remote.markers.find(m=>m.deleted)
  const pin=snapshot.pins[0]
  snapshot.deleted=[active.key,pin.id,'custom-local-deleted']
  moved.changes.x=.123; moved.changes.name='local moved marker'
  const resurrect=snapshot.markers.findIndex(m=>m.key===remoteDeleted.key)
  snapshot.markers[resurrect]={key:remoteDeleted.key,changes:{x:.5,y:.5,name:'resurrected'}}
  snapshot.pins=snapshot.pins.filter(p=>p.id!==pin.id)
  const plan=prepare(remote,snapshot)
  assert.equal(plan.changed,true)
  const out=JSON.parse(plan.json)
  const data=authorData(out)
  assert.equal(find(data,active.key).deleted,true)
  assert.equal(find(data,remoteDeleted.key).deleted,true)
  assert.equal(find(data,'custom-local-deleted').deleted,true)
  assert.deepEqual(find(data,moved.key).changes,moved.changes)
  assert.ok(!data.pins.some(p=>p.id===pin.id))
  const outProgress=new Map(out.progress)
  const savedDeleted=outProgress.get(deletedKey)
  assert.ok(Array.isArray(savedDeleted))
  for(const id of [active.key,pin.id,'custom-local-deleted',remoteDeleted.key]) assert.ok(savedDeleted.includes(id))
  assert.deepEqual(savedDeleted,[...savedDeleted].sort())
  assert.equal(new Set(keysOf(data.markers)).size,data.markers.length)
  assert.deepEqual(authorData(out).markers.length,data.markers.length)
  const again=prepare(out,snapshot)
  assert.equal(again.changed,false)
  assert.throws(()=>prepare(remote,{...snapshot,deleted:{}}),Notice)
})
