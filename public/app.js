import {viewPhoto} from './photo-viewer.js'
import {smartCutout} from './smart-cutout.js'
import {authorData, fetchAuthorMap, mergeAuthor, baselineKey, deletedKey, pinsKey, iconsKey, categoriesKey} from './author-sync.js'

function debugLog(msg, extra = null) {
  const entry = `[${new Date().toISOString()}] ${msg}` + (extra !== null ? ` | ${JSON.stringify(extra)}` : '')
  try { console.log('[MAP_DEBUG]', msg, extra ?? '') } catch {}
  try {
    fetch('./__client_log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ line: entry }),
      keepalive: true
    }).catch(() => {})
  } catch {}
}

window.addEventListener('error', (ev) => {
  debugLog('WINDOW_ERROR', { message: ev.message, filename: ev.filename, lineno: ev.lineno })
})
window.addEventListener('unhandledrejection', (ev) => {
  debugLog('UNHANDLED_REJECTION', { reason: String(ev.reason) })
})

import {loadReferenceMap} from './reference-map.js'
import {encodeBackup,decodeBackup,saveWebBackup,chooseWebBackup} from './backup-format.js'
import {createPalette} from './icon-studio.js'
import {initBackdrop} from './backdrop.js'
import {showIconWorkshop, sortedIcons} from './icon-workshop.js'

const get = id => document.getElementById(id)
const canvas = get('map')
const context = canvas.getContext('2d')
const popup = get('popup')
const androidApp = location.hostname === 'appassets.androidplatform.net'
const mobile = androidApp || (!window.atlas && (navigator.userAgentData?.mobile ||
  /Android|iPhone|iPod|iPad/i.test(navigator.userAgent) ||
  matchMedia('(pointer: coarse) and (max-width: 1100px), (max-width: 640px)').matches))
if (mobile) {
  document.documentElement.classList.toggle('android', androidApp)
  const style = document.createElement('link')
  style.rel = 'stylesheet'
  style.href = './mobile.css'
  document.head.append(style)
  get('atlas-sidebar').classList.add('is-collapsed')
}

const memoryStore = new Map()
let backupReady = false
let backupTimer
let backupBusy = false
let selectedMap = 'reference'
let filterKey
let lastFilter
function storageGet(key) {
  try { return memoryStore.get(key) ?? window.localStorage.getItem(key) } catch { return memoryStore.get(key) ?? null }
}
function storageSet(key, value) {
  memoryStore.set(key, value)
  try { window.localStorage.setItem(key, value) } catch {}
  if (backupReady && !key.startsWith('leonida.camera.')) scheduleBackup()
}

let image, reference, uiData, spriteImage
let heatmapsData = []
let activeHeatmap = null
let width = 2805, height = 3840, mapId = ''
let points = []
let completed = new Set()
let activeCategories = new Set()
let categoryIconOverrides = new Map()
let iconWorkshop = {icons: {}, hidden: [], groups: ['Мои иконки'], labels: {}}
let allCategories = []
let collapsedSections = new Set(['other-categories'])
let lastConsoles = []
let scanState = 'idle' // 'idle' | 'scanning' | 'found' | 'empty' | 'error'

let lang = storageGet('leonida.lang') === 'en' ? 'en' : 'ru'

const I18N = {
  ru: {
    tabLocations: 'Локации', tabCustom: 'Мои метки', tabPs5: 'PS5',
    subtitle: 'ИНТЕРАКТИВНАЯ КАРТА ЛЕОНИДЫ',
    searchPh: 'Поиск меток...', allMarkers: 'Все метки',
    show: 'ПОКАЗАТЬ', hide: 'СКРЫТЬ', reset: 'СБРОСИТЬ',
    found: 'Найдено:', total: 'Всего:', hideFound: 'Скрыть найденные',
    heatmaps: 'Тепловые карты',
    addPin: '＋ Метка', addPlayer: '◎ Персонаж',
    bgTitle: 'Подложка карты',
    savedTitle: 'Сохранённые точки',
    importMap: 'Загрузить подложку', refMap: 'Карта Леониды', defMap: 'Постер Rockstar',
    rpTitle: 'PS Remote Play и авто-трекинг',
    rpDesc: 'Войдите в PSN и введите 8-значный код из настроек PS5. Трекер запускается автоматически вместе с приложением и обновляет позицию игрока один раз при открытии карты в игре.',
    scanBtn: 'Найти PS5 в локальной сети',
    lanTitle: 'Консоли в локальной сети',
    scanIdle: 'Поиск не запускался.',
    scanScanning: 'Ищу PS5…',
    scanFound: 'Консоли в сети:',
    scanEmpty: 'PS5 не найдена в локальной сети.',
    scanError: 'Ошибка поиска. Повторите попытку.',
    standby: 'покой',
    online: 'включена',
    rpGuide: 'Инструкция PS Remote Play',
    launchRp: 'Запустить PS Remote Play',
    rpLaunched: 'PS Remote Play запущен. Войдите в PSN и введите код с экрана PS5.',
    rpNotFound: 'RemotePlay.exe не найден в стандартных папках — запустите его вручную.',
    trackerStart: 'Запустить авто-трекинг',
    trackerStop: 'Остановить авто-трекинг',
    trackerOff: 'Трекер выключен.',
    trackerAutoStarted: 'Трекер запущен автоматически — ждёт окно PS Remote Play...',
    trackerStopped: 'Трекер остановлен.',
    trackerExited: 'Трекер завершил работу.',
    trackerMissing: 'Не найден remote_play_tracker.py в папке проекта.',
    hintDefault: 'Выберите действие, затем кликните на карту.',
    movePin: 'Передвинуть', hintMove: 'Выберите новое место на карте. Esc — отменить перенос.',
    saveError: 'Не удалось сохранить изменения.', deleteError: 'Не удалось удалить метку.',
    hintPin: 'Кликните на карту, чтобы добавить метку.',
    hintPlayer: 'Кликните на карту, чтобы поставить персонажа.',
    resetFound: 'Сбросить найденные', filterCategory: 'Раздел фильтров', noCategory: 'Без раздела',
    changeCategoryIcon: 'Сменить иконки категории', otherCategories: 'Другие категории',
    markFound: 'Найдено', editPin: 'Редактировать', savePin: 'Сохранить', closeCard: 'Закрыть',
    iconSource: 'Источник иконок', allIcons: 'Все наборы', atlasIcons: 'Иконки атласа',
    chooseIcon: 'Выберите иконку метки', editMarker: 'Редактирование метки', pinImage: '+ Картинка',
    pinTitle: 'Заголовок метки', pinDescription: 'Информация о метке…',
    deletePin: 'Удалить метку', myPin: 'Моя метка', character: 'Персонаж',
    noExtraInfo: 'Дополнительных сведений для этой метки нет.',
  },
  en: {
    tabLocations: 'Locations', tabCustom: 'My Markers', tabPs5: 'PS5',
    subtitle: 'LEONIDA INTERACTIVE MAP',
    searchPh: 'Search markers...', allMarkers: 'All Markers',
    show: 'SHOW', hide: 'HIDE', reset: 'CLEAR',
    found: 'Found:', total: 'Total:', hideFound: 'Hide completed',
    heatmaps: 'Heatmaps',
    addPin: '＋ Marker', addPlayer: '◎ Player',
    bgTitle: 'Map Layer',
    savedTitle: 'Saved Points',
    importMap: 'Load custom map', refMap: 'Leonida Map', defMap: 'Rockstar Poster',
    rpTitle: 'PS Remote Play & Auto-Tracking',
    rpDesc: 'Sign in to PSN and enter the 8-digit code from your PS5 settings. The tracker starts automatically with the app and updates player position once each time the in-game map opens.',
    scanBtn: 'Find PS5 on local network',
    lanTitle: 'Consoles on Local Network',
    scanIdle: 'Scan has not run yet.',
    scanScanning: 'Scanning for PS5…',
    scanFound: 'Consoles found:',
    scanEmpty: 'No PS5 found on local network.',
    scanError: 'Scan failed. Please try again.',
    standby: 'standby',
    online: 'online',
    rpGuide: 'PS Remote Play Guide',
    launchRp: 'Launch PS Remote Play',
    rpLaunched: 'PS Remote Play launched. Sign in to PSN and enter the code from your PS5 screen.',
    rpNotFound: 'RemotePlay.exe was not found in default folders — launch it manually.',
    trackerStart: 'Start auto-tracking',
    trackerStop: 'Stop auto-tracking',
    trackerOff: 'Tracker is off.',
    trackerAutoStarted: 'Tracker started automatically — waiting for PS Remote Play window...',
    trackerStopped: 'Tracker stopped.',
    trackerExited: 'Tracker exited.',
    trackerMissing: 'remote_play_tracker.py not found in project folder.',
    hintDefault: 'Choose an action, then click on the map.',
    movePin: 'Move', hintMove: 'Choose a new position on the map. Esc cancels the move.',
    saveError: 'Could not save changes.', deleteError: 'Could not delete the marker.',
    hintPin: 'Click on the map to place a marker.',
    hintPlayer: 'Click on the map to set player position.',
    resetFound: 'Reset found markers', filterCategory: 'Filter category', noCategory: 'No category',
    changeCategoryIcon: 'Change category icons', otherCategories: 'Other categories',
    markFound: 'Found', editPin: 'Edit', savePin: 'Save', closeCard: 'Close',
    iconSource: 'Icon source', allIcons: 'All sets', atlasIcons: 'Atlas icons',
    chooseIcon: 'Choose a marker icon', editMarker: 'Edit marker', pinImage: '+ Image',
    pinTitle: 'Marker title', pinDescription: 'Marker description…',
    deletePin: 'Delete marker', myPin: 'Custom Marker', character: 'Player',
    noExtraInfo: 'No extra details available for this marker.',
  },
}

const t = key => I18N[lang][key]
const pName = p => (lang === 'en' && p.name_en) ? p.name_en : p.name
const uName = obj => (lang === 'en' && obj.name_en) ? obj.name_en : obj.name
function localizedCategory(slug, fallback = '') {
  if (iconWorkshop.labels?.[slug]) return iconWorkshop.labels[slug]
  if (!slug) return fallback
  const marker = points.find(point => point.filterGroup && point.filterCategory === slug) || filterMarkerTemplates()[slug]
  if (marker) return pName(marker) || t('myPin')
  for (const section of uiData?.sections || []) {
    for (const group of section.groups || []) {
      const item = (group.items || []).find(item => item.slug === slug)
      if (item) return uName(item)
    }
  }
  return uiData?.extraCategoryLabels?.[slug] ? uName(uiData.extraCategoryLabels[slug])
    : fallback || slug.replaceAll('_', ' ').replaceAll('-', ' ')
}
function localizedRegion(slug) {
  return uiData?.regionLabels?.[slug] ? uName(uiData.regionLabels[slug]) : String(slug).replaceAll('-', ' ')
}
const hmTitle = hm => (lang === 'en' && hm.title_en) ? hm.title_en : hm.title
const hmLabel = hm => (lang === 'en' && hm.label_en) ? hm.label_en : hm.label

function cleanDesc(raw) {
  if (!raw) return ''
  return raw
    .replace(/\s*\(Леонида-Кис\)/gi, '')
    .replace(/оконечности Леонида-Кис/gi, 'оконечности архипелага')
    .replace(/ в Леонида-Кис/gi, '')
    .replace(/(?:\*\*)?Леонида-Кис(?:\*\*)?/gi, '')
    .replace(/\*\*/g, '')
    .replace(/\s*-\s*Цикл состояний\s*/gi, '')
    .trim()
}

const pDesc = p => cleanDesc((lang === 'en' ? (p.desc_en ?? p.description_en) : (p.desc ?? p.description)) ?? '')

function localizeTrackerDetail(detail) {
  if (!detail) return trackerRunning ? t('trackerAutoStarted') : t('trackerOff')
  if (detail.includes('Не найден remote_play_tracker.py')) return t('trackerMissing')
  if (detail.includes('Трекер остановлен')) return t('trackerStopped')
  if (detail.includes('Трекер завершил работу')) return t('trackerExited')
  if (detail.includes('Трекер запущен автоматически')) return t('trackerAutoStarted')
  if (lang === 'en') {
    return detail
      .replace('Трекер запущен. Ожидание окна PS Remote Play...', 'Tracker started. Waiting for PS Remote Play window...')
      .replace('Трекер уже запущен.', 'Tracker is already running.')
  }
  return detail
}

let lastTrackerDetail = ''

const hmCanvas = document.createElement('canvas')
const hmCtx = hmCanvas.getContext('2d', {willReadFrequently: true})
const hmPalette = (() => {
  const c = document.createElement('canvas')
  c.width = 256; c.height = 1
  const g = c.getContext('2d')
  const grad = g.createLinearGradient(0, 0, 256, 0)
  grad.addColorStop(0.0, 'rgba(0,0,255,0)')
  grad.addColorStop(0.2, 'rgba(0,110,255,0.65)')
  grad.addColorStop(0.45, 'rgba(0,255,190,0.78)')
  grad.addColorStop(0.7, 'rgba(255,235,0,0.88)')
  grad.addColorStop(1.0, 'rgba(255,30,0,0.95)')
  g.fillStyle = grad
  g.fillRect(0, 0, 256, 1)
  return g.getImageData(0, 0, 256, 1).data
})()

function drawHeatmap(ctx) {
  if (!activeHeatmap?.points?.length) return
  const w = canvas.clientWidth, h = canvas.clientHeight
  if (!w || !h) return
  if (hmCanvas.width !== w || hmCanvas.height !== h) {
    hmCanvas.width = w; hmCanvas.height = h
  }
  hmCtx.clearRect(0, 0, w, h)
  const r = Math.max(12, Math.min(34, 16 * Math.sqrt(scale)))
  for (const [px, py] of activeHeatmap.points) {
    const x = left + px * width * scale
    const y = top + py * height * scale
    if (x < -r || y < -r || x > w + r || y > h + r) continue
    const grad = hmCtx.createRadialGradient(x, y, 0, x, y, r)
    grad.addColorStop(0, 'rgba(0,0,0,0.28)')
    grad.addColorStop(1, 'rgba(0,0,0,0)')
    hmCtx.fillStyle = grad
    hmCtx.fillRect(x - r, y - r, r * 2, r * 2)
  }
  const img = hmCtx.getImageData(0, 0, w, h)
  const d = img.data
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3]
    if (a > 0) {
      const idx = a * 4
      d[i] = hmPalette[idx]
      d[i + 1] = hmPalette[idx + 1]
      d[i + 2] = hmPalette[idx + 2]
      d[i + 3] = hmPalette[idx + 3]
    }
  }
  hmCtx.putImageData(img, 0, 0)
  ctx.drawImage(hmCanvas, 0, 0)
}

const landmarks = [
  ['Vice City', .65, .52], ['Vice Beach', .85, .49],
  ['Port Gellhorn', .29, .36], ['Leonida Keys', .29, .86],
  ['Grassrivers', .44, .67], ['Ambrosia', .52, .27],
].map(([name, x, y]) => ({name, name_en: name, x, y, kind: 'landmark', category: 'landmark'}))

document.querySelectorAll('.tab').forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll('.tab').forEach(b => b.classList.remove('active'))
    document.querySelectorAll('.tab-panel').forEach(p => { p.hidden = true })
    btn.classList.add('active')
    const panel = get('tab-' + btn.dataset.tab)
    if (panel) panel.hidden = false
  }
})

function storageKey() { return mapId ? 'leonida.points.v1.' + mapId : 'leonida.points.v1' }
function completedKey() { return 'leonida.completed.v1.' + (mapId || 'rockstar') }
function pointKey(p) { return p.id ?? `${p.kind}:${p.category ?? ''}:${p.name_en || p.name}:${p.x.toFixed(5)}:${p.y.toFixed(5)}` }

let deletedMarkers = new Set()

function deletedList(value) {
  let list = value
  if (typeof value === 'string') {
    try { list = JSON.parse(value) } catch { list = [] }
  }
  return Array.isArray(list) ? list.filter(id => typeof id === 'string' && id.length > 0) : []
}

function uniquePoints(list) {
  const seen = new Set()
  return list.filter(point => {
    const key = pointKey(point)
    if (seen.has(key) || deletedMarkers.has(key)) return false
    seen.add(key)
    return true
  })
}

const filterCategoryAliases = new Map([
  ['atm', 'atms'], ['gym', 'gyms'], ['ammu_nation', 'ammu_nations'],
  ['bank', 'banks'], ['towable_atm', 'atms_towable'],
  ['under_the_bridge', 'under_the_bridges'],
])
const filterSlugs = new Set()

function canonicalFilterCategory(category) {
  if (!category || filterSlugs.has(category)) return category
  const alias = filterCategoryAliases.get(category)
  if (alias && filterSlugs.has(alias)) return alias
  for (const candidate of [category + 's', category + 'es']) {
    if (filterSlugs.has(candidate)) return candidate
  }
  return category
}

function filterCategoryOf(point) {
  const category = point.kind === 'pin' || point.kind === 'character' ? point.filterCategory : point.category
  return canonicalFilterCategory(category)
}

function markerIconKey(point) {
  const override = categoryIconOverrides.get(filterCategoryOf(point))
  if (override && (!point.icon_key || override.at >= (point.iconEditedAt || 0))) return override.key
  return point.icon_key || point.category
}

async function loadCategoryIcons() {
  const key = 'leonida.category-icons.v1.' + selectedMap
  let saved
  try { saved = JSON.parse(storageGet(key)) } catch {}
  try { saved = await mapDatabase('progress', 'readonly', store => store.get(key)) ?? saved } catch {}
  categoryIconOverrides = new Map()
  for (const row of Array.isArray(saved) ? saved : []) {
    if (!Array.isArray(row) || typeof row[0] !== 'string' || typeof row[1]?.key !== 'string') continue
    const category = canonicalFilterCategory(row[0])
    const override = row[1]
    if ((categoryIconOverrides.get(category)?.at || 0) <= (override.at || 0)) {
      categoryIconOverrides.set(category, override)
    }
  }
}

function currentPlaces() {
  return (reference?.points ?? (mapId ? [] : landmarks)).filter(point => !deletedMarkers.has(pointKey(point)))
}

async function mapDatabase(storeName, mode, operation) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open('leonida-marker-edits', 2)
    request.onupgradeneeded = () => {
      const storage = request.result
      if (!storage.objectStoreNames.contains('markers')) storage.createObjectStore('markers', {keyPath: 'key'})
      if (!storage.objectStoreNames.contains('progress')) storage.createObjectStore('progress')
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(storeName, mode)
      const request = operation(Array.isArray(storeName) ? transaction : transaction.objectStore(storeName))
      transaction.oncomplete = () => resolve(request?.result)
      transaction.onabort = () => reject(transaction.error)
    })
  } finally {
    db.close()
  }
}

function markerEdits(record) {
  return mapDatabase('markers', record ? 'readwrite' : 'readonly',
    store => {
      if (!record) return store.getAll()
      if (record.deleted) return store.put(record)
      // A stale editor in another tab must not overwrite a deletion.
      store.get(record.key).onsuccess = event => {
        if (event.target.result?.deleted) store.transaction.abort()
        else store.put(record)
      }
    }).then(result => {
    if (record) scheduleBackup()
    return result
  })
}

const hideFoundKey = 'leonida.hide-found.v1'

