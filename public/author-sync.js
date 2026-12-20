import {validateBackup} from './backup-format.js'

export const baselineKey = 'leonida.author.v1'
export const deletedKey = 'leonida.deleted.v1'
export const pinsKey = 'leonida.points.v1'
export const iconsKey = 'leonida.icon-workshop.v1'
export const categoriesKey = 'leonida.category-icons.v1.reference'
const source = 'https://raw.githubusercontent.com/Rc2F6/RcInteractiveMap6/main/public/initial-map.json'

const validKey = id => typeof id === 'string' && id.length > 0 && id.length <= 512 &&
  !['__proto__', 'constructor', 'prototype'].includes(id)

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
  const savedDeleted = progress.get(deletedKey)
  const coordinate = n => Number.isFinite(n) && n >= 0 && n <= 1
  const image = src => typeof src === 'string' &&
    (/^\/reference-map\/(media|editor-icons)\//.test(src) || /^data:image\/png;base64,/.test(src)) && !src.includes('..')
  const validPoint = p => p && !Array.isArray(p) &&
    (p.x === undefined && p.y === undefined || coordinate(p.x) && coordinate(p.y)) &&
    (p.images === undefined || Array.isArray(p.images) && p.images.every(image)) &&
    Object.keys(p).every(validKey)
  if (data.map !== 'reference' || !data.markers.length ||
      !data.markers.every(m => validKey(m.key) && (m.deleted === true || validPoint(m.changes))) ||
      savedDeleted !== undefined && (!Array.isArray(savedDeleted) || !savedDeleted.every(validKey)) ||
      !Array.isArray(pins) || !pins.every(p => validPoint(p) && coordinate(p.x) && validKey(p.id) &&
        typeof p.name === 'string' && ['pin','character'].includes(p.kind)) ||
      !Array.isArray(categories) || !categories.every(row => Array.isArray(row) && validKey(row[0]) && validKey(row[1]?.key)) ||
      !icons || Array.isArray(icons) || !Object.entries(icons).every(([id,v]) =>
        validKey(id) && v && typeof v === 'object' && (v.src == null || image(v.src)))) {
    throw new Error('Invalid author records')
  }
  const deleted = [...new Set([
    ...data.markers.filter(m => m.deleted).map(m => m.key),
    ...(Array.isArray(savedDeleted) ? savedDeleted : []),
  ])].sort()
  return {markers:data.markers, pins, categories, icons, deleted}
}

const equal = (a,b) => JSON.stringify(a) === JSON.stringify(b)
const deletedOf = data => [
  ...(Array.isArray(data?.deleted) ? data.deleted : []),
  ...(Array.isArray(data?.markers) ? data.markers.filter(m => m.deleted).map(m => m.key) : []),
]

export function mergeAuthor(local, remote, previous) {
  let changed = 0, kept = 0
  const deleted = new Set([...deletedOf(local), ...deletedOf(remote), ...deletedOf(previous)])
  const result = new Map()
  for (const record of local.markers || []) {
    if (!record || !validKey(record.key)) continue
    result.set(record.key, deleted.has(record.key) ? {key:record.key, deleted:true} : record)
  }
  const old = new Map((previous?.markers || []).map(m => [m.key,m]))
  for (const record of remote.markers || []) {
    const id = record.key
    if (!validKey(id) || deleted.has(id)) continue
    const current = result.get(id)
    if (equal(current,record)) continue
    if (current) {
      // Never touch a marker that differs from the last synced author copy (or has no baseline).
      const original = old.get(id)
      if (!original || !equal(current,original)) {
        kept++
        continue
      }
    }
    if (record.deleted) {
      deleted.add(id)
      continue
    }
    result.set(id,record)
    changed++
  }
  // Deleted ids live in their own list and always win over marker copies and pins.
  for (const id of deleted) {
    const tombstone = {key:id, deleted:true}
    if (equal(result.get(id),tombstone)) continue
    result.set(id,tombstone)
    changed++
  }

  const pins = new Map((local.pins || []).map(p => [p.id,p]))
  const oldPins = new Map((previous?.pins || []).map(p => [p.id,p]))
  for (const id of deleted) pins.delete(id)
  for (const pin of remote.pins || []) {
    const id = pin.id
    if (!validKey(id)) continue
    if (deleted.has(id)) { pins.delete(id); continue }
    const current = pins.get(id)
    if (equal(current,pin)) continue
    if (current) {
      const original = oldPins.get(id)
      // Baseline proves the local pin is untouched; otherwise keep the local edit/move.
      if (original && equal(current,original)) {
        pins.set(id,pin)
        changed++
      } else kept++
      continue
    }
    if (oldPins.has(id)) {
      // It was present in the previous author copy and removed locally: do not download it again.
      kept++
      continue
    }
    pins.set(id,pin)
    changed++
  }

  function mergeItems(items, incoming, prior) {
    for (const [id,value] of incoming) {
      if (equal(items.get(id),value)) continue
      if ((items.has(id) || prior.has(id)) && !equal(items.get(id),prior.get(id))) continue
      items.set(id,value)
    }
    return items
  }
  const categories = mergeItems(new Map(local.categories),remote.categories,new Map(previous?.categories))
  const icons = mergeItems(new Map(Object.entries(local.workshop.icons)),Object.entries(remote.icons),
    new Map(Object.entries(previous?.icons || {})))
  return {markers:[...result.values()],pins:[...pins.values()],categories:[...categories],
    workshop:{...local.workshop,icons:Object.fromEntries(icons)},deleted:[...deleted].sort(),changed,kept}
}
