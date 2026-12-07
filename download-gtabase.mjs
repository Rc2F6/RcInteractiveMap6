// Полностью выкачивает gtabase-in-game тайлы с www.gtabase.com (как делает Electron readMissingDetailTile)
// в public/reference-map/gtabase-in-game/<z>/<z>,<row>,<col>.webp, чтобы статический GitHub Pages
// мог раздавать высокую детализацию same-origin без прокси.
import {mkdir, stat, writeFile} from 'node:fs/promises'
import {dirname, join} from 'node:path'

const ROOT = 'F:/Programing/GTA 6 Map'
const OUT = join(ROOT, 'public', 'reference-map', 'gtabase-in-game')
const LEVELS = [4, 5, 6, 7]
const CONCURRENCY = Number(process.env.CONCURRENCY || 8)
const TIMEOUT_MS = Number(process.env.TIMEOUT_MS || 8000)
const MAX_BYTES = 262144

function bounds(level) {
  const factor = 2 ** (level - 6)
  const rowMin = Math.floor(42 * factor)
  const rowMax = Math.ceil(199 * factor)
  const colMin = Math.floor(42 * factor)
  const colMax = Math.ceil(168 * factor)
  return {rowMin, rowMax, colMin, colMax}
}

async function fileExists(p) { try { await stat(p); return true } catch { return false } }

let saved = 0, skipped = 0, missing = 0, invalid = 0, errors = 0, done = 0

async function fetchTile(level, a, b) {
  const rel = `${level},${a},${b}.webp`
  const dest = join(OUT, String(level), rel)
  if (await fileExists(dest)) { skipped++; return }
  const url = `https://www.gtabase.com/images/gta-6/maps/tiles/in-game/${level}/${rel}`
  try {
    const r = await fetch(url, {redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS)})
    if (!r.ok) { missing++; return }
    if (r.headers.get('content-type') !== 'image/webp') { invalid++; await r.body?.cancel(); return }
    const buf = Buffer.from(await r.arrayBuffer())
    if (buf.length === 0 || buf.length > MAX_BYTES) { invalid++; return }
    if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') { invalid++; return }
    await mkdir(dirname(dest), {recursive: true})
    await writeFile(dest, buf)
    saved++
  } catch {
    errors++
  }
}

async function run() {
  // собрать задачи
  const tasks = []
  for (const level of LEVELS) {
    const {rowMin, rowMax, colMin, colMax} = bounds(level)
    for (let a = rowMin; a < rowMax; a++) {
      for (let b = colMin; b < colMax; b++) tasks.push({level, a, b})
    }
  }
  console.log(`total candidates=${tasks.length}`)
  let idx = 0
  async function worker() {
    while (idx < tasks.length) {
      const t = tasks[idx++]
      await fetchTile(t.level, t.a, t.b)
      done++
      if (done % 500 === 0) console.log(`progress ${done}/${tasks.length} saved=${saved} skipped=${skipped} missing=${missing} invalid=${invalid} errors=${errors}`)
    }
  }
  await Promise.all(Array.from({length: CONCURRENCY}, worker))
  console.log(`DONE total=${tasks.length} saved=${saved} skipped=${skipped} missing=${missing} invalid=${invalid} errors=${errors}`)
}

run().catch(e => { console.error(e); process.exit(1) })