function saveProgress(key, value) {
  const serialized = JSON.stringify(value)
  storageSet(key, serialized)
  return mapDatabase('progress', 'readwrite', store => store.put(value, key))
    .then(() => true)
    .catch(error => {
      debugLog('PROGRESS_SAVE_ERROR', {key, message: String(error)})
      try { return window.localStorage.getItem(key) === serialized } catch { return false }
    })
}

async function loadProgress() {
  const key = completedKey()
  let saved = []
  let hideFound = false
  try { saved = JSON.parse(storageGet(key)) } catch {}
  try { hideFound = JSON.parse(storageGet(hideFoundKey)) === true } catch {}

  try {
    const [savedMarkers, savedFilter] = await Promise.all([
      mapDatabase('progress', 'readonly', store => store.get(key)),
      mapDatabase('progress', 'readonly', store => store.get(hideFoundKey)),
    ])
    if (Array.isArray(savedMarkers)) saved = savedMarkers
    if (typeof savedFilter === 'boolean') hideFound = savedFilter
  } catch (error) {
    debugLog('PROGRESS_LOAD_ERROR', {message: String(error)})
  }
  completed = new Set(Array.isArray(saved) ? saved : [])
  get('hide-completed').checked = hideFound
}

function scheduleBackup() {
  if (!backupReady || backupBusy) return
  clearTimeout(backupTimer)
  backupTimer = setTimeout(() => void saveAutomaticBackup(), 2200)
}

async function buildBackup() {
  flushCamera()
  await pendingPinWrite
  const local = new Map(memoryStore)
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (key?.startsWith('leonida.') && !local.has(key)) local.set(key, localStorage.getItem(key))
    }
  } catch {}
  const [progress, markers] = await Promise.all([
    mapDatabase('progress', 'readonly', store => {
      const keys = store.getAllKeys()
      const values = store.getAll()
      return {get result() { return keys.result.map((key, i) => [key, values.result[i]]) }}
    }),
    markerEdits(),
  ])
  return encodeBackup({version:1,map:selectedMap,local:[...local],progress,markers})
}

async function saveAutomaticBackup() {
  if (!backupReady || backupBusy || !window.atlas?.saveBackup) return
  try {
    await window.atlas.saveBackup(await buildBackup())
  } catch (error) {
    debugLog('BACKUP_SAVE_ERROR', {message: String(error)})
    get('backup-status').textContent = backupError(error)
  }
}

async function applyBackup(snapshot, replace = false) {
  const data = decodeBackup(snapshot)
  await mapDatabase(['markers', 'progress'], 'readwrite', transaction => {
    const markers = transaction.objectStore('markers')
    const progress = transaction.objectStore('progress')
    if (replace) {
      // Read before clearing, then enqueue deletions after imported records.
      markers.getAll().onsuccess = event => {
        const removed = event.target.result.filter(row => row.deleted)
        const merged = new Map(data.markers.map(row => [row.key, row]))
        for (const row of removed) {
          merged.set(row.key, row)
          markers.put(row)
        }
        data.markers = [...merged.values()]
      }
      markers.clear()
      progress.clear()
    }
    for (const record of data.markers) {
      if (replace) markers.put(record)
      else markers.getKey(record.key).onsuccess = event => {
        if (event.target.result === undefined) markers.put(record)
      }
    }
    for (const [key, value] of data.progress) {
      if (replace) progress.put(value, key)
      else if (storageGet(key) === null) progress.getKey(key).onsuccess = event => {
        if (event.target.result === undefined) progress.put(value, key)
      }
    }
  })
  if (replace) {
    memoryStore.clear()
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i)
        if (key?.startsWith('leonida.')) localStorage.removeItem(key)
      }
    } catch {}
  }
  for (const [key, value] of data.local) {
    if (replace || storageGet(key) === null) storageSet(key, value)
  }
  return data.markers
}

function backupError(error) {
  const ru = lang === 'ru'
  if (/128 MB/.test(error.message)) return ru ? 'Резервная копия превышает 128 МБ.' : 'Backup exceeds 128 MB.'
  if (/Desktop assets/.test(error.message)) return ru ? 'Откройте эту копию с приложенными файлами в версии для Windows.' : 'Open this backup with attachments in the Windows app.'
  if (/Invalid |JSON/.test(error.message) || error instanceof SyntaxError) return ru ? 'Неверный формат резервной копии.' : 'Invalid backup format.'
  if (/ENOSPC/.test(error.message)) return ru ? 'Недостаточно места на диске.' : 'Not enough disk space.'
  if (/EACCES|EPERM/.test(error.message)) return ru ? 'Нет доступа к файлу. Выберите другую папку.' : 'Access denied. Choose another folder.'
  return backupText().error
}

function backupText() {
  return lang === 'en' ? {
    settings: 'Settings', save: 'Save', load: 'Load', saved: 'Backup saved.',
    error: 'Could not save or load the backup.',
    hint: 'The atlas saves automatically every 10 minutes. You can also save or load a separate file.',
    collapse: 'Hide menu', expand: 'Show menu',
  } : {
    settings: 'Настройки', save: 'Сохранить', load: 'Загрузить', saved: 'Резервная копия сохранена.',
    error: 'Не удалось сохранить или загрузить резервную копию.',
    hint: 'Атлас сохраняется автоматически каждые 10 минут. Можно также сохранить или загрузить отдельный файл.',
    collapse: 'Свернуть меню', expand: 'Развернуть меню',
  }
}

function updateSidebar(collapsed) {
  const sidebar = get('atlas-sidebar')
  const button = get('sidebar-toggle')
  sidebar.classList.toggle('is-collapsed', collapsed)
  sidebar.inert = collapsed
  if (mobile && collapsed) {
    if (sidebar.contains(document.activeElement)) document.activeElement.blur()
    button.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 6h16M4 12h16M4 18h16"/></svg>'
    button.setAttribute('aria-expanded', 'false')
    button.setAttribute('aria-label', backupText().expand)
    return
  }
  button.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${collapsed ? 'm9 6 6 6-6 6' : 'm15 6-6 6 6 6'}"/></svg>`
  button.setAttribute('aria-expanded', String(!collapsed))
  button.setAttribute('aria-label', collapsed ? backupText().expand : backupText().collapse)
}

function initAppearance() {
  initBackdrop(mapDatabase, storageGet, storageSet)
  const choices = [
    ['pink', 'Розовая', 'Pink', 332], ['violet', 'Фиолетовая', 'Violet', 264],
    ['blue', 'Синяя', 'Blue', 211], ['teal', 'Бирюзовая', 'Teal', 174],
    ['green', 'Зелёная', 'Green', 138], ['amber', 'Янтарная', 'Amber', 33],
  ]
  const list = get('theme-colors')
  const toggle = get('theme-toggle')
  const theme = get('theme-editor'), color = get('color-editor'), custom = get('custom-tone')
  for (const dialog of [theme,color,custom]) dialog.querySelector('header button').onclick = () => dialog.close()
  theme.append(toggle,get('backdrop-open'))
  color.append(list,get('brightness'))
  list.hidden = false
  get('theme-editor-open').onclick = () => theme.showModal()
  const palette = createPalette(custom.querySelector('.is-palette'))
  const extra = document.createElement('button')
  extra.dataset.theme = 'custom'
  extra.setAttribute('aria-label','Свой цвет')
  extra.title = 'Свой цвет'
  extra.onclick = () => custom.showModal()
  palette.set(storageGet('leonida.custom-tone') || '#e184b1')
  function select(id) {
    const hex = storageGet('leonida.custom-tone') || '#e184b1'
    palette.set(hex)
    extra.style.setProperty('--swatch',id==='custom'?hex:'conic-gradient(#fc658a,#ffdc72,#6de3b7,#80adff,#c780fa,#fc658a)')
    const root = document.documentElement
    root.style.setProperty('--custom-tone',hex)
    const choice = choices.find(item => item[0] === id) || choices[0]
    if (id === 'custom') {
      root.dataset.theme = id
      root.style.setProperty('--theme-hue',custom.querySelector('.is-hue').value)
      for (const button of list.children) button.setAttribute('aria-pressed',String(button === extra))
      return
    }
    document.documentElement.dataset.theme = choice[0]
    document.documentElement.style.setProperty('--theme-hue', choice[3])
    for (const button of list.children) button.setAttribute('aria-pressed', String(button.dataset.theme === choice[0]))
  }
  for (const [id, ru, en, hue] of choices) {
    const button = document.createElement('button')
    button.type = 'button'
    button.dataset.theme = id
    button.style.setProperty('--swatch', 'hsl(' + hue + ' 78% 72%)')
    button.title = lang === 'ru' ? ru : en
    button.setAttribute('aria-label', button.title)
    button.onclick = () => {
      select(id)
      storageSet('leonida.theme', id)
    }
    list.append(button)
  }
  list.append(extra)
  get('apply-tone').onclick = () => {
    storageSet('leonida.custom-tone',palette.value)
    storageSet('leonida.theme','custom')
    select('custom')
    custom.close()
  }
  select(storageGet('leonida.theme'))
  toggle.onclick = () => {
    color.showModal()
    toggle.setAttribute('aria-expanded','true')
  }
  color.onclose = () => toggle.setAttribute('aria-expanded','false')
}

async function synchronizeAuthor() {
  const remote = await fetchAuthorMap()
  await pendingPinWrite
  let merged
  await mapDatabase(['markers','progress'], 'readwrite', tx => {
    const store = tx.objectStore('markers')
    const progress = tx.objectStore('progress')
    const markers = store.getAll()
    const pins = progress.get(pinsKey)
    const icons = progress.get(iconsKey)
    const categories = progress.get(categoriesKey)
    const savedDeleted = progress.get(deletedKey)
    const prior = progress.get(baselineKey)
    const fallback = (key, value) => {
      try { return JSON.parse(storageGet(key)) ?? value } catch { return value }
    }
    prior.onsuccess = () => {
      const localDeleted = [...new Set([
        ...deletedList(savedDeleted.result),
        ...deletedList(storageGet(deletedKey)),
        ...markers.result.filter(record => record.deleted).map(record => record.key),
      ])]
      const local = {markers:markers.result, pins:pins.result ?? fallback(pinsKey, []),
        workshop:icons.result ?? iconWorkshop, categories:categories.result ?? fallback(categoriesKey, []),
        deleted:localDeleted}
      merged = mergeAuthor(local,remote,prior.result)
      const current = new Map(local.markers.map(m => [m.key,m]))
      for (const row of merged.markers) if (current.get(row.key) !== row) store.put(row)
      progress.put(merged.pins,pinsKey)
      progress.put(merged.workshop,iconsKey)
      progress.put(merged.categories,categoriesKey)
      progress.put(merged.deleted,deletedKey)
      progress.put(remote,baselineKey)
    }
  })
  for (const [key,value] of [[pinsKey,merged.pins],[iconsKey,merged.workshop],
    [categoriesKey,merged.categories],[deletedKey,merged.deleted]]) {
    storageSet(key,JSON.stringify(value))
  }
  return merged
}

function initUpdateUI() {
  const dialog = get('updates-dialog')
  const sync = get('sync-author')
  const message = get('sync-result')
  const close = get('updates-close')
  const check = get('check-update')
  get('updates-open').onclick = () => dialog.showModal()
  close.onclick = () => dialog.close()
  dialog.oncancel = e => { if (close.disabled) e.preventDefault() }
  sync.onclick = async () => {
    if (backupBusy || !backupReady) return
    const ru = lang === 'ru'
    sync.disabled = check.disabled = close.disabled = true
    message.hidden = false
    message.textContent = ru ? 'Загружаем метки с GitHub…' : 'Loading markers from GitHub…'
    let committed = false
    try {
      const {changed,kept} = await synchronizeAuthor()
      committed = true
      cpIconCache.clear()
      await loadMap(selectedMap)
      await saveAutomaticBackup()
      message.textContent = ru
        ? 'Синхронизация завершена. Изменено меток — ' + changed + '. Сохранено местных правок и удалений — ' + kept + '.'
        : 'Sync complete. Markers changed: ' + changed + '. Local overrides kept: ' + kept + '.'
    } catch (error) {
      debugLog('AUTHOR_SYNC_ERROR',{message:String(error)})
      message.textContent = committed
        ? (ru ? 'Метки сохранены. Откройте карту заново.' : 'Markers saved. Reopen the map.')
        : (ru ? 'Не удалось получить или сохранить метки. Проверьте подключение и повторите.' : 'Could not load or save markers. Check your connection and try again.')
    } finally {
      sync.disabled = check.disabled = close.disabled = false
    }
  }
  const status = get('update-status')
  get('installed-version').textContent = 'v' + document.querySelector('meta[name="atlas-version"]').content
  const display = () => {
    get('program-result').textContent = get('installed-version').textContent + (status.hidden ? '' : ' · ' + status.textContent)
  }
  new MutationObserver(display).observe(status,{childList:true,attributes:true})
  display()
  check.onclick = async () => {
    sync.disabled = check.disabled = true
    status.hidden = false
    status.textContent = lang === 'ru' ? 'Проверка обновлений…' : 'Checking for updates…'
    try {
      if (window.atlas?.checkUpdates) {
        await window.atlas.checkUpdates()
        status.textContent = await window.atlas.updateStatus()
      } else {
        const response = await fetch('./', {cache:'no-store'})
        if (!response.ok) throw new Error()
        const version = page => page.querySelector('meta[name="atlas-version"]')?.content
        const latest = version(new DOMParser().parseFromString(await response.text(), 'text/html'))
        if (!latest) throw new Error()
        status.textContent = latest === version(document)
          ? (lang === 'ru' ? 'Установлена последняя версия' : 'Up to date')
          : (lang === 'ru' ? 'Обновите страницу для перехода на ' : 'Reload to use ') + latest
      }
    } catch {
      status.textContent = lang === 'ru' ? 'Не удалось проверить обновления.' : 'Update check failed.'
    } finally { sync.disabled = check.disabled = false }
  }
  if (window.atlas?.updateStatus) {
    const refreshUpdate = async () => {
      if (get('tab-settings').hidden) return
      try {
        status.textContent = await window.atlas.updateStatus()
        status.hidden = false
      } catch { status.hidden = true }
    }
    get('settings-tab').addEventListener('click', () => queueMicrotask(refreshUpdate))
    setInterval(refreshUpdate, 2000)
  }
}

function initBackupUI() {
  initAppearance()
  initUpdateUI()
  const save = get('backup-save')
  const load = get('backup-load')
  const status = get('backup-status')
  const run = async operation => {
    if (backupBusy) return
    backupBusy = true
    save.disabled = load.disabled = true
    status.textContent = ''
    try { await operation() } catch (error) {
      if (error.name === 'AbortError') return
      status.textContent = backupError(error)
      debugLog('BACKUP_OPERATION_ERROR', {message: String(error)})
    } finally {
      backupBusy = false
      save.disabled = load.disabled = false
    }
  }
  save.onclick = () => run(async () => {
    const saved = window.atlas?.saveBackup
      ? await window.atlas.saveBackup(await buildBackup(), true)
      : await saveWebBackup(buildBackup)
    if (saved) status.textContent = backupText().saved
  })
  load.onclick = () => run(async () => {
    const desktop = !!window.atlas?.chooseBackup
    const data = desktop ? await window.atlas.chooseBackup() : await chooseWebBackup()
    if (!data) return
    if (desktop) {
      await window.atlas.saveBackup(await buildBackup(), 'before-import')
      await window.atlas.restoreBackupAssets(data)
    } else if (!confirm(lang === 'ru' ? 'Заменить текущие данные карты данными из файла?' : 'Replace the current map data with this backup?')) return
    clearTimeout(cameraSaveTimer)
    cameraKey = undefined
    data.markers = await applyBackup(data, true)
    storageSet('leonida.selected-map', data.map)
    storageSet('leonida.backup-imported', '1')
    if (desktop) await window.atlas.rememberMap(data.map)
    if (desktop) await window.atlas.saveBackup({...data, local: [...data.local.filter(([key]) => key !== 'leonida.backup-imported'),
      ['leonida.backup-imported', '1']]})
    backupReady = false
    cameraKey = undefined
    window.location.reload()
  })
  get('sidebar-toggle').onclick = () => {
    const collapsed = !get('atlas-sidebar').inert
    updateSidebar(collapsed)
    storageSet('leonida.sidebar-collapsed', collapsed ? '1' : '0')
  }
}

