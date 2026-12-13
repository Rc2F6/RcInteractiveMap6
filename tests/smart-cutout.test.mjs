import test from 'node:test'
import assert from 'node:assert/strict'
import {segment,matte} from '../public/smart-cutout.js'

test('a colour edge defines the object, but explicit brush marks override it',()=>{
  const w=25,h=20,d=new Uint8Array(w*h*4).fill(255), seeds=new Uint8Array(w*h)
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const p=y*w+x
    if(x<=3 || x>=20 || y<=3 || y>=17) seeds[p]=1
    if(x>=6 && x<=17 && y>=6 && y<=14) d.set([30,80,140,255],p*4)
  }
  const center=w*10+10
  let mask=segment(d,w,h,seeds,34)
  assert.equal(mask[center],2)
  assert.equal(mask[w*5+5],1)
  seeds[center]=3
  seeds[5*w+5]=2
  mask=segment(d,w,h,seeds,34)
  assert.equal(mask[center],1)
  assert.equal(mask[5*w+5],2)
  assert.equal(mask[0],1)
})

test('half coverage is recovered without a white fringe or alpha inflation',()=>{
  const d=Uint8ClampedArray.from([255,255,255,128,0,0,0,0].flatMap((v,i)=>[v,v,v,i===6?80:255]))
  const mask=Uint8Array.of(1,1,1,2,2,2,2,2)
  const out=matte(d,8,1,mask,new Uint8Array(8),1)
  assert.equal(out[3],0)
  assert.equal(out[15],127)
  assert.equal(out[12],0)
  assert.equal(out[27],80)
  assert.equal(out[31],255)
  assert.equal(d[15],255)
})

test('outside the selection is transparent, protected pixels retain source alpha',()=>{
  const d=Uint8ClampedArray.of(20,20,20,255,10,10,10,86,0,0,0,0)
  const out=matte(d,3,1,Uint8Array.of(1,2,1),Uint8Array.of(1,2,1),3)
  assert.deepEqual([out[3],out[7],out[11]],[0,86,0])
})
