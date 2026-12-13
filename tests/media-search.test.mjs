import test from 'node:test'
import assert from 'node:assert/strict'
import {searchPage,suggestions,translate} from '../public/media-search.js'

test('correct a single Russian word without losing surrounding text',()=>{
  assert.deepEqual(suggestions('моя кошкка!', [{pos:4,len:6,s:['кошка','кошка','крошка']}]),['моя кошка!','моя крошка!'])
})

test('English search skips translation and passes paging offset to Iconify',async t=>{
  const signal=new AbortController().signal
  const urls=[]
  t.mock.method(globalThis,'fetch',async url=>{
    urls.push(url)
    return Response.json({icons:[],limit:48})
  })
  assert.equal(await translate('heart',signal),'heart')
  assert.deepEqual(await searchPage('emoji','heart',48,signal),{items:[],next:null})
  assert.equal(urls.length,1)
  assert.equal(new URL(urls[0]).searchParams.get('start'),'48')
})

test('Commons uses continuation offset and filters untrusted image hosts',async t=>{
  const pages=['thumb.wikimedia.org','bad.example'].map(host=>({title:'File:cat.jpg',imageinfo:[{mime:'image/jpeg',thumburl:'https://'+host+'/cat.jpg'}]}))
  t.mock.method(globalThis,'fetch',async()=>Response.json({query:{pages},continue:{gsroffset:24}}))
  const page=await searchPage('photos','cat',0,new AbortController().signal)
  assert.equal(page.next,24)
  assert.equal(page.items.length,1)
})