const ASSET_BASE = new URL('.', document.baseURI).href
function resolveAsset(url) {
  if (typeof url !== 'string' || !url) return url
  if (/^(?:https?:|data:|blob:|leonida:)/i.test(url)) return url
  return new URL(url.replace(/^\//, ''), ASSET_BASE).href
}
function markerImageSrc(src) {
  if (typeof src !== 'string' || !src) return src
  if (/^(?:https?:|data:image\/|blob:|leonida:)/i.test(src)) return src
  if (/^[a-f0-9]{14}\.jpg$/i.test(src)) return resolveAsset('reference-map/gazeta-media/'+src)
  let p = src.replace(/^\//, '')
  if (!/^(reference-map\/|images\/)/.test(p)) p = 'reference-map/media/' + p
  return resolveAsset(p)
}

function categoryColor(category = '') {
  let hash = 0
  for (let i = 0; i < category.length; i++) hash = (hash * 31 + category.charCodeAt(i)) >>> 0
  return `hsl(${hash % 360}, 85%, 66%)`
}

function loadPoints() {
  try {
    const saved = JSON.parse(storageGet(storageKey()))
    if (!Array.isArray(saved)) return []
    return saved.filter(p => p && typeof p.name === 'string' && typeof p.id === 'string'
      && ['character', 'pin'].includes(p.kind)
      && [p.x, p.y].every(v => Number.isFinite(v) && v >= 0 && v <= 1))
  } catch { return [] }
}

function saveCompleted() {
  return saveProgress(completedKey(), [...completed])
}

async function deleteMarker(point) {
  const key = pointKey(point)
  await markerEdits({key, deleted: true})
  if (point.filterGroup) rememberFilterMarker(point)
  deletedMarkers.add(key)
  try { await saveProgress(deletedKey, [...deletedMarkers].sort()) } catch {}
  const personal = points.includes(point)
  if (personal) points = points.filter(other => other !== point)
  if (completed.delete(key)) void saveCompleted()
  if (hoveredPoint === point) hoveredPoint = null
  if (activePoint === point) openPopup(null)
  renderCategories()
  updateVisible()
  if (personal) await persistCustomPinsForever()
}

const referenceMaxScale = 128
let mode, scale, left, top, drag
let visible = []
let hoveredPoint = null
let activePoint = null
let pinEditor = null
let iconPickerEl = null
let pendingPinWrite = Promise.resolve()
let trackerRunning = false

function screenPos(p) {
  return {x: left + p.x * width * scale, y: top + p.y * height * scale}
}

function updatePopupPosition() {
  if (pinEditor || iconPickerEl) return
  if (!activePoint) { popup.hidden = true; return }
  const {x, y} = screenPos(activePoint)
  if (x < -40 || y < -40 || x > canvas.clientWidth + 40 || y > canvas.clientHeight + 40) {
    popup.hidden = true
    return
  }
  popup.hidden = false
  placeCard(popup, x, y)
}

function openPopup(point) {
  closeIconPicker()
  pinEditor = null
  popup.classList.remove('pin-editor')
  activePoint = point
  if (!point) { popup.hidden = true; draw(); return }

  const key = pointKey(point)
  const isDone = completed.has(key)
  const pointCategory = filterCategoryOf(point)
  let catLabel = localizedCategory(pointCategory) || (point.kind === 'character' ? t('character') : t('myPin'))
  for (const section of uiData?.sections || []) {
    for (const group of section.groups || []) {
      const item = (group.items || []).find(item => item.slug === pointCategory)
      if (item) catLabel = `${filterHeadingName(section, group)} · ${localizedCategory(item.slug)}`
    }
  }

  const dest = filterLayout().assigned.get(pointCategory)
  if (dest) catLabel = filterHeadingName(dest.section,dest.group) + ' · ' + localizedCategory(pointCategory)
  popup.replaceChildren()

  // Шапка с картинкой-подсказкой / иконкой категории, заголовком и кнопкой закрытия
  const heroWrap = document.createElement('div')
  heroWrap.className = 'popup-hero'
  const images = (Array.isArray(point.images) ? point.images : []).filter(src => typeof src === 'string' && src)
    .map(markerImageSrc)

  if (images.length) {
    const heroLink = document.createElement('a')
    heroLink.target = '_blank'
    heroLink.rel = 'noopener noreferrer'
    heroLink.title = lang === 'en' ? 'Open location image' : 'Открыть фото места'
    const heroImg = document.createElement('img')
    heroImg.className = 'popup-img'
    heroImg.alt = pName(point)
    let index = 0
    const showImage = () => {
      const src = images[index++]
      if (!src) { heroWrap.hidden = true; return }
      heroLink.href = src
      heroImg.src = src
    }
    heroImg.onerror = showImage
    heroLink.onclick = event => {
      event.preventDefault()
      viewPhoto(images, images[index-1], heroImg.alt, lang === 'en')
    }
    heroLink.append(heroImg)
    heroWrap.append(heroLink)
    showImage()
  } else {
    heroWrap.hidden = true
  }

  const head = document.createElement('div')
  head.className = 'popup-head'

  const titleRow = document.createElement('div')
  titleRow.className = 'popup-title-row'
  const iconImg = getCollectpinIconImg(markerIconKey(point))
  if (point.kind === 'pin' || point.icon_key || categoryIconOverrides.has(pointCategory)) {
    titleRow.append(renderIconSwatch(pinIcon(point), 24))
  } else if (iconImg) {
    const badgeIcon = document.createElement('img')
    badgeIcon.className = 'popup-header-icon'
    badgeIcon.src = iconImg.src
    badgeIcon.alt = ''
    titleRow.append(badgeIcon)
  }
  const title = document.createElement('div')
  title.className = 'popup-title'
  title.textContent = pName(point)
  titleRow.append(title)

  const closeBtn = document.createElement('button')
  closeBtn.className = 'popup-close'
  closeBtn.type = 'button'
  closeBtn.textContent = '×'
  closeBtn.setAttribute('aria-label', t('closeCard'))
  closeBtn.onclick = () => openPopup(null)
  head.append(titleRow, closeBtn)

  const metaBar = document.createElement('div')
  metaBar.className = 'popup-meta-bar'
  const cat = document.createElement(pointCategory ? 'button' : 'span')
  cat.className = 'popup-cat-pill'
  if (pointCategory) {
    cat.type = 'button'
    cat.onclick = () => revealFilterCategory(pointCategory)
  }
  cat.textContent = catLabel
  metaBar.append(cat)

  if (point.region && !/^(leonida[-_ ]keys|леонида[- ]кис)$/i.test(point.region)) {
    const regEl = document.createElement('span')
    regEl.className = 'popup-region-pill'
    regEl.textContent = localizedRegion(point.region)
    metaBar.append(regEl)
  }

  const frag = [heroWrap, head, metaBar]

  const descriptionText = pDesc(point)
  if (descriptionText) {
    const desc = document.createElement('p')
    desc.className = 'popup-desc'
    desc.textContent = descriptionText
    frag.push(desc)
  }

  if (Array.isArray(point.subitems) && point.subitems.length > 0) {
    const subKeyPrefix = `leonida.subdone.${key}.`
    const getSubDone = (s, i) => storageGet(subKeyPrefix + (s.id || i)) === '1'
    const setSubDone = (s, i, val) => storageSet(subKeyPrefix + (s.id || i), val ? '1' : '0')

    const counterEl = document.createElement('div')
    counterEl.className = 'popup-subcounter'
    const updateCounter = () => {
      const doneCnt = point.subitems.filter((s, i) => getSubDone(s, i)).length
      counterEl.textContent = `${doneCnt} / ${point.subitems.length}`
    }
    updateCounter()
    frag.push(counterEl)

    const listEl = document.createElement('div')
    listEl.className = 'popup-subitems'

    point.subitems.forEach((s, idx) => {
      const row = document.createElement('div')
      row.className = 'popup-subitem'

      const lbl = document.createElement('label')
      lbl.className = 'popup-subitem-check'
      const cb = document.createElement('input')
      cb.type = 'checkbox'
      cb.checked = getSubDone(s, idx)
      cb.onchange = () => {
        setSubDone(s, idx, cb.checked)
        updateCounter()
      }
      const spanTitle = document.createElement('span')
      spanTitle.textContent = (lang === 'en' ? s.title_en || s.title : s.title) || ''
      lbl.append(cb, spanTitle)
      row.append(lbl)

      const subDescText = (lang === 'en' ? (s.description_en || s.description) : (s.description || s.description_en)) || ''
      if (subDescText) {
        const pDesc = document.createElement('p')
        pDesc.className = 'popup-subitem-desc'
        pDesc.textContent = subDescText
        row.append(pDesc)
      }

      const linkHref = s.localImage || s.linkUrl || ''
      if (linkHref) {
        const a = document.createElement('a')
        a.className = 'popup-subitem-link'
        a.href = linkHref
        a.target = '_blank'
        a.rel = 'noopener noreferrer'
        a.textContent = lang === 'en' ? (s.linkLabelEn || 'In-game screenshot ↗') : (s.linkLabelRu || 'Кадр из игры ↗')
        row.append(a)
      }

      listEl.append(row)
    })

    frag.push(listEl)
  }

  const actions = document.createElement('div')
  actions.className = 'popup-actions'

  const edit = document.createElement('button')
  edit.type = 'button'
  edit.textContent = t('editPin')
  edit.onclick = () => startPinEditor(point)
  actions.append(edit)

  const foundLabel = document.createElement('label')
  foundLabel.className = 'popup-found'
  const foundCheck = document.createElement('input')
  foundCheck.type = 'checkbox'
  foundCheck.checked = isDone
  foundCheck.onchange = () => {
    if (foundCheck.checked) completed.add(key)
    else completed.delete(key)
    void saveCompleted()
    updateVisible()
    if (get('hide-completed').checked && foundCheck.checked) openPopup(null)
  }
  foundLabel.append(t('markFound'), foundCheck)
  actions.append(foundLabel)

  frag.push(actions)
  popup.append(...frag)

  updatePopupPosition()
  draw()
}

const cpIconCache = new Map()
const ICON_SYNONYMS = {
  random_events: ['random_event', 'collectpin_random-event', 'events', 'event', 'activity', 'activities', 'side_missions', 'strangers_and_freaks'],
  random_event: ['random_events', 'collectpin_random-event', 'events', 'event'],
  yellow_loot_box: ['loot_boxes', 'collectpin_yellow-loot-box', 'stash', 'stashes', 'collect'],
  loot_boxes: ['yellow_loot_box', 'collectpin_yellow-loot-box', 'stash', 'collect'],
  bar: ['bars', 'nightclubs', 'drinks', 'food_and_drink', 'cafes_and_takeout'],
  cafes_and_takeout: ['fast_food', 'food_and_drink', 'restaurants', 'bars'],
  kiosk: ['convenience_store', 'shops', 'stores', 'vending'],
  safe: ['safes', 'collectpin_safe', 'lockboxes'],
  safes: ['safe', 'collectpin_safe'],
  vehicle_spawn: ['vehicles', 'vehicle', 'cars', 'garage', 'garages'],
  weapon_spawn: ['weapons', 'weapon', 'ammu_nations', 'ammu_nation'],
  atms_towable: ['atms', 'atm', 'towable'],
  bus_stop: ['bus_stops', 'transport', 'public_transport'],
}

function resolveCategoryIconMeta(cat, exact = false) {
  if (!cat || !uiData) return { meta: null, src: '', sprite: null }
  const raw = String(cat).trim().toLowerCase()
  const baseKeys = [
    raw,
    raw.replaceAll('-', '_'),
    raw.replaceAll('_', '-'),
    raw.startsWith('collectpin_') ? raw.slice('collectpin_'.length) : `collectpin_${raw}`,
    raw.startsWith('collectpin_') ? raw.slice('collectpin_'.length).replaceAll('_', '-') : `collectpin_${raw.replaceAll('_', '-')}`,
    raw.endsWith('s') ? raw.slice(0, -1) : `${raw}s`,
    raw.endsWith('es') ? raw.slice(0, -2) : `${raw}es`,
  ]
  const synKeys = ICON_SYNONYMS[raw] || ICON_SYNONYMS[raw.replaceAll('-', '_')] || []
  const candidates = [...baseKeys, ...synKeys]

  const imported = iconWorkshop.icons[cat] || uiData.editorIcons?.[cat]
  if (imported) return {meta: imported, src: imported.src, sprite: imported.sprite || null}

  const iconsMap = uiData.collectpinIcons || {}
  const spriteMap = uiData.iconMap || {}
  if (exact) return {meta: iconsMap[cat], src: iconsMap[cat]?.src, sprite: spriteMap[cat]}

  let foundMeta = null
  let foundSrc = ''
  let foundSprite = null

  for (const key of candidates) {
    if (!foundMeta && iconsMap[key]) {
      foundMeta = iconsMap[key]
      foundSrc = iconsMap[key].src || ''
    }
    if (!foundSprite && spriteMap[key]) {
      foundSprite = spriteMap[key]
    }
    if (foundMeta && foundSprite) break
  }

  return { meta: foundMeta, src: foundSrc, sprite: foundSprite }
}

function getCollectpinIconImg(cat, exact = false) {
  const { src } = resolveCategoryIconMeta(cat, exact)
  if (!src) return null
  if (!cpIconCache.has(src)) {
    const img = new Image()
    img.src = resolveAsset(src)
    img.onload = () => { try { draw() } catch {} }
    cpIconCache.set(src, img)
  }
  const img = cpIconCache.get(src)
  return img.complete && img.naturalWidth ? img : null
}

let cameraKey
let cameraView
let cameraSaveTimer

function flushCamera() {
  clearTimeout(cameraSaveTimer)
  if (cameraKey && cameraView) void saveProgress(cameraKey, cameraView)
}

function rememberCamera() {
  if (!cameraKey || !canvas.clientWidth || !canvas.clientHeight) return
  const x = (canvas.clientWidth / 2 - left) / (width * scale)
  const y = (canvas.clientHeight / 2 - top) / (height * scale)
  if (cameraView && Math.abs(cameraView.x - x) < 1e-10 &&
      Math.abs(cameraView.y - y) < 1e-10 && cameraView.scale === scale) return
  cameraView = {x, y, scale, savedAt: Date.now()}
  clearTimeout(cameraSaveTimer)
  cameraSaveTimer = setTimeout(flushCamera, 160)
}

function centerCamera(view) {
  scale = Math.min(reference ? referenceMaxScale : 4, Math.max(minimumScale() * 0.7, view.scale))
  left = canvas.clientWidth / 2 - view.x * width * scale
  top = canvas.clientHeight / 2 - view.y * height * scale
}

async function readCamera(key) {
  let local
  let durable
  try { local = JSON.parse(storageGet(key)) } catch {}
  try { durable = await mapDatabase('progress', 'readonly', store => store.get(key)) } catch {}
  const valid = view => view && [view.x, view.y, view.scale].every(Number.isFinite) && view.scale > 0
  const options = [local, durable].filter(valid)
  return options.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0))[0]
}

window.addEventListener('pagehide', flushCamera)

let tileDrawPending = false

function scheduleTileDraw() {
  if (tileDrawPending) return
  tileDrawPending = true
  requestAnimationFrame(() => {
    tileDrawPending = false
    draw()
  })
}

function draw() {
  if (!scale) return
  rememberCamera()
  const ratio = devicePixelRatio || 1
  context.setTransform(ratio, 0, 0, ratio, 0, 0)
  context.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight)
  if (image) context.drawImage(image, left, top, width * scale, height * scale)
  try {
    reference?.draw?.(context, {left, top, scale, width: canvas.clientWidth, height: canvas.clientHeight})
  } catch (err) {
    console.error('[reference.draw error]', err)
  }
  drawHeatmap(context)

  for (const point of [...visible].reverse()) {
    const preview = pinEditor?.point === point ? pinEditor.draft : point
    const {x, y} = screenPos(preview)
    if (x < -20 || y < -20 || x > canvas.clientWidth + 20 || y > canvas.clientHeight + 20) continue

    const isSelected = activePoint && pointKey(activePoint) === pointKey(point)
    const isHovered = hoveredPoint && pointKey(hoveredPoint) === pointKey(point)
    const isDone = completed.has(pointKey(point))

    context.save()
    if (isDone) context.globalAlpha = 0.35

    const iconKey = markerIconKey(preview)
    const explicitIcon = Boolean(preview.icon_key || categoryIconOverrides.has(filterCategoryOf(preview)))
    const resolvedCat = resolveCategoryIconMeta(iconKey, explicitIcon)
    const cpImg = getCollectpinIconImg(iconKey, explicitIcon)
    const icon = resolvedCat.sprite || (!explicitIcon && point.kind === 'reference' ? uiData?.iconMap?.[point.category] : null)
    const hasSprite = Boolean(icon && spriteImage?.naturalWidth)
    if (cpImg) {
      const size = isSelected || isHovered ? 30 : 24
      context.drawImage(cpImg, x - size / 2, y - size / 2, size, size)
    } else if (hasSprite) {
      const drawSize = isSelected || isHovered ? 30 : 24
      context.drawImage(spriteImage, icon.x, icon.y, icon.w, icon.h, x - drawSize / 2, y - drawSize / 2, drawSize, drawSize)
    } else {
      const radius = point.kind === 'character' ? 8 : (isSelected || isHovered ? 7.5 : 5)
      context.beginPath()
      context.arc(x, y, radius, 0, Math.PI * 2)
      context.fillStyle = point.kind === 'character' ? '#78f4d9'
        : point.kind === 'pin' ? '#ffd48e'
        : point.kind === 'landmark' ? '#ffffff'
        : categoryColor(iconKey)
      context.fill()
      context.lineWidth = isSelected || isHovered ? 2.5 : 1.5
      context.strokeStyle = isSelected || isHovered ? '#ffffff' : '#1b0d24'
      context.stroke()
    }

    if (point.kind === 'character' || point.kind === 'pin' || isHovered) {
      context.font = 'bold 12px system-ui'
      context.lineWidth = 3.5
      context.strokeStyle = '#1b0d24'
      context.strokeText(pName(point), x + 14, y + 4)
      context.fillStyle = '#fff'
      context.fillText(pName(point), x + 14, y + 4)
    }
    context.restore()
  }
  updatePopupPosition()
}

function minimumScale() {
  const w = Math.max(1, canvas.clientWidth)
  const h = Math.max(1, canvas.clientHeight)
  return Math.min(w / width, h / height) * 0.98
}
function fit() {
  scale = minimumScale() * 1.15
  left = (canvas.clientWidth - width * scale) / 2 + (mobile ? 0 : 160)
  top = (canvas.clientHeight - height * scale) / 2
  draw()
}
function zoom(factor, x = canvas.clientWidth / 2, y = canvas.clientHeight / 2) {
  if (!scale) return
  const next = Math.min(reference ? referenceMaxScale : 4, Math.max(minimumScale() * 0.7, scale * factor))
  left = x - (x - left) * next / scale
  top = y - (y - top) * next / scale
  scale = next
  draw()
}

function findPointAt(screenX, screenY) {
  let selected = null
  let nearest = mobile ? 20 : 14
  for (const point of visible) {
    const {x, y} = screenPos(point)
    const distance = Math.hypot(x - screenX, y - screenY)
    if (distance < nearest) { nearest = distance; selected = point }
  }
  return selected
}

function revealFilterCategory(category) {
  get('search').value = ''
  document.querySelector('[data-tab="locations"]').click()
  updateSidebar(false)
  storageSet('leonida.sidebar-collapsed', '0')
  const dest = filterLayout().assigned.get(category)
  collapsedSections.delete(dest?.section.id || 'other-categories')
  if (dest) collapsedSections.delete(dest.group.id)
  renderCategories()
  updateVisible()

  const panel = get('tab-locations')
  const row = panel.querySelector(`.cat-row[data-category="${CSS.escape(category)}"]`)
  if (!row) return
  panel.scrollTop += row.getBoundingClientRect().top - panel.getBoundingClientRect().top - 12
  row.animate([{outline:'3px solid var(--accent)',outlineOffset:'2px'}, {outline:'3px solid var(--accent)',outlineOffset:'2px',offset:.76}, {outline:'3px solid transparent',outlineOffset:'2px'}],2300)
  row.querySelector('.cat-item').focus({preventScroll: true})
}

function filterHeadingKey(section, group) {
  return group ? `heading:group:${section.id}:${group.id ?? section.groups.indexOf(group)}`
    : `heading:section:${section.id}`
}

function filterHeadingName(section, group) {
  return iconWorkshop.labels[filterHeadingKey(section, group)] || uName(group || section)
}

// Keep a row's location independent of the markers and their stable category ID.
function filterLayout() {
  const sections = [...(reference ? uiData?.sections || [] : []), ...(iconWorkshop.customSections || [])]
  for (const [id,name] of [['other-categories',t('otherCategories')],['heatmaps',t('heatmaps')]]) {
    if (iconWorkshop.customSubsections?.[id]?.length) sections.push({id,name})
  }
  const groups = new Map(), homes = new Map(), items = new Map()
  for (const section of sections) {
    for (const group of [...(section.groups || []), ...(iconWorkshop.customSubsections?.[section.id] || [])]) {
      const key = filterHeadingKey(section,group)
      for (const item of group.items || []) {
        homes.set(item.slug,key)
        items.set(item.slug,item)
      }
      if (iconWorkshop.deletedFilterSections?.includes(section.id) || iconWorkshop.deletedFilterGroups?.includes(key)) continue
      groups.set(key,{section,group,key,slugs:[]})
    }
  }
  for (const [slug,marker] of Object.entries(filterMarkerTemplates())) homes.set(slug,marker.filterGroup)
  const locations = iconWorkshop.rowLocations?.[selectedMap] || {}
  const assigned = new Map()
  for (const slug of new Set([...homes.keys(), ...allCategories])) {
    const dest = groups.get(locations[slug] || homes.get(slug))
    if (!dest) continue
    assigned.set(slug,dest)
    dest.slugs.push(slug)
  }
  return {groups,assigned,items,homes}
}

