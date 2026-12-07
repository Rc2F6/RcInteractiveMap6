import fs from 'node:fs'
import path from 'node:path'

const src = process.argv[2] || 'F:/Programing/GTA 6 Map.7z'
const dir = process.argv[3] || 'C:/Users/Rc32F/AppData/Local/Temp/opencode/7zsplit'
const base = process.argv[4] || 'GTA 6 Map.7z'
const partSize = Number(process.argv[5] || Math.floor(1.5 * 1024 * 1024 * 1024))

fs.mkdirSync(dir, {recursive: true})
const prefix = path.join(dir, base)
const inp = fs.openSync(src, 'r')
let part = 1
let wrote = 0
let total = 0
let out = null
const buf = Buffer.alloc(4 * 1024 * 1024)

function openPart() {
  const p = `${prefix}.${String(part).padStart(3, '0')}`
  out = fs.openSync(p, 'w')
  wrote = 0
  console.log('part', p)
}

openPart()
while (true) {
  let want = Math.min(buf.length, partSize - wrote)
  if (want <= 0) { fs.closeSync(out); part++; openPart(); want = Math.min(buf.length, partSize) }
  const n = fs.readSync(inp, buf, 0, want, null)
  if (n === 0) break
  fs.writeSync(out, buf, 0, n)
  wrote += n
  total += n
}
if (out) fs.closeSync(out)
fs.closeSync(inp)
console.log('total', total, 'parts', part)
