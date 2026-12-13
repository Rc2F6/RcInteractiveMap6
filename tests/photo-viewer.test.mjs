import test from 'node:test'
import assert from 'node:assert/strict'
import {photoList} from '../public/photo-viewer.js'

const path='https://example.org/map/reference-map/media/'
test('pair thumbnails without discarding other views of the location',()=>{
  const original=path+'a.png',preview=path+'place-320.webp',full=path+'place.webp'
  assert.deepEqual(photoList([original,preview,full]),[{preview:original,full:original},{preview,full}])
  assert.deepEqual(photoList([preview]),[{preview,full}])
})

test('use supplied JPEG for site thumbnails and preserve user photos',()=>{
  const preview=path+'site-diner-abc-320.webp',full=path+'diner.jpg'
  assert.deepEqual(photoList([preview,full]),[{preview,full}])
  for(const url of ['data:image/png;base64,abc','https://example.org/photo-320.webp']){
    assert.deepEqual(photoList([url]),[{preview:url,full:url}])
  }
})

test('missing originals have local alternate views without discarding previews',async()=>{
  const {readFileSync,existsSync}=await import('node:fs')
  const root=new URL('../public/',import.meta.url)
  const {points}=JSON.parse(readFileSync(new URL('reference-map/atlas.json',root)))
  let count=0
  for(const p of points){
    if(p.images?.length!==1 || !p.images[0].endsWith('-320.webp'))continue
    const src=new URL(p.images[0].slice(1),root).href
    if(existsSync(new URL(src.replace('-320.webp','.webp'))))continue
    const photos=photoList([src])
    assert.ok(existsSync(new URL(photos[0].full)),p.id)
    assert.notEqual(photos[0].full,src)
    assert.equal(photos[1].full,src)
    count++
  }
  assert.equal(count,13)
})