function moveFilterRow(slug,key,anchor,after) {
  iconWorkshop.rowLocations ||= {}
  const locations = iconWorkshop.rowLocations[selectedMap] ||= {}
  const {homes} = filterLayout()
  if (key && homes.get(slug) !== key) locations[slug] = key
  else delete locations[slug]
  if (key) {
    const orders = iconWorkshop.filterOrders ||= {}
    const orderKey = selectedMap + ':items:' + key
    const ids = filterLayout().groups.get(key).slugs.filter(id=>id!==slug)
    const rank = new Map((orders[orderKey] || []).map((id,i)=>[id,i]))
    ids.sort((a,b)=>(rank.get(a)??Infinity)-(rank.get(b)??Infinity))
    ids.splice(ids.includes(anchor) ? ids.indexOf(anchor)+Number(after) : ids.length,0,slug)
    orders[orderKey] = ids
  }
  void saveProgress('leonida.icon-workshop.v1',iconWorkshop)
  revealFilterCategory(slug)
}

function bindGroupDrop(element,key) {
  function clear() {
    element.classList.remove('group-drop')
    element.querySelectorAll('.drop-before,.drop-after').forEach(row=>row.classList.remove('drop-before','drop-after'))
  }
  function receive(event) {
    if (!categoryDrag || element.contains(categoryDrag)) return
    event.preventDefault()
    event.stopPropagation()
    clear()
    const row = event.target.closest('.cat-row')
    const rect = row?.getBoundingClientRect()
    const after = rect && event.clientX > rect.left + rect.width/2
    if (event.type === 'dragover') {
      event.dataTransfer.dropEffect = 'move'
      element.classList.add('group-drop')
      row?.classList.add(after?'drop-after':'drop-before')
    } else {
      const slug = categoryDrag.dataset.category
      categoryDrag = null
      moveFilterRow(slug,key,row?.dataset.category,after)
    }
  }
  element.addEventListener('dragover',receive)
  element.addEventListener('drop',receive)
  element.addEventListener('dragleave',event=>{if(!element.contains(event.relatedTarget)) clear()})
}

function renameFilterLabel(key, label, isRow) {
    const dialog = document.createElement('dialog')
    const input = document.createElement('input')
    input.value = label
    const form = document.createElement('form')
    const save = document.createElement('button')
    save.textContent = isRow ? 'Сохранить' : 'Переименовать'
    const target = document.createElement('select')
    if (isRow) {
      const layout = filterLayout()
      const group = layout.assigned.get(key)
      const caption = document.createElement('label')
      caption.textContent = 'Переместить в подраздел'
      dialog.className = 'rename-category'
      input.setAttribute('aria-label','Название')
      if (!layout.homes.has(key)) target.add(new Option(t('otherCategories'),''))
      for (const entry of layout.groups.values()) {
        target.add(new Option(filterHeadingName(entry.section) + ' → ' + filterHeadingName(entry.section,entry.group),entry.key))
      }
      target.value = group?.key || ''
      caption.append(target)
      form.append(input,caption)
    }
    const cancel = document.createElement('button')
    cancel.type = 'button'
    cancel.textContent = 'Отмена'
    cancel.onclick = () => dialog.close()
    form.onsubmit = event => {
      event.preventDefault()
      if (!input.value.trim()) return
      iconWorkshop.labels[key] = input.value.trim()
      if (isRow && target.value !== (filterLayout().assigned.get(key)?.key || '')) {
        dialog.close()
        moveFilterRow(key,target.value)
        if (activePoint) openPopup(activePoint)
        return
      }
      void saveProgress('leonida.icon-workshop.v1', iconWorkshop)
      dialog.close()
      renderCategories()
      if (activePoint) openPopup(activePoint)
    }
    if (!isRow) form.append(input)
    form.append(save, cancel)
    dialog.append(form)
    dialog.onclose = () => dialog.remove()
    document.body.append(dialog)
    dialog.showModal()
    input.focus()
}

function bindFilterRename(element, key, label) {
  element.oncontextmenu = event => {
    event.preventDefault()
    event.stopPropagation()
    renameFilterLabel(key, label, element.classList.contains('cat-row'))
  }
}

function filterMarkerTemplates() {
  return iconWorkshop.markerFilters?.[selectedMap] || {}
}

function rememberFilterMarker(point) {
  iconWorkshop.markerFilters ||= {}
  iconWorkshop.markerFilters[selectedMap] ||= {}
  iconWorkshop.markerFilters[selectedMap][filterCategoryOf(point)] = {...point}
  void saveProgress('leonida.icon-workshop.v1', iconWorkshop)
}

async function duplicateFilterMarker(slug) {
  const original = points.find(point => filterCategoryOf(point) === slug) || filterMarkerTemplates()[slug]
    || currentPlaces().find(point => filterCategoryOf(point) === slug)
    || {name: localizedCategory(slug), category: slug}
  if (!scale || !width || !height) return
  const marker = {...original, id: crypto.randomUUID(), kind: 'pin', filterCategory: slug,
    images: original.images ? [...original.images] : [],
    x: Math.max(0, Math.min(1, (canvas.clientWidth / 2 - left) / (scale * width))),
    y: Math.max(0, Math.min(1, (canvas.clientHeight / 2 - top) / (scale * height))),
    createdAt: new Date().toISOString()}
  points.push(marker)
  activeCategories.add(slug)
  renderCategories()
  updateVisible()
  await persistCustomPinsForever()
}

function confirmFilterMarkerDeletion(event, slug) {
  event.preventDefault()
  event.stopPropagation()
  const dialog = document.createElement('dialog')
  const text = document.createElement('p')
  text.textContent = 'Вы точно хотите удалить?'
  const status = document.createElement('p')
  status.hidden = true
  status.setAttribute('role', 'alert')
  const actions = document.createElement('div')
  actions.className = 'work-tools'
  const yes = document.createElement('button')
  yes.type = 'button'
  yes.textContent = 'Да'
  const no = document.createElement('button')
  no.type = 'button'
  no.textContent = 'Нет'
  no.onclick = () => dialog.close()
  yes.onclick = async () => {
    yes.disabled = no.disabled = true
    try {
      for (const marker of [...currentPlaces(), ...points].filter(point => filterCategoryOf(point) === slug)) await deleteMarker(marker)
      iconWorkshop.deletedFilterCategories ||= []
      if (!iconWorkshop.deletedFilterCategories.includes(slug)) iconWorkshop.deletedFilterCategories.push(slug)
      delete filterMarkerTemplates()[slug]
      void saveProgress('leonida.icon-workshop.v1', iconWorkshop)
      activeCategories.delete(slug)
      allCategories = allCategories.filter(category => category !== slug)
      renderCategories()
      updateVisible()
      dialog.close()
    } catch {
      status.textContent = t('deleteError')
      status.hidden = false
      yes.disabled = no.disabled = false
    }
  }
  actions.append(yes, no)
  dialog.append(text, status, actions)
  dialog.onclose = () => dialog.remove()
  document.body.append(dialog)
  dialog.showModal()
  no.focus()
}

function categoryRow(slug, label, count, icon) {
  const row = document.createElement('div')
  row.className = 'cat-row' + (activeCategories.has(slug) ? '' : ' off')
  row.hidden = Boolean(iconWorkshop.deletedFilterCategories?.includes(slug))
  row.dataset.category = slug
  bindFilterRename(row, slug, label)
  const iconButton = document.createElement('button')
  iconButton.type = 'button'
  iconButton.className = 'cat-icon-button'
  iconButton.setAttribute('aria-label', `${t('changeCategoryIcon')} · ${label}`)
  iconButton.title = iconButton.getAttribute('aria-label')
  iconButton.append(icon)
  iconButton.onclick = () => {
    const rect = iconButton.getBoundingClientRect()
    openIconPicker(rect.right, rect.bottom, choice => {
      categoryIconOverrides.set(slug, {key: choice.key, at: Date.now()})
      void saveProgress('leonida.category-icons.v1.' + selectedMap, [...categoryIconOverrides])
      renderCategories()
    }, () => {
      if (activePoint) openPopup(activePoint)
      else draw()
    }, categoryIconOverrides.get(slug)?.key || icon.dataset.swatchKey || icon.dataset.iconKey || slug)
  }
  const toggle = document.createElement('button')
  toggle.type = 'button'
  toggle.className = 'cat-item'
  toggle.setAttribute('aria-pressed', String(activeCategories.has(slug)))
  const name = document.createElement('span')
  name.className = 'cat-name'
  name.textContent = name.title = label
  const countLabel = document.createElement('span')
  countLabel.className = 'cat-count'
  countLabel.textContent = count
  toggle.append(name, countLabel)
  toggle.onclick = () => {
    if (activeCategories.has(slug)) activeCategories.delete(slug)
    else activeCategories.add(slug)
    renderCategories()
    updateVisible()
  }
  row.append(iconButton, toggle)
  {
    const add = document.createElement('button')
    add.type = 'button'
    add.className = 'link-btn add-filter-marker'
    add.textContent = '+'
    add.title = lang === 'ru' ? 'Добавить метку в центре карты' : 'Add marker at map center'
    add.setAttribute('aria-label', add.title)
    add.onclick = () => { void duplicateFilterMarker(slug) }
    add.oncontextmenu = event => confirmFilterMarkerDeletion(event, slug)
    row.append(add)
  }
  return row
}

function categoryFilterIcon(slug, item, icons) {
  const override = categoryIconOverrides.get(slug)
  const overriddenIcon = override && icons.get(override.key)
  if (overriddenIcon) return renderIconSwatch(overriddenIcon, 18)
  if (iconWorkshop.icons[slug]?.composed) return renderIconSwatch(iconWorkshop.icons[slug], 18)
  const element = document.createElement('span')
  const meta = uiData?.collectpinIcons?.[slug]
  const src = resolveAsset(item?.iconSrc || meta?.src)
  const resolved = resolveCategoryIconMeta(slug)
  element.dataset.iconKey = icons.has(slug) ? slug : [...icons.values()].find(icon =>
    (icon.src && resolveAsset(icon.src) === (src || resolveAsset(resolved.src))) ||
    (icon.sprite && icon.sprite === resolved.sprite))?.key || slug
  element.className = 'cat-icon'
  if (src) {
    element.style.cssText = `background:${meta?.color || categoryColor(slug)} url('${src}') center / 100% 100%;border-radius:50%`
  } else if (spriteImage?.naturalWidth && item?.icon) {
    element.style.cssText = `background-image:url('./reference-map/icons.png');background-size:${spriteImage.naturalWidth * .3}px ${spriteImage.naturalHeight * .3}px;background-position:-${item.icon.x * .3}px -${item.icon.y * .3}px`
  } else {
    element.className = 'cat-dot'
    element.style.background = categoryColor(slug)
  }
  return element
}

function filterVisibilityActions(slugs) {
  const actions = document.createElement('div')
  actions.className = 'mini-actions'
  for (const visible of [true, false]) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'link-btn'
    button.textContent = t(visible ? 'show' : 'hide')
    button.onclick = () => {
      for (const slug of slugs) visible ? activeCategories.add(slug) : activeCategories.delete(slug)
      renderCategories()
      updateVisible()
    }
    actions.append(button)
  }
  return actions
}

let categoryDrag

async function transferCategory(source, target) {
  await pendingPinWrite
  const template = filterMarkerTemplates()[target]
  const moved = currentPlaces().filter(p => filterCategoryOf(p) === source)
  const affected = points.filter(p => filterCategoryOf(p) === source)
  const pins = points.map(p => filterCategoryOf(p) === source
    ? {...p, filterCategory:target, filterGroup:template?.filterGroup, filterSection:template?.filterSection}
    : p)
  // Commit built-in marker edits and personal pins together before updating the UI.
  await mapDatabase(['markers','progress'], 'readwrite', tx => {
    const store = tx.objectStore('markers')
    for (const point of moved) {
      const key = pointKey(point)
      store.get(key).onsuccess = event => {
        const previous = event.target.result
        if (previous?.deleted) return
        store.put({key, changes:{...previous?.changes, category:target}})
      }
    }
    if (affected.length) tx.objectStore('progress').put(pins, storageKey())
  })
  for (const point of moved) Object.assign(point, {id:pointKey(point), category:target})
  points.forEach((point,i) => { if (pins[i] !== point) Object.assign(point,pins[i]) })
  activeCategories.add(target)
  if (affected.length) await persistCustomPinsForever()
  scheduleBackup()
  renderCategories()
  updateVisible()
  if (activePoint) openPopup(activePoint)
}

function confirmCategoryTransfer(from, to) {
  const source = from.dataset.category, target = to.dataset.category
  const count = [...currentPlaces(), ...points].filter(p => filterCategoryOf(p) === source).length
  if (!count || source === target) return
  const dialog = document.createElement('dialog')
  dialog.className = 'work-prompt'
  dialog.innerHTML = '<h3></h3><p role="alert" hidden></p><div class="work-tools"><button>Нет</button><button>Да</button></div>'
  const [no, yes] = dialog.querySelectorAll('button')
  const names = [from,to].map(row => row.querySelector('.cat-name').textContent)
  dialog.querySelector('h3').textContent = 'Перенести все метки (' + count + ') из «' + names[0] + '» в «' + names[1] + '»?'
  no.onclick = () => dialog.close()
  dialog.oncancel = event => { if (yes.disabled) event.preventDefault() }
  yes.onclick = async () => {
    yes.disabled = no.disabled = true
    try {
      await transferCategory(source, target)
      dialog.close()
    } catch {
      const error = dialog.querySelector('p')
      error.hidden = false
      error.textContent = 'Не удалось перенести метки. Повторите попытку.'
      yes.disabled = no.disabled = false
    }
  }
  dialog.onclose = () => dialog.remove()
  document.body.append(dialog)
  dialog.showModal()
  no.focus()
}

function isTransferZone(event, row) {
  if (!categoryDrag || !row.dataset.category || row.dataset.category === categoryDrag.dataset.category) return false
  const rect = row.getBoundingClientRect()
  const x = (event.clientX - rect.left) / rect.width
  const y = (event.clientY - rect.top) / rect.height
  return x > .18 && x < .82 && y > .24 && y < .76
}

function makeFilterOrderable(parent, scope, entries) {
  if (!entries.length) return
  const orderKey = selectedMap + ':' + scope
  const order = iconWorkshop.filterOrders?.[orderKey] || []
  const ranked = entries.slice().sort((first, second) => {
    const rank = entry => order.includes(entry.id) ? order.indexOf(entry.id) : order.length + entries.indexOf(entry)
    return rank(first) - rank(second)
  })
  for (const entry of ranked) parent.append(entry.element)
  let dragged
  let originalChildren, committed = false
  // A gap belongs to the nearest row edge, never to the transfer zone.
  parent.ondragover = event => {
    if (!dragged || event.target !== parent) return
    let nearest, distance = Infinity
    for (const {element} of ranked) {
      const r = element.getBoundingClientRect()
      if (!r.width || !r.height) continue
      const d = Math.hypot(Math.max(0, r.left-event.clientX, event.clientX-r.right),
        Math.max(0, r.top-event.clientY, event.clientY-r.bottom))
      if (d < distance) { distance = d; nearest = element }
    }
    nearest?.ondragover(event)
  }
  parent.ondrop = event => {
    if (dragged && event.target === parent) dragged.element.ondrop(event)
  }
  const move = (entry, after) => {
    if (!dragged || dragged === entry) return
    const ids = ranked.map(item => item.id).filter(id => id !== dragged.id)
    ids.splice(ids.indexOf(entry.id) + (after ? 1 : 0), 0, dragged.id)
    iconWorkshop.filterOrders ||= {}
    iconWorkshop.filterOrders[orderKey] = ids
    void saveProgress('leonida.icon-workshop.v1', iconWorkshop)
    renderCategories()
  }
  for (const entry of ranked) {
    const handle = document.createElement('button')
    handle.type = 'button'
    handle.className = 'link-btn filter-drag-handle'
    handle.title = entry.element.dataset.category
      ? 'К краю — изменить порядок, в центр категории — перенести метки'
      : lang === 'ru' ? 'Перетащить выше или ниже' : 'Drag up or down'
    handle.setAttribute('aria-label', handle.title)
    handle.innerHTML = '<svg width="12" height="18" viewBox="0 0 12 18" fill="currentColor" aria-hidden="true"><path d="M1 1h4v4H1zm6 0h4v4H7zM1 7h4v4H1zm6 0h4v4H7zM1 13h4v4H1zm6 0h4v4H7z"/></svg>'
    handle.draggable = true
    handle.ondragstart = event => {
      event.stopPropagation()
      dragged = entry
      categoryDrag = entry.element.dataset.category ? entry.element : null
      originalChildren = [...parent.children]
      committed = false
      entry.element.classList.add('filter-drag-preview')
      event.dataTransfer.setData('text/plain', entry.id)
      event.dataTransfer.effectAllowed = 'move'
    }
    handle.ondragend = () => {
      categoryDrag = null
      document.querySelectorAll('.group-drop,.drop-before,.drop-after').forEach(el=>el.classList.remove('group-drop','drop-before','drop-after'))
      document.querySelectorAll('.transfer-target').forEach(row => row.classList.remove('transfer-target'))
      entry.element.classList.remove('filter-drag-preview')
      if (!committed && originalChildren) for (const child of originalChildren) parent.append(child)
      dragged = undefined
      originalChildren = undefined
    }
    handle.onkeydown = event => {
      if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return
      event.preventDefault()
      event.stopPropagation()
      const next = ranked[ranked.indexOf(entry) + (event.key === 'ArrowUp' ? -1 : 1)]
      if (next) { dragged = entry; move(next, event.key === 'ArrowDown'); dragged = undefined }
    }
    entry.target.append(handle)
    entry.element.addEventListener('dragleave', event => {
      if (!entry.element.contains(event.relatedTarget)) entry.element.classList.remove('transfer-target')
    })
    entry.element.ondragover = event => {
      const transfer = isTransferZone(event, entry.element)
      entry.element.classList.toggle('transfer-target', transfer)
      if (transfer) {
        event.preventDefault()
        event.stopPropagation()
        event.dataTransfer.dropEffect = 'move'
        return
      }
      if (!dragged) return
      event.preventDefault()
      event.stopPropagation()
      event.dataTransfer.dropEffect = 'move'
      if (dragged === entry) return
      const children = [...parent.children]
      const from = children.indexOf(dragged.element), to = children.indexOf(entry.element)
      const rect = entry.element.getBoundingClientRect()
      const y = (event.clientY - rect.top) / rect.height
      const after = categoryDrag && y > .24 && y < .76
        ? event.clientX > rect.left + rect.width / 2 : y > .5
      if ((from < to && after) || (from > to && !after)) {
        parent.insertBefore(dragged.element, after ? entry.element.nextSibling : entry.element)
      }
    }
    entry.element.ondrop = event => {
      if (isTransferZone(event, entry.element)) {
        event.preventDefault()
        event.stopPropagation()
        entry.element.classList.remove('transfer-target')
        confirmCategoryTransfer(categoryDrag, entry.element)
        categoryDrag = null
        return
      }
      if (!dragged) return
      event.preventDefault()
      event.stopPropagation()
      const ids = [...parent.children].map(child => entries.find(item => item.element === child)?.id).filter(id => id !== undefined)
      committed = true
      categoryDrag = null
      dragged.element.classList.remove('filter-drag-preview')
      iconWorkshop.filterOrders ||= {}
      iconWorkshop.filterOrders[orderKey] = ids
      void saveProgress('leonida.icon-workshop.v1', iconWorkshop)
      renderCategories()
    }
  }
}

