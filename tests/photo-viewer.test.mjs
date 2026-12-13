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
