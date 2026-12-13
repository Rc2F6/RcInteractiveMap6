import {validateBackup} from './backup-format.js'

export const baselineKey = 'leonida.author.v1'
export const pinsKey = 'leonida.points.v1'
export const iconsKey = 'leonida.icon-workshop.v1'
export const categoriesKey = 'leonida.category-icons.v1.reference'
const source = 'https://raw.githubusercontent.com/Rc2F6/RcInteractiveMap6/main/public/initial-map.json'

export async function fetchAuthorMap() {
  const response = await fetch(source, {cache:'no-store', credentials:'omit', redirect:'error',
    signal:AbortSignal.timeout(30000)})
  if (!response.ok) throw new Error('Author map unavailable')
  const text = await response.text()
  if (text.length > 16 * 1024 * 1024) throw new Error('Author map too large')
  return authorData(JSON.parse(text))
}

// Only map records and their icon dependencies can cross the sync boundary.
export function authorData(data) {
  validateBackup(data)
  const progress = new Map(data.progress)
  const pins = progress.get(pinsKey)
  const icons = progress.get(iconsKey)?.icons
  const categories = progress.get(categoriesKey)
  const validKey = id => typeof id === 'string' && id.length > 0 && id.length <= 512 &&
    !['__proto__', 'constructor', 'prototype'].includes(id)
  const coordinate = n => Number.isFinite(n) && n >= 0 && n <= 1
  const image = src => typeof src === 'string' &&
    (/^\/reference-map\/(media|editor-icons)\//.test(src) || /^data:image\/png;base64,/.test(src)) && !src.includes('..')
  const validPoint = p => p && !Array.isArray(p) &&
    (p.x === undefined && p.y === undefined || coordinate(p.x) && coordinate(p.y)) &&
    (p.images === undefined || Array.isArray(p.images) && p.images.every(image)) &&
    Object.keys(p).every(validKey)
  if (data.map !== 'reference' || !data.markers.length ||
      !data.markers.every(m => validKey(m.key) && (m.deleted === true || validPoint(m.changes))) ||
      !Array.isArray(pins) || !pins.every(p => validPoint(p) && coordinate(p.x) && validKey(p.id) &&
        typeof p.name === 'string' && ['pin','character'].includes(p.kind)) ||
      !Array.isArray(categories) || !categories.every(row => Array.isArray(row) && validKey(row[0]) && validKey(row[1]?.key)) ||
      !icons || Array.isArray(icons) || !Object.entries(icons).every(([id,v]) =>
        validKey(id) && v && typeof v === 'object' && (v.src == null || image(v.src)))) {
    throw new Error('Invalid author records')
  }
  return {markers:data.markers, pins, categories, icons}
}

const equal = (a,b) => JSON.stringify(a) === JSON.stringify(b)
export function mergeAuthor(local, remote, previous) {
  let changed = 0, kept = 0
  const deleted = new Set(local.markers.filter(m => m.deleted).map(m => m.key))
  const result = new Map(local.markers.map(m => [m.key,m]))
  const old = new Map(previous?.markers.map(m => [m.key,m]))
  const pins = new Map(local.pins.map(p => [p.id,p]))
  const oldPins = new Map(previous?.pins.map(p => [p.id,p]))
  for (const record of remote.markers) {
    const id = record.key
    const current = result.get(id)
    if (equal(current,record)) continue
    if (deleted.has(id) || current && !equal(current,old.get(id)) ||
        record.deleted && pins.has(id) && !equal(pins.get(id),oldPins.get(id))) {
      kept++
      continue
    }
    if (record.deleted) deleted.add(id)
    result.set(id,record)
    changed++
  }
  for (const id of deleted) pins.delete(id)
  function mergeItems(items, incoming, prior, isPin = false) {
    for (const [id,value] of incoming) {
      if (equal(items.get(id),value)) continue
      if (isPin && deleted.has(id) || (items.has(id) || prior.has(id)) && !equal(items.get(id),prior.get(id))) {
        if (isPin) kept++
        continue
      }
      items.set(id,value)
      if (isPin) changed++
    }
    return items
  }
  mergeItems(pins,remote.pins.map(p => [p.id,p]),oldPins,true)
  const categories = mergeItems(new Map(local.categories),remote.categories,new Map(previous?.categories))
  const icons = mergeItems(new Map(Object.entries(local.workshop.icons)),Object.entries(remote.icons),
    new Map(Object.entries(previous?.icons || {})))
  return {markers:[...result.values()],pins:[...pins.values()],categories:[...categories],
    workshop:{...local.workshop,icons:Object.fromEntries(icons)},changed,kept}
}