function createFilterCategory(sectionId, groupKey) {
  editTextDialog(lang === 'ru' ? 'Название новой категории' : 'New category name', '', name => {
    const slug = 'custom-marker:' + crypto.randomUUID()
    const icon = getAllAvailableIcons()[0]?.key || 'custom_pin'
    iconWorkshop.labels[slug] = name
    rememberFilterMarker({kind:'pin',name,name_en:name,filterCategory:slug,filterSection:sectionId,
      filterGroup:groupKey,category:icon,icon_key:icon})
    allCategories.push(slug)
    activeCategories.add(slug)
    revealFilterCategory(slug)
  })
}

function confirmFilterDeletion(event, sectionId, groupKey) {
  event.preventDefault()
  event.stopPropagation()
  const dialog = document.createElement('dialog')
  const text = document.createElement('p')
  text.textContent = 'Вы точно хотите удалить?'
  const actions = document.createElement('div')
  actions.className = 'work-tools'
  const yes = document.createElement('button')
  yes.type = 'button'
  yes.textContent = 'Да'
  const no = document.createElement('button')
  no.type = 'button'
  no.textContent = 'Нет'
  no.onclick = () => dialog.close()
  yes.onclick = () => {
    const layout = filterLayout()
    const field = groupKey ? 'deletedFilterGroups' : 'deletedFilterSections'
    iconWorkshop[field] ||= []
    const id = groupKey || sectionId
    if (!iconWorkshop[field].includes(id)) iconWorkshop[field].push(id)
    for (const [slug,dest] of layout.assigned) {
      if (dest.section.id === sectionId && (!groupKey || dest.key === groupKey)) activeCategories.delete(slug)
    }
    if (sectionId === 'other-categories' && !groupKey) {
      for (const slug of allCategories) if (!layout.homes.has(slug) && !layout.assigned.has(slug)) activeCategories.delete(slug)
    }
    if (sectionId === 'heatmaps') activeHeatmap = null
    void saveProgress('leonida.icon-workshop.v1', iconWorkshop)
    dialog.close()
    renderCategories()
    updateVisible()
  }
  actions.append(yes, no)
  dialog.append(text, actions)
  dialog.onclose = () => dialog.remove()
  document.body.append(dialog)
  dialog.showModal()
  no.focus()
}

function arrangeFilterSections(container,layout,makeRow) {
  const wrapBlocks = (parent, selector, scope) => {
    const entries = []
    let current
    for (const child of [...parent.children]) {
      if (child.matches(selector)) {
        const element = document.createElement('div')
        element.className = 'filter-order-block'
        parent.insertBefore(element, child)
        current = {id: child.dataset.orderId, element, target: child.querySelector('.mini-actions') || child}
        entries.push(current)
      }
      if (current && !child.matches('.add-filter-section')) current.element.append(child)
    }
    makeFilterOrderable(parent, scope, entries)
    return entries
  }
  const sections = wrapBlocks(container, '.sec-bar', 'sections')
  for (const section of sections) {
    const add = document.createElement('button')
    add.type = 'button'
    add.className = 'link-btn add-filter-subsection'
    add.textContent = '+'
    add.title = lang === 'ru' ? 'Добавить подраздел' : 'Add subsection'
    add.setAttribute('aria-label', add.title)
    add.oncontextmenu = event => confirmFilterDeletion(event, section.id)
    add.onclick = () => editTextDialog(lang === 'ru' ? 'Название подраздела' : 'Subsection name', '', name => {
      iconWorkshop.customSubsections ||= {}
      iconWorkshop.customSubsections[section.id] ||= []
      iconWorkshop.customSubsections[section.id].push({id: 'custom-group:' + crypto.randomUUID(), name})
      collapsedSections.delete(section.id)
      void saveProgress('leonida.icon-workshop.v1', iconWorkshop)
      renderCategories()
    })
    const handle = section.target.querySelector('.filter-drag-handle')
    section.target.insertBefore(add, handle)
    const members = [...layout.groups.values()].filter(dest=>dest.section.id===section.id).flatMap(dest=>dest.slugs)
    for (const button of section.target.querySelectorAll('.link-btn')) {
      if (![t('show'), t('hide')].includes(button.textContent)) continue
      const original = button.onclick
      button.onclick = () => {
        for (const slug of members) {
          button.textContent === t('show') ? activeCategories.add(slug) : activeCategories.delete(slug)
        }
        original()
      }
    }
    if (!collapsedSections.has(section.id)) {
      const groups = iconWorkshop.customSubsections?.[section.id] || []
      if (groups.length) {
        for (const child of [...section.element.children]) if (child.classList.contains('hint')) child.remove()
      }
      for (const group of groups) {
        const groupKey = filterHeadingKey({id: section.id}, group)
        if (iconWorkshop.deletedFilterGroups?.includes(groupKey)) continue
        const collapsed = collapsedSections.has(group.id)
        const bar = document.createElement('div')
        bar.className = 'grp-bar'
        bar.dataset.orderId = groupKey
        const toggle = document.createElement('button')
        toggle.type = 'button'
        toggle.className = 'sec-toggle grp-title'
        const name = filterHeadingName({id: section.id}, group)
        toggle.textContent = (collapsed ? '▸ ' : '▾ ') + name
        toggle.setAttribute('aria-expanded', String(!collapsed))
        bindFilterRename(toggle, groupKey, name)
        toggle.onclick = () => {
          collapsed ? collapsedSections.delete(group.id) : collapsedSections.add(group.id)
          renderCategories()
        }
        bar.append(toggle, filterVisibilityActions([]))
        section.element.append(bar)
        if (!collapsed) {
          const content = document.createElement('div')
          content.className = 'hint'
          content.textContent = lang === 'ru' ? 'Подраздел пока пуст.' : 'This subsection is empty.'
          section.element.append(content)
        }
      }
    }
    const groups = wrapBlocks(section.element, '.grp-bar', 'groups:' + section.id)
    for (const group of groups) {
      const addMarker = document.createElement('button')
      addMarker.type = 'button'
      addMarker.className = 'link-btn add-subsection-marker'
      addMarker.textContent = '+'
      addMarker.title = lang === 'ru' ? 'Добавить категорию' : 'Add category'
      addMarker.setAttribute('aria-label', addMarker.title)
      addMarker.oncontextmenu = event => confirmFilterDeletion(event, section.id, group.id)
      addMarker.onclick = () => createFilterCategory(section.id, group.id)
      group.target.insertBefore(addMarker, group.target.querySelector('.filter-drag-handle'))
      const dest = layout.groups.get(group.id)
      if (!dest) continue
      bindGroupDrop(group.element,group.id)
      for (const button of group.target.querySelectorAll('.link-btn')) {
        if (![t('show'),t('hide')].includes(button.textContent)) continue
        button.onclick = () => {
          for (const slug of dest.slugs) {
            button.textContent === t('show') ? activeCategories.add(slug) : activeCategories.delete(slug)
          }
          renderCategories()
          updateVisible()
        }
      }
      if (!dest.slugs.length || collapsedSections.has(dest.group.id)) continue
      for (const child of [...group.element.children]) if (child.classList.contains('hint')) child.remove()
      const grid = document.createElement('div')
      grid.className = 'categories-grid'
      grid.dataset.orderId = group.id
      const oldOrder = iconWorkshop.filterOrders?.[selectedMap + ':items:' + group.id + ':markers'] || []
      const slugs = [...dest.slugs].sort((a,b)=>{
        const rank = slug => oldOrder.includes(slug) ? oldOrder.indexOf(slug) : filterMarkerTemplates()[slug] ? oldOrder.length : -1
        return rank(a)-rank(b)
      })
      for (const slug of slugs) grid.append(makeRow(slug,localizedCategory(slug),layout.items.get(slug)))
      group.element.append(grid)
    }
  }
  for (const grid of container.querySelectorAll('.categories-grid')) {
    const scope = grid.dataset.orderId
    if (!scope) continue
    const entries = [...grid.children].map(child => {
      if (child.matches('.hm-item')) {
        const row = document.createElement('div')
        row.className = 'filter-heatmap-row'
        grid.insertBefore(row, child)
        row.append(child)
        return {id: child.dataset.orderId, element: row, target: row}
      }
      return {id: child.dataset.category, element: child, target: child}
    })
    makeFilterOrderable(grid, 'items:' + scope, entries)
  }
  const add = container.querySelector('.add-filter-section')
  if (add) container.append(add)
}

function appendCustomFilterSections(container) {
  for (const section of iconWorkshop.customSections || []) {
    if (iconWorkshop.deletedFilterSections?.includes(section.id)) continue
    const collapsed = collapsedSections.has(section.id)
    const bar = document.createElement('div')
    bar.className = 'sec-bar'
    bar.dataset.orderId = section.id
    const toggle = document.createElement('button')
    toggle.type = 'button'
    toggle.className = 'sec-toggle'
    toggle.textContent = (collapsed ? '▸ ' : '▾ ') + filterHeadingName(section)
    toggle.setAttribute('aria-expanded', String(!collapsed))
    bindFilterRename(toggle, filterHeadingKey(section), filterHeadingName(section))
    toggle.onclick = () => {
      collapsed ? collapsedSections.delete(section.id) : collapsedSections.add(section.id)
      renderCategories()
    }
    bar.append(toggle, filterVisibilityActions((section.groups || []).flatMap(group => (group.items || []).map(item => item.slug))))
    container.append(bar)
    if (!collapsed) {
      const content = document.createElement('div')
      content.className = 'hint'
      content.textContent = lang === 'ru' ? 'Список пока пуст.' : 'This list is empty.'
      container.append(content)
    }
  }
  const add = document.createElement('button')
  add.type = 'button'
  add.className = 'add-filter-section'
  add.textContent = '+'
  add.title = lang === 'ru' ? 'Добавить раскрываемый список' : 'Add expandable list'
  add.setAttribute('aria-label', add.title)
  add.onclick = () => editTextDialog(lang === 'ru' ? 'Название нового списка' : 'New list name', '', name => {
    const section = {id: 'custom-section:' + crypto.randomUUID(), name}
    iconWorkshop.customSections ||= []
    iconWorkshop.customSections.push(section)
    void saveProgress('leonida.icon-workshop.v1', iconWorkshop)
    renderCategories()
  })
  container.append(add)
}

function renderCategories() {
  const container = get('categories')
  if (!container) return
  for (const point of points) {
    if (point.filterGroup && !filterMarkerTemplates()[filterCategoryOf(point)]) rememberFilterMarker(point)
  }
  container.replaceChildren()
  container.className = ''
  const counts = new Map()
  for (const point of [...currentPlaces(), ...points]) {
    const category = filterCategoryOf(point)
    if (category) counts.set(category, (counts.get(category) || 0) + 1)
  }
  const icons = new Map(getAllAvailableIcons().map(icon => [icon.key, icon]))
  const layout = filterLayout()
  const makeRow = (slug, label, item) => categoryRow(slug, iconWorkshop.labels[slug] || label, counts.get(slug) || 0,
    filterMarkerTemplates()[slug] ? renderIconSwatch(pinIcon(filterMarkerTemplates()[slug]),18) : categoryFilterIcon(slug,item,icons))

  if (!uiData || !reference) {
    container.className = 'categories-grid'
    for (const category of allCategories) if (!layout.assigned.has(category)) container.append(makeRow(category, localizedCategory(category)))
    appendCustomFilterSections(container)
    arrangeFilterSections(container,layout,makeRow)
    return
  }

  const listed = new Set()
  for (const sec of uiData.sections || []) {
    for (const group of sec.groups || []) for (const item of group.items || []) listed.add(item.slug)
    if (iconWorkshop.deletedFilterSections?.includes(sec.id)) continue
    const isCollapsed = collapsedSections.has(sec.id)

    const secBar = document.createElement('div')
    secBar.className = 'sec-bar'
    secBar.dataset.orderId = sec.id
    const toggle = document.createElement('button')
    toggle.className = 'sec-toggle'
    toggle.textContent = (isCollapsed ? '▸ ' : '▾ ') + filterHeadingName(sec)
    bindFilterRename(toggle, filterHeadingKey(sec), filterHeadingName(sec))
    toggle.onclick = () => { isCollapsed ? collapsedSections.delete(sec.id) : collapsedSections.add(sec.id); renderCategories() }

    secBar.append(toggle, filterVisibilityActions([]))
    container.append(secBar)

    if (isCollapsed) continue

    for (const grp of sec.groups || []) {
      if (iconWorkshop.deletedFilterGroups?.includes(filterHeadingKey(sec, grp))) continue
      const grpBar = document.createElement('div')
      grpBar.className = 'grp-bar'
      grpBar.dataset.orderId = filterHeadingKey(sec, grp)
      const gTitle = document.createElement('span')
      gTitle.className = 'grp-title'
      gTitle.textContent = filterHeadingName(sec, grp)
      bindFilterRename(gTitle, filterHeadingKey(sec, grp), filterHeadingName(sec, grp))
      grpBar.append(gTitle, filterVisibilityActions([]))
      container.append(grpBar)

    }
  }

  const groupedCategories = new Set([...points.filter(point => point.filterGroup).map(filterCategoryOf), ...Object.keys(filterMarkerTemplates())])
  const other = allCategories.filter(category => !listed.has(category) && !groupedCategories.has(category) && !layout.assigned.has(category) && !iconWorkshop.rowLocations?.[selectedMap]?.[category])
  if ((other.length || iconWorkshop.customSubsections?.['other-categories']?.length) && !iconWorkshop.deletedFilterSections?.includes('other-categories')) {
    const bar = document.createElement('div')
    bar.className = 'sec-bar'
    bar.dataset.orderId = 'other-categories'
    const toggle = document.createElement('button')
    const collapsed = collapsedSections.has('other-categories')
    const section = {id: 'other-categories', name: t('otherCategories')}
    toggle.className = 'sec-toggle'
    toggle.textContent = (collapsed ? '▸ ' : '▾ ') + filterHeadingName(section)
    bindFilterRename(toggle, filterHeadingKey(section), filterHeadingName(section))
    toggle.onclick = () => {
      if (collapsed) collapsedSections.delete('other-categories')
      else collapsedSections.add('other-categories')
      renderCategories()
    }
    bar.append(toggle, filterVisibilityActions(other))
    container.append(bar)
    if (!collapsed) {
      const grid = document.createElement('div')
      grid.className = 'categories-grid'
      grid.dataset.orderId = 'other-categories'
      for (const category of other) grid.append(makeRow(category, localizedCategory(category)))
      container.append(grid)
    }
  }

  if (heatmapsData.length && !iconWorkshop.deletedFilterSections?.includes('heatmaps')) {
    const hmCollapsed = collapsedSections.has('heatmaps')
    const hmBar = document.createElement('div')
    hmBar.className = 'sec-bar'
    hmBar.dataset.orderId = 'heatmaps'
    const hmToggle = document.createElement('button')
    const section = {id: 'heatmaps', name: t('heatmaps')}
    hmToggle.className = 'sec-toggle'
    hmToggle.textContent = (hmCollapsed ? '▸ ' : '▾ ') + filterHeadingName(section)
    bindFilterRename(hmToggle, filterHeadingKey(section), filterHeadingName(section))
    hmToggle.onclick = () => { hmCollapsed ? collapsedSections.delete('heatmaps') : collapsedSections.add('heatmaps'); renderCategories() }
    const hmClear = document.createElement('button')
    hmClear.className = 'link-btn'
    hmClear.textContent = t('reset')
    hmClear.onclick = () => { activeHeatmap = null; renderCategories(); draw() }
    hmBar.append(hmToggle, hmClear)
    container.append(hmBar)

    if (!hmCollapsed) {
      const byGroup = new Map()
      for (const hm of heatmapsData) {
        const grpLabel = hmLabel(hm)
        if (!byGroup.has(grpLabel)) byGroup.set(grpLabel, [])
        byGroup.get(grpLabel).push(hm)
      }
      for (const [label, items] of byGroup) {
        if (iconWorkshop.deletedFilterGroups?.includes('heatmap-group:' + items.map(item => item.id).join(','))) continue
        const gKey = 'hm:' + label
        const gCollapsed = !collapsedSections.has(gKey)
        const gBar = document.createElement('div')
        gBar.className = 'grp-bar'
        gBar.dataset.orderId = 'heatmap-group:' + items.map(item => item.id).join(',')
        const gBtn = document.createElement('button')
        gBtn.className = 'sec-toggle grp-title'
        gBtn.textContent = (gCollapsed ? '▸ ' : '▾ ') + `${label} (${items.length})`
        gBtn.onclick = () => { collapsedSections.has(gKey) ? collapsedSections.delete(gKey) : collapsedSections.add(gKey); renderCategories() }
        gBar.append(gBtn)
        container.append(gBar)

        if (!gCollapsed) {
          const grid = document.createElement('div')
          grid.className = 'categories-grid'
          grid.dataset.orderId = gBar.dataset.orderId
          for (const hm of items) {
            const titleText = hmTitle(hm)
            const btn = document.createElement('button')
            btn.className = 'hm-item' + (activeHeatmap?.id === hm.id ? ' active' : '')
            btn.dataset.orderId = String(hm.id)
            btn.textContent = titleText
            btn.title = titleText
            btn.onclick = () => {
              activeHeatmap = activeHeatmap?.id === hm.id ? null : hm
              renderCategories()
              draw()
            }
            grid.append(btn)
          }
          container.append(grid)
        }
      }
    }
  }
  appendCustomFilterSections(container)
  arrangeFilterSections(container,layout,makeRow)
}

function renderCustomMarkers() {
  const listEl = get('custom-markers')
  if (!listEl) return
  listEl.replaceChildren()
  for (const point of points) {
    if (get('hide-completed').checked && completed.has(pointKey(point))) continue
    const row = document.createElement('li')
    const center = document.createElement('button')
    center.textContent = (point.kind === 'character' ? '◎ ' : '★ ') + pName(point)
    center.onclick = () => {
      scale = Math.max(scale, minimumScale() * 3)
      if (mobile) updateSidebar(true)
      left = canvas.clientWidth / 2 - point.x * width * scale + (mobile ? 0 : 160)
      top = canvas.clientHeight / 2 - point.y * height * scale
      openPopup(point)
    }
    const del = document.createElement('button')
    del.textContent = '×'
    del.onclick = async () => {
      del.disabled = true
      try {
        await deleteMarker(point)
      } catch {
        del.disabled = false
        if (get('hint')) get('hint').textContent = t('deleteError')
      }
    }
    row.append(center, del)
    listEl.append(row)
  }
}

function renderConsoles() {
  const status = get('scan-status')
  const results = get('consoles')
  if (!status || !results) return
  if (scanState === 'scanning') status.textContent = t('scanScanning')
  else if (scanState === 'found') status.textContent = t('scanFound')
  else if (scanState === 'empty') status.textContent = t('scanEmpty')
  else if (scanState === 'error') status.textContent = t('scanError')
  else status.textContent = t('scanIdle')

  results.replaceChildren()
  for (const c of lastConsoles) {
    const row = document.createElement('li')
    row.textContent = `${c.name} · ${c.address} · ${c.standby ? t('standby') : t('online')}`
    results.append(row)
  }
}

function updateVisible() {
  if (filterKey) {
    const filters = JSON.stringify([...activeCategories].sort())
    if (filters !== lastFilter) {
      lastFilter = filters
      storageSet(filterKey, filters)
    }
  }
  const query = get('search')?.value.trim().toLocaleLowerCase() || ''
  const hideDone = Boolean(get('hide-completed')?.checked)
  const places = currentPlaces()

  const filteredPlaces = places.filter(p => {
    if (!query && !activeCategories.has(filterCategoryOf(p))) return false
    if (hideDone && completed.has(pointKey(p))) return false
    const nRu = (p.name || '').toLocaleLowerCase()
    const nEn = (p.name_en || '').toLocaleLowerCase()
    return !query || nRu.includes(query) || nEn.includes(query) || (p.category || '').toLocaleLowerCase().includes(query)
  })

  const customPts = points.filter(p => (p.kind === 'pin' || p.kind === 'character') &&
    (!p.filterCategory || query || activeCategories.has(filterCategoryOf(p))) &&
    (!hideDone || !completed.has(pointKey(p))))
  visible = [...customPts, ...filteredPlaces]
  if (get('total-count')) get('total-count').textContent = places.length
  if (get('done-count')) get('done-count').textContent = places.filter(p => completed.has(pointKey(p))).length

  const searchList = get('search-results')
  const catContainer = get('categories')
  if (searchList && catContainer) {
    if (query) {
      catContainer.hidden = true
      searchList.hidden = false
      searchList.replaceChildren()
      for (const point of visible.slice(0, 40)) {
        const li = document.createElement('li')
        const btn = document.createElement('button')
        btn.textContent = pName(point)
        btn.onclick = () => {
          scale = Math.max(scale, minimumScale() * 3.5)
          if (mobile) updateSidebar(true)
          left = canvas.clientWidth / 2 - point.x * width * scale + (mobile ? 0 : 160)
          top = canvas.clientHeight / 2 - point.y * height * scale
          openPopup(point)
        }
        li.append(btn)
        searchList.append(li)
      }
    } else {
      catContainer.hidden = false
      searchList.hidden = true
    }
  }

  renderCustomMarkers()
  draw()
}

function applyLanguage() {
  document.documentElement.lang = lang
  if (storageGet('leonida.lang') !== lang) storageSet('leonida.lang', lang)
  const settings = backupText()
  get('reset-found').textContent = t('resetFound')
  get('settings-tab').textContent = settings.settings
  get('edit-icons').textContent = lang === 'ru' ? 'Редактор иконок' : 'Icon editor'
  get('theme-editor-open').textContent = lang === 'ru' ? 'Редактор темы' : 'Theme editor'
  get('theme-label').textContent = lang === 'ru' ? 'Цвет темы' : 'Theme color'
  const ruUpdates = lang === 'ru'
  get('updates-title').textContent = get('updates-open').textContent = ruUpdates ? 'Обновления' : 'Updates'
  get('updates-close').setAttribute('aria-label',ruUpdates ? 'Закрыть' : 'Close')
  get('check-update').querySelector('span').textContent = ruUpdates ? 'Проверить обновление программы' : 'Check for app updates'
  get('sync-author').querySelector('span').textContent = ruUpdates ? 'Синхронизировать с метками автора' : 'Sync with author markers'
  get('sync-hint').textContent = ruUpdates ? 'Загрузить метки и значки с GitHub. Ваши правки, удаления и отметки «Найдено» сохранятся.' : 'Download markers and icons from GitHub. Your edits, deletions and found status will be kept.'
  get('backup-save').textContent = settings.save
  get('backup-load').textContent = settings.load
  get('backup-hint').textContent = window.atlas?.saveBackup ? settings.hint : (lang === 'ru'
    ? 'Прогресс хранится в браузере. Сохраните отдельный JSON-файл перед очисткой данных сайта.'
    : 'Progress is stored in this browser. Save a JSON backup before clearing site data.')
  updateSidebar(mobile || storageGet('leonida.sidebar-collapsed') === '1')
  get('lang-switch')?.classList.toggle('is-en', lang === 'en')
  const tabLoc = document.querySelector('[data-tab="locations"]')
  const tabCust = document.querySelector('[data-tab="custom"]')
  const tabPs5 = document.querySelector('[data-tab="ps5"]')
  if (tabLoc) tabLoc.textContent = t('tabLocations')
  if (tabCust) tabCust.textContent = t('tabCustom')
  if (tabPs5) tabPs5.textContent = t('tabPs5')
  const sub = document.querySelector('.brand span')
  if (sub) sub.textContent = t('subtitle')
  if (get('search')) get('search').placeholder = t('searchPh')
  const secHeadSpan = document.querySelector('#tab-locations .section-head > span')
  if (secHeadSpan) secHeadSpan.textContent = t('allMarkers')
  get('reset-found').onclick = async event => {
    const button = event.currentTarget
    button.disabled = true
    try {
      const key = completedKey()
      if (!await saveProgress(key, [])) throw new Error('Cannot save progress')
      if (completedKey() !== key) return
      completed.clear()
      updateVisible()
      if (activePoint) openPopup(activePoint)
      await saveAutomaticBackup()
    } catch (error) {
      debugLog('RESET_FOUND_ERROR', {message: String(error)})
      alert(t('saveError'))
    } finally {
      button.disabled = false
    }
  }
  if (get('show-all')) get('show-all').textContent = t('show')
  if (get('hide-all')) get('hide-all').textContent = t('hide')
  const chkSpan = document.querySelector('.checkbox-row span')
  if (chkSpan) chkSpan.textContent = t('hideFound')
  if (get('add')) get('add').textContent = t('addPin')
  if (get('player')) get('player').textContent = t('addPlayer')
  if (get('import-map')) get('import-map').textContent = t('importMap')
  if (get('reference-map')) get('reference-map').textContent = t('refMap')
  if (get('default-map')) get('default-map').textContent = t('defMap')

  const customHeads = document.querySelectorAll('#tab-custom .section-head')
  if (customHeads[0]) customHeads[0].textContent = t('bgTitle')
  if (customHeads[1]) customHeads[1].textContent = t('savedTitle')

  const ps5Heads = document.querySelectorAll('#tab-ps5 .section-head')
  if (ps5Heads[0]) ps5Heads[0].textContent = t('rpTitle')
  if (ps5Heads[1]) ps5Heads[1].textContent = t('lanTitle')
  const rpDescEl = document.querySelector('#tab-ps5 > p.hint')
  if (rpDescEl) rpDescEl.textContent = t('rpDesc')
  const extLink = document.querySelector('#tab-ps5 .ext-link')
  if (extLink) extLink.textContent = t('rpGuide')

  if (get('scan')) get('scan').textContent = t('scanBtn')
  if (get('launch-rp')) get('launch-rp').textContent = t('launchRp')
  if (get('toggle-tracker')) {
    get('toggle-tracker').textContent = trackerRunning ? t('trackerStop') : t('trackerStart')
    get('toggle-tracker').setAttribute('aria-pressed', String(trackerRunning))
  }
  if (get('tracker-status')) {
    get('tracker-status').textContent = localizeTrackerDetail(lastTrackerDetail)
  }
  if (get('hint')) {
    get('hint').textContent = mode === 'character' ? t('hintPlayer')
      : mode === 'pin' ? t('hintPin') : t('hintDefault')
  }
  const progSpans = document.querySelectorAll('.progress-row > span')
  if (progSpans.length === 2) {
    progSpans[0].childNodes[0].textContent = t('found') + ' '
    progSpans[1].childNodes[0].textContent = t('total') + ' '
  }
  renderConsoles()
  renderCategories()
  updateVisible()
  if (mode === 'move') get('marker-move-status').textContent = t('hintMove')
  if (pinEditor) renderPinEditor()
  else if (activePoint) openPopup(activePoint)
}

function save(message) {
  storageSet(storageKey(), JSON.stringify(points))
  if (get('hint')) get('hint').textContent = message
  updateVisible()
}

function setMode(next) {
  if (mobile && next) updateSidebar(true)
  mode = next
  get('add')?.setAttribute('aria-pressed', String(mode === 'pin'))
  get('player')?.setAttribute('aria-pressed', String(mode === 'character'))
  canvas.classList.toggle('placing', Boolean(mode))
  if (get('crosshair')) get('crosshair').hidden = !mode
  const moveStatus = get('marker-move-status')
  moveStatus.hidden = mode !== 'move'
  moveStatus.textContent = mode === 'move' ? t('hintMove') : ''
  if (mode === 'move') popup.hidden = true
  else if (mode) openPopup(null)
  else closeIconPicker()
  if (get('hint')) {
    get('hint').textContent = mode === 'character' ? t('hintPlayer')
      : mode === 'pin' ? t('hintPin') : t('hintDefault')
  }
}

function place(screenX, screenY) {
  if (!mode || (!image && !reference)) return
  const x = (screenX - left) / (scale * width)
  const y = (screenY - top) / (scale * height)
  if (x < 0 || x > 1 || y < 0 || y > 1) return
  const kind = mode
  if (kind === 'move') {
    if (!pinEditor) { setMode(undefined); return }
    Object.assign(pinEditor.draft, {x, y})
    setMode(undefined)
    renderPinEditor()
    return
  }
  if (kind === 'pin') {
    setMode(undefined)
    openIconPicker(screenX, screenY, icon => {
      startPinEditor({
        id: crypto.randomUUID(), kind: 'pin', name: '', name_en: '', category: icon.key,
        icon_key: icon.key, x, y, images: [], createdAt: new Date().toISOString(),
      }, true)
    }, () => draw(), '')
    return
  }
  points = points.filter(p => p.kind !== 'character')
  const name = t('character')
  points.unshift({id: crypto.randomUUID(), kind, name, name_en: name, x, y})
  setMode(undefined)
  save(t('hintPlayer'))
  void persistCustomPinsForever()
}

async function scan() {
  const button = get('scan')
  if (!button) return
  button.disabled = true
  lastConsoles = []
  scanState = 'scanning'
  renderConsoles()
  try {
    const consoles = await window.atlas.discover()
    lastConsoles = consoles || []
    scanState = lastConsoles.length ? 'found' : 'empty'
  } catch {
    scanState = 'error'
  } finally {
    button.disabled = false
    renderConsoles()
  }
}

async function loadUiAssets() {
  try {
    const res = await fetch('./reference-map/ui.json')
    if (res.ok) uiData = await res.json()
  } catch {}
  try {
    if (uiData?.hasIcons) {
      spriteImage = new Image()
      spriteImage.src = './reference-map/icons.png'
      await spriteImage.decode()
    }
  } catch {}
  try {
    const hmRes = await fetch('./reference-map/heatmaps.json')
    if (hmRes.ok) heatmapsData = await hmRes.json()
  } catch {}
}

async function loadMap(id, remember = false) {
  let nextReference
  if (id === 'reference') {
    try {
      nextReference = await loadReferenceMap(() => {
        if (reference === nextReference) scheduleTileDraw()
      })
    } catch {
      nextReference = undefined
    }
  }
  let next
  if (!nextReference) {
    next = new Image()
    next.src = (id && id !== 'rockstar' && id !== 'reference') ? './maps/' + id : './leonida.jpg'
    await next.decode()
  }
  if (remember) {
    try { await window.atlas?.rememberMap?.(id) } catch {}
  }
  flushCamera()
  cameraKey = undefined
  cameraView = undefined
  filterKey = undefined
  mapId = (id === 'rockstar' || id === 'reference' || !id) ? '' : id
  reference = nextReference
  image = next
  selectedMap = reference ? 'reference' : mapId || 'rockstar'
  storageSet('leonida.selected-map', selectedMap)
  closeIconPicker()
  pinEditor = null
  activePoint = null
  popup.hidden = true

  width = reference?.width ?? image?.naturalWidth ?? 2805
  height = reference?.height ?? image?.naturalHeight ?? 3840
  points = loadPoints()
  await loadProgress()

  const places = reference?.points ?? (mapId ? [] : landmarks)
  try {
    const [records, savedDeleted] = await Promise.all([
      markerEdits(),
      mapDatabase('progress', 'readonly', store => store.get(deletedKey)).catch(() => undefined),
    ])
    let savedList = savedDeleted
    if (savedList === undefined) {
      try { savedList = JSON.parse(storageGet(deletedKey)) } catch {}
    }
    deletedMarkers = new Set([
      ...deletedList(savedList),
      ...records.filter(record => record.deleted).map(record => record.key),
    ])
    const normalizedDeleted = [...deletedMarkers].sort()
    if (JSON.stringify(deletedList(savedList).sort()) !== JSON.stringify(normalizedDeleted)) {
      await saveProgress(deletedKey, normalizedDeleted)
    }
    points = uniquePoints(points)
    const edits = new Map(records.filter(record => !record.deleted && !deletedMarkers.has(record.key))
      .map(record => [record.key, record.changes]))
    for (const point of places) {
      const key = pointKey(point)
      if (deletedMarkers.has(key)) continue
      const changes = edits.get(key)
      if (changes) Object.assign(point, {id: key}, changes)
    }
  } catch (error) {
    console.warn('Could not load marker edits', error)
  }
  setMode(undefined)
  filterSlugs.clear()
  if (reference) {
    for (const section of uiData?.sections || []) {
      for (const group of section.groups || []) {
        for (const item of group.items || []) filterSlugs.add(item.slug)
      }
    }
  }
  const workshopKey = 'leonida.icon-workshop.v1'
  let savedWorkshop
  try { savedWorkshop = await mapDatabase('progress', 'readonly', store => store.get(workshopKey)) } catch {}
  if (!savedWorkshop) {
    try { savedWorkshop = JSON.parse(storageGet(workshopKey)) } catch {}
  }
  if (savedWorkshop) iconWorkshop = {icons: {}, hidden: [], groups: ['Мои иконки'], labels: {}, setNames: {}, ...savedWorkshop}
  await loadCategoryIcons()
  await loadPersistedCustomPins()
  allCategories = [...new Set([
    ...currentPlaces().map(filterCategoryOf),
    ...points.map(filterCategoryOf).filter(Boolean),
    ...Object.keys(filterMarkerTemplates()),
    ...filterSlugs,
  ])].sort()
  filterKey = 'leonida.filters.v1.' + selectedMap
  let savedFilters
  try { savedFilters = JSON.parse(storageGet(filterKey)) } catch {}
  activeCategories = new Set(Array.isArray(savedFilters) ? savedFilters.map(canonicalFilterCategory) : allCategories)
  lastFilter = JSON.stringify([...activeCategories].sort())

  if (get('default-map')) get('default-map').hidden = id === 'rockstar'
  if (get('reference-map')) get('reference-map').hidden = id === 'reference'
  if (get('search')) get('search').value = ''
  setMode(undefined)
  const viewKey = 'leonida.camera.v1.' + (reference ? 'reference' : mapId || 'rockstar')
  const savedView = await readCamera(viewKey)
  cameraKey = viewKey
  if (savedView) {
    cameraView = savedView
    centerCamera(savedView)
  } else {
    fit()
  }
  applyLanguage()
}

async function changeMap(selection) {
  const buttons = ['import-map', 'default-map', 'reference-map'].map(get).filter(Boolean)
  buttons.forEach(b => { b.disabled = true })
  try {
    const id = selection ?? await window.atlas?.selectMap?.()
    if (id !== null && id !== undefined) await loadMap(id, true)
  } catch {
    if (get('hint')) get('hint').textContent = 'Не удалось открыть выбранную карту.'
  } finally {
    buttons.forEach(b => { b.disabled = false })
  }
}

if (get('lang-switch')) {
  get('lang-switch').onclick = () => {
    lang = lang === 'ru' ? 'en' : 'ru'
    applyLanguage()
  }
}
if (get('add')) get('add').onclick = () => setMode(mode === 'pin' ? undefined : 'pin')
if (get('player')) get('player').onclick = () => setMode(mode === 'character' ? undefined : 'character')
if (get('search')) get('search').oninput = updateVisible
get('hide-completed').onchange = event => {
  const hide = event.currentTarget.checked
  void saveProgress(hideFoundKey, hide)
  updateVisible()
  if (hide && activePoint && completed.has(pointKey(activePoint))) openPopup(null)
}
if (get('show-all')) get('show-all').onclick = () => { activeCategories = new Set(allCategories); renderCategories(); updateVisible() }
if (get('hide-all')) get('hide-all').onclick = () => { activeCategories.clear(); renderCategories(); updateVisible() }
if (get('reset')) get('reset').onclick = fit
if (get('zoom-in')) get('zoom-in').onclick = () => zoom(1.4)
if (get('zoom-out')) get('zoom-out').onclick = () => zoom(1 / 1.4)
if (get('scan')) get('scan').onclick = scan
if (get('import-map')) get('import-map').onclick = () => changeMap()
if (get('default-map')) get('default-map').onclick = () => changeMap('rockstar')
if (get('reference-map')) get('reference-map').onclick = () => changeMap('reference')

if (get('launch-rp')) {
  get('launch-rp').onclick = async () => {
    const res = await window.atlas?.launchRemotePlay?.()
    if (get('tracker-status')) {
      get('tracker-status').textContent = res?.ok ? t('rpLaunched') : t('rpNotFound')
    }
  }
}

if (get('toggle-tracker')) {
  get('toggle-tracker').onclick = async () => {
    const res = await window.atlas?.toggleTracker?.()
    trackerRunning = Boolean(res?.running)
    lastTrackerDetail = res?.detail || ''
    get('toggle-tracker').textContent = trackerRunning ? t('trackerStop') : t('trackerStart')
    get('toggle-tracker').setAttribute('aria-pressed', String(trackerRunning))
    if (get('tracker-status')) get('tracker-status').textContent = localizeTrackerDetail(lastTrackerDetail)
  }
}

window.atlas?.onTrackerStatus?.(({running, detail}) => {
  trackerRunning = Boolean(running)
  lastTrackerDetail = detail || ''
  if (get('toggle-tracker')) {
    get('toggle-tracker').textContent = trackerRunning ? t('trackerStop') : t('trackerStart')
    get('toggle-tracker').setAttribute('aria-pressed', String(trackerRunning))
  }
  if (get('tracker-status')) get('tracker-status').textContent = localizeTrackerDetail(lastTrackerDetail)
})

window.atlas?.onPlayerPosition?.(({x, y}) => {
  points = points.filter(p => p.kind !== 'character')
  points.unshift({
    id: 'remote-play-player',
    kind: 'character',
    name: t('character'),
    name_en: 'Player',
    x,
    y,
  })
  void persistCustomPinsForever()
  renderCustomMarkers()
  draw()
})

canvas.addEventListener('wheel', event => {
  event.preventDefault()
  zoom(event.deltaY < 0 ? 1.18 : 1 / 1.18, event.offsetX, event.offsetY)
}, {passive: false})
canvas.ondblclick = event => { if (!mode) zoom(1.8, event.offsetX, event.offsetY) }
canvas.onpointerdown = event => {
  if (event.button !== 0 || drag) return
  drag = {id: event.pointerId, x: event.clientX, y: event.clientY, left, top, moved: false}
  canvas.setPointerCapture(event.pointerId)
}
canvas.onpointermove = event => {
  if (drag?.id === event.pointerId) {
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y
    if (!drag.moved && Math.hypot(dx, dy) < 5) return
    drag.moved = true; left = drag.left + dx; top = drag.top + dy; draw()
    return
  }
  if (!mode) {
    const found = findPointAt(event.offsetX, event.offsetY)
    if (found !== hoveredPoint) { hoveredPoint = found; canvas.classList.toggle('hovering', Boolean(found)); draw() }
  }
}
canvas.onpointerup = event => {
  if (drag?.id !== event.pointerId) return
  const moved = drag.moved; drag = undefined
  if (moved) return
  if (mode) { place(event.offsetX, event.offsetY); return }
  openPopup(findPointAt(event.offsetX, event.offsetY))
}
canvas.onlostpointercapture = () => { drag = undefined }
if (mobile) {
  const {mobileMap} = await import('./mobile.js')
  mobileMap(canvas, {
    origin: () => ({left, top}),
    move(x, y) { left = x; top = y; draw() },
    pan(dx, dy) { left += dx; top += dy },
    zoom, updateSidebar,
    tapMap(x, y) {
      if (mode) place(x, y)
      else openPopup(findPointAt(x, y))
    },
  })
  window.mobileBack = () => {
    const modal = [...document.querySelectorAll('dialog[open]')].at(-1)
    const cancelTransform = modal?.querySelector('.is-transform button')
    if (cancelTransform) cancelTransform.click()
    else if (modal) {
      if (modal.dispatchEvent(new Event('cancel', {cancelable:true}))) modal.close()
    } else if (!get('gazeta-backdrop').hidden) get('gz-close').click()
    else if (iconPickerEl) closeIconPicker()
    else if (!get('atlas-sidebar').inert) updateSidebar(true)
    else if (mode === 'move') { setMode(undefined); renderPinEditor() }
    else if (mode) setMode(undefined)
    else if (!popup.hidden) openPopup(null)
    else return false
    return true
  }
}
canvas.onkeydown = event => {
  switch (event.key) {
    case 'ArrowUp': top += 50; break
    case 'ArrowDown': top -= 50; break
    case 'ArrowLeft': left += 50; break
    case 'ArrowRight': left -= 50; break
    case '+': case '=': zoom(1.4); break
    case '-': zoom(1 / 1.4); break
    case 'Escape':
      if (mode === 'move') { setMode(undefined); renderPinEditor() }
      else { setMode(undefined); openPopup(null) }
      break
    case 'Enter': place(canvas.clientWidth / 2, canvas.clientHeight / 2); break
    default: return
  }
  event.preventDefault()
  draw()
}

new ResizeObserver(() => {
  canvas.width = Math.max(1, Math.round(canvas.clientWidth * (devicePixelRatio || 1)))
  canvas.height = Math.max(1, Math.round(canvas.clientHeight * (devicePixelRatio || 1)))
  if (scale && cameraKey) {
    if (cameraView) centerCamera(cameraView)
    draw()
  }
}).observe(canvas)

async function initializeMapProfile() {
  if (storageGet('leonida.selected-map') !== null || storageGet('leonida.backup-imported')) return
  if (Object.keys(localStorage).some(key => key.startsWith('leonida.'))) return
  if ((await window.atlas?.loadCustomPins?.())?.length) return
  const response = await fetch('./initial-map.json')
  if (!response.ok) throw new Error('Initial map unavailable')
  const data = await response.json()
  if (data.version !== 1 || !Array.isArray(data.markers) || !Array.isArray(data.progress)) return
  let baseline
  try { baseline = authorData(data) } catch { /* Older bundled profiles still work. */ }
  const seededDeleted = baseline?.deleted ?? deletedList(data.progress.find(row => row[0] === deletedKey)?.[1] ?? [])
  // Check and seed both stores in a single transaction, even if two tabs start together.
  let created = false
  await mapDatabase(['markers', 'progress'], 'readwrite', transaction => {
    const markers = transaction.objectStore('markers')
    const progress = transaction.objectStore('progress')
    const markerCount = markers.count()
    const progressCount = progress.count()
    progressCount.onsuccess = () => {
      if (markerCount.result || progressCount.result) return
      for (const record of data.markers) markers.put(record)
      for (const [key, value] of data.progress) progress.put(value, key)
      if (seededDeleted.length) progress.put(seededDeleted, deletedKey)
      if (baseline) progress.put(baseline,baselineKey)
      created = true
    }
  })
  if (created) {
    for (const [key, value] of data.progress) storageSet(key, JSON.stringify(value))
    if (seededDeleted.length) storageSet(deletedKey, JSON.stringify(seededDeleted))
    for (const [key, value] of data.local) storageSet(key, value)
  }
}

let autoBackup
try {
  autoBackup = await window.atlas?.readAutoBackup?.()
  if (autoBackup) await applyBackup(autoBackup)
  else await initializeMapProfile()
} catch (error) {
  debugLog('BACKUP_RESTORE_ERROR', {message: String(error)})
}
lang = storageGet('leonida.lang') === 'en' ? 'en' : 'ru'
initBackupUI()
applyLanguage()
await loadUiAssets()
let initialMap = 'reference'
try {
  initialMap = storageGet('leonida.selected-map') || autoBackup?.map || await window.atlas?.currentMap?.() || 'reference' 
} catch {}
try {
  await loadMap(initialMap)
} catch {
  try { await loadMap('rockstar') } catch {}
}
backupReady = true
// The editor must capture the loaded workshop, never the temporary startup object.
get('edit-icons').onclick = () => openIconWorkshop()
get('edit-icons').disabled = false
setInterval(() => void saveAutomaticBackup(), 10 * 60 * 1000)
void saveAutomaticBackup()
if (!mobile) scan()

let newspaperData = null

async function fetchNewspaperJson() {
  try {
    const r = await fetch('./reference-map/newspaper.json?t=' + Date.now())
    if (!r.ok) return null
    return await r.json()
  } catch {
    return null
  }
}

function focusPointById(rawId) {
  if (!rawId) return false
  const rawStr = String(rawId).trim()
  const clean = rawStr.replace(/^collectpin:/i, '').trim()
  const hide = get('hide-completed').checked
  const pool = [...points, ...currentPlaces()].filter(point => !hide || !completed.has(pointKey(point)))
  const found = pool.find(pt => pt && (pt.id === rawStr || pt.id === clean || pt.id === 'collectpin:' + clean))
    || pool.find(pt => pt && clean && String(pt.id || '').toLowerCase().includes(clean.toLowerCase()))
  if (!found) return false

  const category = filterCategoryOf(found)
  if (category) activeCategories.add(category)
  if (typeof renderCategories === 'function') renderCategories()
  if (typeof updateVisible === 'function') updateVisible()
  if (Array.isArray(visible) && !visible.some(v => v === found || (v && found.id && v.id === found.id))) {
    visible = [found, ...visible]
  }

  const maxZ = reference ? referenceMaxScale : 4
  scale = maxZ
  const cw = (canvas && canvas.clientWidth) ? canvas.clientWidth : window.innerWidth
  const ch = (canvas && canvas.clientHeight) ? canvas.clientHeight : window.innerHeight
  left = cw / 2 - Number(found.x || 0) * width * scale
  top = ch / 2 - Number(found.y || 0) * height * scale

  if (typeof draw === 'function') draw()
  if (typeof openPopup === 'function') openPopup(found)
  return true
}



function renderNewspaperCard(item) {
  const imgs = (item.images || []).map(src => `<img src="${resolveAsset(src)}" alt="">`).join('')
  const ptBtn = item.pointId
    ? `<a href="#" class="gz-point" data-jump-pin="${item.pointId}">Показать точку на карте →</a>`
    : ''
  const extLinks = (item.links || [])
    .filter(link => !/^\s*(?:источник|source)\s*[:→↗]?\s*$/iu.test(link.label ?? ""))
    .map(l => `<a href="${l.href}" target="_blank" rel="noopener noreferrer">${l.label || '???????? '}</a>`).join('')
  return `
    <div class="gz-news">
      <div class="d">${item.date || ''}</div>
      <h4>${item.title || ''}</h4>
      <p>${item.text || ''}</p>
      ${imgs}
      ${ptBtn || extLinks ? `<div class="gz-news-links">${ptBtn}${extLinks}</div>` : ''}
    </div>`
}

function renderNewspaperSummary() {
  const places = currentPlaces()
  const categories = [
    {ru: 'Коллекционные карточки', en: 'Collectible cards', count: 0},
    {ru: 'Жёлтые ящики', en: 'Yellow loot boxes', count: 0},
    {ru: 'Пролёты под мостами', en: 'Under the bridge', count: 0},
    {ru: 'Тайники', en: 'Stashes', count: 0},
  ]
  let found = 0
  for (const point of places) {
    if (completed.has(pointKey(point))) found++
    const category = point.category || ''
    if (category === 'cards' || category === 'collectible_cards' || category.startsWith('card_')) categories[0].count++
    else if (category === 'loot_boxes' || category === 'yellow_loot_box') categories[1].count++
    else if (category === 'under_the_bridge' || category === 'under_the_bridges') categories[2].count++
    else if (category === 'stash') categories[3].count++
  }

  const english = lang === 'en'
  const locale = english ? 'en-US' : 'ru-RU'
  const format = new Intl.NumberFormat(locale)
  const form = new Intl.PluralRules(locale).select(places.length)
  const unit = english ? (form === 'one' ? 'point' : 'points')
    : ({one: 'точка', few: 'точки', many: 'точек'})[form] || 'точек'
  const categoryLine = categories
    .map(({ru, en, count}) => `${english ? en : ru} — ${format.format(count)}`)
    .join(' · ')
  return `<div class="gz-kick">${english ? 'ON THE MAP NOW' : 'НА КАРТЕ СЕЙЧАС'}</div>
    <h3 class="gz-head">${format.format(places.length)} ${unit.toLocaleUpperCase(locale)}</h3>
    <p class="gz-deck"><b class="g">${format.format(found)}</b> ${english ? 'found' : 'найдено'}
      · <b class="o">${format.format(places.length - found)}</b> ${english ? 'remaining' : 'осталось'}</p>
    <p class="gz-cats">${categoryLine}</p>`
}

function renderNewspaperModal(data) {
  const box = get('gz-content')
  if (!box) return
  if (!data || !data.ok) {
    box.innerHTML = '<p class="gz-deck">?????? ?????? ???? ?? ?????????. ???????  ????????.</p>'
    return
  }

  const mapFindsHtml = (data.mapFinds || []).map(renderNewspaperCard).join('')
  const freshHtml = (data.freshFinds || []).map(f => `
    <li>
      <button type="button" data-jump-pin="${f.pinId || ''}">
        <b>${f.title || f.pinId || ''}</b>
        <small>${f.categoryLabel || ''}</small>
      </button>
    </li>`).join('')
  const gtaNewsHtml = (data.gtaNews || []).map(renderNewspaperCard).join('')

  box.innerHTML = `
    <div class="gz-mast">
      <div class="gz-scout-row"><div class="gz-scout">${data.scout || 'COLLECTPIN SCOUT'}</div></div>
      <div class="gz-title">${data.title || 'LEONIDA DAILY'}</div>
      <div class="gz-skyline" aria-hidden="true"></div>
    </div>
    <div class="gz-line"><span>${data.dateStr || ''}</span><span>${data.issueNumber || ''}</span></div>
    ${mapFindsHtml ? `<section><div class="gz-sec">${data.mapSectionTitle || '??????? ?? ?????'}</div>${mapFindsHtml}</section>` : ''}
    ${renderNewspaperSummary()}
    ${freshHtml ? `<div class="gz-kick">${data.freshHeading || '?????? ???????'}</div><ul class="gz-feed">${freshHtml}</ul>` : ''}
    ${gtaNewsHtml ? `<div class="gz-sec">${data.gtaNewsSecTitle || '??????? GTA VI'}</div>${gtaNewsHtml}` : ''}
    ${data.footerNote ? `<p class="gz-cats" style="margin-top:14px;">${data.footerNote}</p>` : ''}
    <div class="gz-meta-bar">Обновлено: ${data.scannedAt ? new Date(data.scannedAt).toLocaleString() : '—'} · Новых точек добавлено: ${data.addedPointsCount || 0}</div>
  `

  box.querySelectorAll('[data-jump-pin]').forEach(el => {
    el.addEventListener('click', (ev) => {
      ev.preventDefault()
      const pid = el.getAttribute('data-jump-pin')
      get('gazeta-backdrop').hidden = true
      focusPointById(pid)
    })
  })
}

async function initNewspaperUI() {
  const btn = get('gazeta-btn')
  const backdrop = get('gazeta-backdrop')
  const closeBtn = get('gz-close')
  const refreshBtn = get('gz-refresh')
  const status = get('gz-refresh-status')
  if (!btn || !backdrop) return

  newspaperData = await fetchNewspaperJson()
  if (newspaperData?.hasUnread) btn.classList.add('unread')
  else btn.classList.remove('unread')

  btn.addEventListener('click', async () => {
    btn.classList.remove('unread')
    backdrop.hidden = false
    if (!newspaperData) newspaperData = await fetchNewspaperJson()
    renderNewspaperModal(newspaperData)
  })

  closeBtn?.addEventListener('click', () => { backdrop.hidden = true })
  backdrop.addEventListener('click', (ev) => { if (ev.target === backdrop) backdrop.hidden = true })

  refreshBtn?.addEventListener('click', async () => {
    refreshBtn.disabled = true
    status.hidden = false
    status.textContent = lang === 'en' ? 'Updating…' : 'Обновляем…'
    try {
      const result = await window.atlas?.refreshNewspaper()
      if (!result?.ok) throw new Error('Newspaper refresh failed')
      const updated = await fetchNewspaperJson()
      if (!updated) throw new Error('Newspaper is unavailable')
      newspaperData = updated
      renderNewspaperModal(newspaperData)
      status.textContent = lang === 'en' ? 'Updated' : 'Обновлено'
    } catch {
      status.textContent = lang === 'en' ? 'Could not update the newspaper' : 'Не удалось обновить газету'
    } finally {
      refreshBtn.disabled = false
    }
  })

  window.atlas?.onNewspaperUpdated(async () => {
    const updated = await fetchNewspaperJson()
    if (!updated) return
    newspaperData = updated
    btn.classList.toggle('unread', backdrop.hidden && Boolean(updated.hasUnread))
    if (!backdrop.hidden) renderNewspaperModal(updated)
  })
}

initNewspaperUI()



// --- Пользовательские метки: выбор иконки у курсора, смена при редактировании, сохранение в папку проекта ---
let filePickerInput = null

function ensureFilePickerInput() {
  if (filePickerInput) return filePickerInput
  const inp = document.createElement('input')
  inp.type = 'file'
  inp.accept = 'image/*'
  inp.style.display = 'none'
  document.body.appendChild(inp)
  filePickerInput = inp
  return inp
}

function getAllAvailableIcons() {
  const list = []
  const seen = new Set()
  const cpIcons = uiData?.collectpinIcons || {}
  for (const [slug, meta] of Object.entries(cpIcons)) {
    if (!meta || seen.has(slug)) continue
    seen.add(slug)
    list.push({
      key: slug,
      label: slug.replace(/^collectpin_/, '').replaceAll('_', ' ').replaceAll('-', ' '),
      type: 'svg',
      src: meta.src || '',
      color: meta.color || categoryColor(slug),
    })
  }
  const spMap = uiData?.iconMap || {}
  for (const [slug, sp] of Object.entries(spMap)) {
    if (!sp || seen.has(slug)) continue
    seen.add(slug)
    list.push({
      key: slug,
      label: slug.replaceAll('_', ' ').replaceAll('-', ' '),
      type: 'sprite',
      sprite: sp,
      color: categoryColor(slug),
    })
  }
  for (const [key, meta] of Object.entries(uiData?.editorIcons || {})) {
    list.push({
      ...meta, key, type: 'svg',
      label: ((lang === 'ru' && meta.labelRu) || meta.label).replace(/IGN|MapGenie|GTABase|CollectPin|Ferreira/gi, '').trim(),
      color: meta.color || categoryColor(key),
    })
  }
  if (!list.length) {
    list.push({
      key: 'custom_pin',
      label: t('myPin'),
      type: 'dot',
      color: '#ff9e44',
    })
  }
  for (const [key, meta] of Object.entries(iconWorkshop.icons)) {
    if (!list.some(item => item.key === key)) list.push({...meta, key, type: 'svg'})
  }
  return list.filter(item => !iconWorkshop.hidden.includes(item.key)).map(item =>
    iconWorkshop.icons[item.key] ? {...item, ...iconWorkshop.icons[item.key], key: item.key} : item)
}

function renderIconSwatch(iconItem, size = 26, lazy = false) {
  const wrap = document.createElement('span')
  wrap.dataset.swatchKey = iconItem.key || ''
  wrap.style.cssText = `display:inline-flex;align-items:center;justify-content:center;width:${size}px;height:${size}px;border-radius:50%;background:transparent;border:0;overflow:hidden;flex:0 0 auto;`
  if (iconItem.composed) {
    wrap.style.background = 'transparent'
    wrap.style.border = '0'
    wrap.style.borderRadius = '0'
  }
  if (iconItem.type === 'svg' && iconItem.src) {
    const img = document.createElement('img')
    img.src = resolveAsset(iconItem.src)
    img.alt = iconItem.label
    if (lazy) img.loading = 'lazy'
    const inner = iconItem.composed ? '100%' : '82%'
    img.style.cssText = `width:${inner};height:${inner};object-fit:contain;pointer-events:none;`
    wrap.appendChild(img)
  } else if (iconItem.type === 'sprite' && iconItem.sprite && spriteImage?.naturalWidth) {
    const sp = iconItem.sprite
    const inner = Math.round(size * 0.78)
    const c = document.createElement('canvas')
    c.width = inner
    c.height = inner
    c.style.cssText = `width:${inner}px;height:${inner}px;pointer-events:none;`
    const g = c.getContext('2d')
    g.drawImage(spriteImage, sp.x, sp.y, sp.w, sp.h, 0, 0, inner, inner)
    wrap.appendChild(c)
  } else {
    wrap.style.background = 'transparent'
  }
  return wrap
}

function closeIconPicker() {
  if (iconPickerEl) {
    iconPickerEl.remove()
    iconPickerEl = null
  }
}

function persistCustomPinsForever() {
  const customOnly = uniquePoints(points.filter(p => p.kind === 'pin' || p.kind === 'character'))
  const sentImages = new Map(customOnly.map(p => [p.id, p.images]))
  const snapshot = customOnly.map(p => ({...p}))
  const key = storageKey()
  storageSet(key, JSON.stringify(snapshot))

  pendingPinWrite = pendingPinWrite.then(async () => {
    try {
      await saveProgress(key, snapshot)
      if (mapId) return
      const response = await window.atlas?.saveCustomPins(snapshot)
      if (!Array.isArray(response?.pins) || storageKey() !== key) return
      const imagesById = new Map(response.pins.map(pin => [pin.id, pin.images]))
      for (const pin of points) {
        if (imagesById.has(pin.id) && pin.images === sentImages.get(pin.id)) pin.images = imagesById.get(pin.id)
      }
      await saveProgress(key, points)
    } catch {
      // Local storage already contains the edit if the desktop copy is unavailable.
    }
  })
  return pendingPinWrite
}

async function loadPersistedCustomPins() {
  const key = storageKey()
  try {
    const saved = await mapDatabase('progress', 'readonly', store => store.get(key))
    if (Array.isArray(saved)) {
      points = uniquePoints(saved)
      return
    }
  } catch {}
  if (storageGet(key) !== null || mapId || storageGet('leonida.backup-imported') === '1') return
  try {
    const saved = await window.atlas?.loadCustomPins()
    if (Array.isArray(saved)) {
      points = uniquePoints(saved)
      await saveProgress(key, points)
    }
  } catch {}
}

function pinIcon(point) {
  const icons = getAllAvailableIcons()
  return icons.find(icon => icon.key === markerIconKey(point)) || icons[0]
}

function placeCard(card, x, y) {
  const pad = 12
  const leftEdge = Math.max(pad, Math.min(innerWidth - card.offsetWidth - pad, x - card.offsetWidth / 2))
  const topEdge = y - card.offsetHeight - 12
  const topEdgeClamped = Math.max(pad, Math.min(innerHeight - card.offsetHeight - pad,
    topEdge >= pad ? topEdge : y + 12))
  card.style.left = `${leftEdge}px`
  card.style.top = `${topEdgeClamped}px`
}

function openIconPicker(x, y, onPick, onCancel = () => draw(), currentIconKey = '') {
  closeIconPicker()
  popup.hidden = true
  const picker = document.createElement('section')
  picker.id = 'custom-icon-picker'
  picker.className = 'popup icon-picker'
  picker.setAttribute('role', 'dialog')
  picker.setAttribute('aria-label', t('chooseIcon'))

  const title = document.createElement('h2')
  title.textContent = t('chooseIcon')
  const close = document.createElement('button')
  close.type = 'button'
  close.className = 'popup-close'
  close.textContent = '×'
  close.setAttribute('aria-label', t('closeCard'))
  close.onclick = () => { closeIconPicker(); onCancel() }

  const grid = document.createElement('div')
  grid.className = 'icon-picker-grid'
  const icons = getAllAvailableIcons()
  const source = document.createElement('select')
  source.className = 'icon-picker-source'
  source.setAttribute('aria-label', t('iconSource'))
  for (const [key, label] of [['', t('allIcons')], ...iconSets()]) {
    source.add(new Option(label, key))
  }

  const highlightCurrent = () => {
    let selectedButton = null
    for (const child of grid.children) {
      const key = child.dataset.iconKey || ''
      const match = currentIconKey && (key === currentIconKey || key.trim().toLowerCase() === String(currentIconKey).trim().toLowerCase())
      if (match) {
        child.setAttribute('aria-pressed', 'true')
        child.classList.add('icon-picker-selected')
        selectedButton = child
        break
      }
    }
    if (selectedButton) {
      const position = selectedButton.getBoundingClientRect()
      grid.scrollTop += position.top - grid.getBoundingClientRect().top + (position.height - grid.clientHeight) / 2
      selectedButton.focus({preventScroll: true})
    } else {
      grid.querySelector('button')?.focus({preventScroll: true})
    }
  }
  const renderIcons = () => {
    grid.replaceChildren()
    const visible = sortedIcons(icons, iconWorkshop, iconSets(), source.value)
    for (const icon of visible) {
      const button = document.createElement('button')
      button.type = 'button'
      button.dataset.iconKey = icon.key
      button.title = icon.source ? icon.label : localizedCategory(icon.key, icon.label)
      button.setAttribute('aria-label', button.title)
      button.append(renderIconSwatch(icon, 26, true))
      button.onclick = () => { closeIconPicker(); onPick(icon) }
      button.oncontextmenu = event => {
        event.preventDefault()
        event.stopPropagation()
        closeIconPicker()
        openIconWorkshop(icon.key)
      }
      grid.append(button)
    }
    grid.scrollTop = 0
    if (grid.isConnected) highlightCurrent()
  }
  source.onchange = renderIcons
  renderIcons()
  picker.append(title, close, source, grid)
  document.body.append(picker)
  iconPickerEl = picker
  placeCard(picker, x, y)
  highlightCurrent()
}

function startPinEditor(point, isNew = false) {
  activePoint = point
  pinEditor = {point, draft: {...point}, isNew}
  renderPinEditor()
}

function renderPinEditor() {
  if (!pinEditor || mode === 'move') return
  const editor = pinEditor
  const {point, draft, isNew} = editor
  const personal = point.kind === 'pin' || point.kind === 'character'
  popup.classList.add('pin-editor')
  popup.hidden = false
  popup.replaceChildren()

  const head = document.createElement('div')
  head.className = 'popup-title-row'
  const iconButton = document.createElement('button')
  iconButton.type = 'button'
  iconButton.className = 'pin-editor-icon'
  iconButton.setAttribute('aria-label', t('chooseIcon'))
  iconButton.append(renderIconSwatch(pinIcon(draft)))
  iconButton.onclick = () => {
    const {x, y} = screenPos(draft)
    openIconPicker(x, y, icon => {
      draft.icon_key = icon.key
      draft.iconEditedAt = Date.now()
      if (point.kind === 'pin') draft.category = icon.key
      renderPinEditor()
    }, renderPinEditor, pinIcon(draft).key)
  }
  const title = document.createElement('strong')
  title.textContent = t('editMarker')
  head.append(iconButton, title)

  const close = document.createElement('button')
  close.type = 'button'
  close.className = 'popup-close'
  close.textContent = '×'
  close.setAttribute('aria-label', t('closeCard'))
  close.onclick = () => openPopup(isNew ? null : point)

  const imageButton = document.createElement('button')
  imageButton.type = 'button'
  imageButton.className = 'pin-image-slot'
  imageButton.setAttribute('aria-label', t('pinImage'))
  if (draft.images?.[0]) {
    const image = document.createElement('img')
    image.src = markerImageSrc(draft.images[0])
    image.alt = ''
    imageButton.append(image)
  } else imageButton.textContent = t('pinImage')
  imageButton.onclick = () => {
    const picker = ensureFilePickerInput()
    picker.onchange = () => {
      const file = picker.files?.[0]
      if (!file) return
      const reader = new FileReader()
      reader.onload = () => {
        if (pinEditor !== editor) return
        draft.images = [String(reader.result)]
        renderPinEditor()
      }
      reader.readAsDataURL(file)
      picker.value = ''
    }
    picker.click()
  }

  const name = document.createElement('input')
  name.type = 'text'
  const titleField = personal || lang === 'ru' ? 'name' : 'name_en'
  const textField = personal ? 'description' : draft.desc != null || draft.desc_en != null
    ? (lang === 'ru' ? 'desc' : 'desc_en')
    : (lang === 'ru' ? 'description' : 'description_en')
  name.value = draft[titleField] ?? pName(draft)
  name.placeholder = isNew ? t('myPin') : t('pinTitle')
  name.setAttribute('aria-label', t('pinTitle'))
  name.oninput = () => { draft[titleField] = name.value }
  const description = document.createElement('textarea')
  name.spellcheck = description.spellcheck = true
  description.rows = 3
  description.value = draft[textField] ?? pDesc(draft)
  description.placeholder = t('pinDescription')
  description.setAttribute('aria-label', t('pinDescription'))
  description.oninput = () => { draft[textField] = description.value }

  const categoryLabel = document.createElement('label')
  categoryLabel.className = 'pin-category-label'
  categoryLabel.textContent = t('filterCategory')
  const categorySelect = document.createElement('button')
  categorySelect.type = 'button'
  categorySelect.className = 'choose-category'
  const current = filterCategoryOf(draft)
  categorySelect.textContent = current ? localizedCategory(current) : t('noCategory')
  categorySelect.onclick = () => {
    const dialog = document.createElement('dialog')
    dialog.className = 'category-search'
    dialog.innerHTML = '<header><input type="search" autofocus><button type="button">×</button></header><div></div>'
    const search = dialog.querySelector('input'), list = dialog.querySelector('div')
    search.placeholder = lang === 'ru' ? 'Поиск категории…' : 'Search categories…'
    search.setAttribute('aria-label',search.placeholder)
    dialog.querySelector('button').onclick = () => dialog.close()
    dialog.onclose = () => dialog.remove()
    const choices = new Map()
    if (personal) choices.set('',t('noCategory'))
    for (const slug of [...filterSlugs,...allCategories,...Object.keys(filterMarkerTemplates())]) {
      if (slug && !iconWorkshop.deletedFilterCategories?.includes(slug)) choices.set(slug,localizedCategory(slug))
    }
    const normalize = s => s.toLowerCase().replaceAll('ё','е').trim()
    function render() {
      list.replaceChildren()
      const term = normalize(search.value)
      for (const [slug,label] of choices) {
        if (!normalize(label).includes(term)) continue
        const button = document.createElement('button')
        button.textContent = label
        button.setAttribute('aria-pressed',String(slug === filterCategoryOf(draft)))
        button.onclick = () => {
          const template = filterMarkerTemplates()[slug]
          if (personal) {
            draft.filterCategory = slug
            draft.filterGroup = template?.filterGroup
            draft.filterSection = template?.filterSection
          } else draft.category = slug
          categorySelect.textContent = label
          iconButton.replaceChildren(renderIconSwatch(pinIcon(draft)))
          dialog.close()
          draw()
        }
        list.append(button)
      }
      if (!list.children.length) list.textContent = lang === 'ru' ? 'Ничего не найдено' : 'No results'
      list.scrollTop = 0
    }
    search.oninput = render
    search.onkeydown = e => {
      if (e.key === 'Enter') { e.preventDefault(); list.querySelector('button')?.click() }
    }
    document.body.append(dialog)
    render()
    dialog.showModal()
    list.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'center'})
  }
  categoryLabel.append(categorySelect)

  const form = document.createElement('form')
  const actions = document.createElement('div')
  actions.className = 'popup-actions'
  const save = document.createElement('button')
  save.type = 'submit'
  save.textContent = t('savePin')
  const remove = document.createElement('button')
  remove.type = 'button'
  remove.textContent = t('deletePin')
  remove.className = 'pin-delete'
  const move = document.createElement('button')
  move.type = 'button'
  move.textContent = t('movePin')
  move.onclick = () => {
    setMode('move')
    canvas.focus({preventScroll: true})
  }
  const status = document.createElement('div')
  status.hidden = true
  status.setAttribute('role', 'alert')
  remove.onclick = async () => {
    if (isNew) { openPopup(null); return }
    save.disabled = true
    remove.disabled = true
    move.disabled = true
    try {
      await deleteMarker(point)
    } catch {
      status.textContent = t('deleteError')
      status.hidden = false
      save.disabled = false
      remove.disabled = false
      move.disabled = false
    }
  }
  form.onsubmit = async event => {
    event.preventDefault()
    save.disabled = true
    remove.disabled = true
    move.disabled = true
    if (personal) {
      draft.name = draft.name.trim() || I18N.ru.myPin
      draft.name_en = name.value.trim() || I18N.en.myPin
      draft.description = (draft.description || '').trim()
      draft.description_en = draft.description
    } else {
      const changes = {x: draft.x, y: draft.y, category: draft.category}
      for (const key of ['name', 'name_en', 'description', 'description_en', 'desc', 'desc_en', 'icon_key', 'iconEditedAt', 'images']) {
        if (draft[key] !== undefined) changes[key] = typeof draft[key] === 'string' ? draft[key].trim() : draft[key]
      }
      const key = pointKey(point)
      try {
        await markerEdits({key, changes})
      } catch {
        status.textContent = t('saveError')
        status.hidden = false
        save.disabled = false
        remove.disabled = false
        move.disabled = false
        return
      }
      Object.assign(draft, {id: key}, changes)
    }
    Object.assign(point, draft)
    if (point.filterGroup && !filterMarkerTemplates()[point.filterCategory]) rememberFilterMarker(point)
    if (isNew) points.unshift(point)
    if (isNew && point.filterGroup) {
      const category = filterCategoryOf(point)
      activeCategories.add(category)
      if (!allCategories.includes(category)) allCategories.push(category)
    }
    if (pinEditor === editor) openPopup(point)
    renderCategories()
    updateVisible()
    if (personal) await persistCustomPinsForever()
  }
  actions.append(save, move, remove)
  form.append(imageButton, name, description, categoryLabel, status, actions)
  popup.append(head, close, form)
  const {x, y} = screenPos(draft)
  placeCard(popup, x, y)
  draw()
}




function iconSets() {
  const base = [['atlas', 'Иконки атласа'], ['ferreira', 'Набор 1'], ['collectpin', 'Набор 2'],
    ['gtabase', 'Набор 3'], ['ign', 'Набор 4']]
  const names = iconWorkshop.setNames || {}
  const sets = [...base, ...iconWorkshop.groups.filter(group => !base.some(([id]) => id === group)).map(group => [group, group])]
    .map(([id, name]) => [id, names[id] || name])
  const deleted = new Set(iconWorkshop.deletedSets || [])
  const order = iconWorkshop.setOrder || []
  return sets.filter(([id]) => !deleted.has(id)).sort(([a], [b]) => {
    const rank = id => order.includes(id) ? order.indexOf(id) : order.length + sets.findIndex(([key]) => key === id)
    return rank(a) - rank(b)
  })
}

function editTextDialog(title, value, commit) {
  const dialog = document.createElement('dialog')
  const form = document.createElement('form')
  form.className = 'text-edit-form'
  const label = document.createElement('label')
  label.textContent = title
  const input = document.createElement('input')
  input.value = value
  label.append(input)
  const actions = document.createElement('div')
  actions.className = 'work-tools'
  const save = document.createElement('button')
  save.textContent = 'Сохранить'
  const cancel = document.createElement('button')
  cancel.type = 'button'
  cancel.textContent = 'Отмена'
  cancel.onclick = () => dialog.close()
  form.onsubmit = event => {
    event.preventDefault()
    if (!input.value.trim()) return
    commit(input.value.trim())
    dialog.close()
  }
  actions.append(save, cancel)
  form.append(label, actions)
  dialog.append(form)
  document.body.append(dialog)
  dialog.onclose = () => dialog.remove()
  dialog.showModal()
  input.focus()
  input.select()
}

function openIconWorkshop(initialIconKey = '') {
  if (!backupReady) return
  showIconWorkshop({
    initialKey: initialIconKey, workshop: iconWorkshop, getIcons: getAllAvailableIcons,
    getSets: iconSets, swatch: renderIconSwatch, getSprite: () => spriteImage,
    resolveAsset, editText: editTextDialog, cropImage: cropImportedIcon,
    persist() {
      cpIconCache.clear()
      const saved = saveProgress('leonida.icon-workshop.v1', iconWorkshop)
      renderCategories()
      draw()
      return saved
    },
  })
}

function cropImportedIcon(image, asLayer = false) {
  return new Promise(resolve => {
    const dialog = document.createElement('dialog')
    dialog.className = 'icon-crop-dialog'
    dialog.innerHTML = '<h2>Выберите область иконки</h2><p>Перемещайте квадрат по изображению. Потяните его угол или измените размер ползунком.</p><div class="cut-tools"><button data-smart>Умное удаление фона</button><button data-fit>Вместить целиком</button><button data-original disabled>Вернуть исходник</button></div><canvas class="icon-crop-image"></canvas><label>Размер области <input class="icon-crop-size" type="range" min="1" step="1"></label><div class="icon-crop-result"><span>Результат 32 × 32</span><canvas width="32" height="32"></canvas></div><div class="work-tools"><button data-crop-save>Сохранить в набор</button><button data-crop-cancel>Отмена</button></div>'
    const canvas = dialog.querySelector('.icon-crop-image')
    if (asLayer) dialog.querySelector('[data-crop-save]').textContent = 'Добавить слой'
    const ctx = canvas.getContext('2d')
    const preview = dialog.querySelector('.icon-crop-result canvas')
    const output = preview.getContext('2d')
    const slider = dialog.querySelector('.icon-crop-size')
    const original = image
    const width = image.naturalWidth || image.width, height = image.naturalHeight || image.height
    const ratio = Math.min(10, 520 / width, 390 / height)
    canvas.width = Math.max(1, Math.round(width * ratio))
    canvas.height = Math.max(1, Math.round(height * ratio))
    let size = Math.min(width, height)
    let x = (width - size) / 2, y = (height - size) / 2
    let drag, result = null
    slider.max = Math.max(width,height)
    slider.value = size
    const clamp = () => {
      size = Math.max(1, Math.min(Math.max(width,height), size))
      x = size>width ? (width-size)/2 : Math.max(0, Math.min(width-size,x))
      y = size>height ? (height-size)/2 : Math.max(0, Math.min(height-size,y))
    }
    const render = () => {
      clamp()
      slider.value = Math.round(size)
      ctx.clearRect(0,0,canvas.width,canvas.height)
      ctx.drawImage(image,0,0,canvas.width,canvas.height)
      const sx=x/width*canvas.width, sy=y/height*canvas.height
      const sw=size/width*canvas.width, sh=size/height*canvas.height
      ctx.fillStyle='#0009'
      ctx.fillRect(0,0,canvas.width,sy)
      ctx.fillRect(0,sy+sh,canvas.width,canvas.height-sy-sh)
      ctx.fillRect(0,sy,sx,sh)
      ctx.fillRect(sx+sw,sy,canvas.width-sx-sw,sh)
      ctx.strokeStyle='white';ctx.lineWidth=2
      ctx.strokeRect(sx,sy,sw,sh)
      ctx.fillStyle='white';ctx.fillRect(sx+sw-5,sy+sh-5,10,10)
      output.clearRect(0,0,32,32)
      output.imageSmoothingEnabled=true
      output.imageSmoothingQuality='high'
      output.drawImage(image,-x*32/size,-y*32/size,width*32/size,height*32/size)
    }
    const position = event => {
      const rect=canvas.getBoundingClientRect()
      return {x:(event.clientX-rect.left)*width/rect.width,y:(event.clientY-rect.top)*height/rect.height}
    }
    canvas.onpointerdown=event=>{
      const point=position(event)
      const rect=canvas.getBoundingClientRect()
      const tolerance=12*width/rect.width
      const resize=Math.abs(point.x-x-size)<tolerance&&Math.abs(point.y-y-size)<tolerance
      if(!resize&&(point.x<x||point.y<y||point.x>x+size||point.y>y+size)){
        x=point.x-size/2;y=point.y-size/2;clamp()
      }
      drag={point,x,y,size,resize}
      canvas.setPointerCapture(event.pointerId)
      render()
    }
    canvas.onpointermove=event=>{
      if(!drag)return
      const point=position(event)
      if(drag.resize){
        size=Math.min(Math.max(1,drag.size+Math.max(point.x-drag.point.x,point.y-drag.point.y)),width-x,height-y)
      }else{
        x=drag.x+point.x-drag.point.x;y=drag.y+point.y-drag.point.y
      }
      render()
    }
    canvas.onpointerup=canvas.onpointercancel=()=>{drag=null}
    slider.oninput=()=>{
      const centerX=x+size/2, centerY=y+size/2
      size=Number(slider.value);x=centerX-size/2;y=centerY-size/2;render()
    }
    const restore=dialog.querySelector('[data-original]')
    restore.onclick=()=>{image=original;restore.disabled=true;render()}
    dialog.querySelector('[data-fit]').onclick=()=>{size=Math.max(width,height);x=y=0;render()}
    dialog.querySelector('[data-smart]').onclick=async()=>{
      const cut=await smartCutout(image)
      if(!cut || !dialog.open)return
      image=cut;restore.disabled=false;render()
    }
    dialog.querySelector('[data-crop-save]').onclick=()=>{
      result=document.createElement('canvas');result.width=result.height=32
      result.getContext('2d').drawImage(preview,0,0)
      dialog.close()
    }
    dialog.querySelector('[data-crop-cancel]').onclick=()=>dialog.close()
    dialog.onclose=()=>{dialog.remove();resolve(result)}
    document.body.append(dialog)
    render()
    dialog.showModal()
  })
}
