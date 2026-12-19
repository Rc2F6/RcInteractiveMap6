import {installSpelling} from './spelling.mjs'
import {app, BrowserWindow, Menu, dialog, ipcMain, net, protocol, shell} from 'electron'
import {execFile, spawn} from 'node:child_process'
import {createHash} from 'node:crypto'
import {appendFile, mkdir, readFile, stat, writeFile} from 'node:fs/promises'
import {createServer} from 'node:http'
import {dirname, extname, join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {promisify} from 'node:util'
import {registerBackupHandlers} from './atlas-backup.mjs'
import {downloadUpdate, findUpdate} from './atlas-update.mjs'
import {discover} from './discovery.mjs'
import {scanNewspaper} from './newspaper-scan.mjs'
import { appendFileSync } from 'node:fs'
const runtimeLogFile = join(process.cwd(), 'app_runtime.log')
function writeRuntimeLog(tag, payload = null) {
  try {
    const line = `[${new Date().toISOString()}] ${tag}${payload !== null ? ' ' + (typeof payload === 'string' ? payload : JSON.stringify(payload)) : ''}\n`
    appendFileSync(runtimeLogFile, line, 'utf8')
  } catch {}
}


const execFileAsync = promisify(execFile)

protocol.registerSchemesAsPrivileged([{
  scheme: 'leonida',
  privileges: {
    standard: true,
    secure: true,
    supportFetchAPI: true,
    corsEnabled: true,
    stream: true,
  },
}])

const base = 'leonida://atlas'
const rootDir = fileURLToPath(new URL('./', import.meta.url))
const startupLogFile = join(rootDir, 'startup_debug.log')
async function writeStartupLog(msg, extra = null) {
  try {
    const line = `[${new Date().toISOString()}] ${msg}` + (extra !== null ? ` ${JSON.stringify(extra)}` : '') + '\n'
    await appendFile(startupLogFile, line, 'utf8')
  } catch {}
}

const publicDir = fileURLToPath(new URL('./public/', import.meta.url))
const logFile = join(rootDir, 'remote_play_debug.log')

async function writeRpLog(msg, extra = null) {
  const ts = new Date().toISOString()
  let line = `[${ts}] ${msg}`
  if (extra !== null) {
    try {
      line += `\n${typeof extra === 'string' ? extra : JSON.stringify(extra, null, 2)}`
    } catch {
      line += `\n${String(extra)}`
    }
  }
  line += '\n'
  try {
    await appendFile(logFile, line, 'utf8')
  } catch {}
}

async function listRelevantProcesses() {
  try {
    const {stdout} = await execFileAsync('tasklist', ['/FO', 'CSV', '/NH'], {windowsHide: true})
    return stdout
      .split(/\r?\n/)
      .filter(l => /remoteplay|msedgewebview2|sony|psremote/i.test(l))
  } catch (err) {
    return [`tasklist error: ${err.message}`]
  }
}

const assets = new Map([
  ['/order-preview.js', 'order-preview.js'],
  ['/photo-viewer.js', 'photo-viewer.js'],
  ['/media-search.js', 'media-search.js'],
  ['/media-browser.js', 'media-browser.js'],
  ['/smart-cutout.js', 'smart-cutout.js'],
  ['/author-sync.js', 'author-sync.js'],
  ['/initial-map.json', 'initial-map.json'],
  ['/reference-map.js', 'reference-map.js'],
  ['/reference-map/atlas.json', 'reference-map/atlas.json'],
  ['/reference-map/ui.json', 'reference-map/ui.json'],
  ['/reference-map/icons.png', 'reference-map/icons.png'],
  ['/leonida-icon.ico', 'leonida-icon.ico'],
  ['/reference-map/heatmaps.json', 'reference-map/heatmaps.json'],
  ['/', 'index.html'],
  ['/app.js', 'app.js'],
  ['/backup-format.js', 'backup-format.js'],
  ['/backdrop.js', 'backdrop.js'],
  ['/icon-workshop.js', 'icon-workshop.js'],
  ['/icon-studio.js', 'icon-studio.js'],
  ['/icon-document.js', 'icon-document.js'],
  ['/icon-paint-tools.js', 'icon-paint-tools.js'],
  ['/icon-flood.js', 'icon-flood.js'],
  ['/style.css', 'style.css'],
  ['/icon-studio.css', 'icon-studio.css'],
  ['/leonida.jpg', 'leonida.jpg'],
])
const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
}
const allowedLinks = new Set([
  'https://www.playstation.com/en-gb/support/games/playstation-remote-play-on-pc-and-mac/',
  'https://www.rockstargames.com/VI/media',
])
let window
let activeScan
let trackerProc = null
let bridgeServer = null

function sendTrackerStatus(running, detail = '') {
  try {
    if (window && !window.isDestroyed()) {
      window.webContents.send('tracker:status', {running, detail})
    }
  } catch {}
}

function startTrackerBridge() {
  if (bridgeServer) return
  bridgeServer = createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/player') {
      let body = ''
      req.on('data', chunk => { body += chunk })
      req.on('end', () => {
        try {
          const data = JSON.parse(body)
          if (typeof data.x === 'number' && typeof data.y === 'number') {
            if (window && !window.isDestroyed()) {
              window.webContents.send('player:position', {
                x: Math.max(0, Math.min(1, data.x)),
                y: Math.max(0, Math.min(1, data.y)),
              })
            }
          }
          res.writeHead(200, {'Content-Type': 'application/json'})
          res.end('{"ok":true}')
        } catch {
          res.writeHead(400)
          res.end('{"ok":false}')
        }
      })
      return
    }
    res.writeHead(404)
    res.end()
  })
  bridgeServer.on('error', () => {})
  bridgeServer.listen(47821, '127.0.0.1')
}

async function startTrackerProcess() {
  if (trackerProc && !trackerProc.killed) {
    return {running: true, detail: 'Трекер уже запущен.'}
  }
  const scriptPath = join(rootDir, 'remote_play_tracker.py')
  try {
    await stat(scriptPath)
  } catch {
    const msg = 'Не найден remote_play_tracker.py в папке проекта.'
    sendTrackerStatus(false, msg)
    return {running: false, detail: msg}
  }

  try {
    trackerProc = spawn('python', ['-X', 'utf8', scriptPath], {
      cwd: rootDir,
      windowsHide: true,
      env: {
        ...process.env,
        PYTHONIOENCODING: 'utf-8',
        PYTHONUTF8: '1',
      },
    })
  } catch (err) {
    const msg = `Ошибка запуска трекера: ${err.message}`
    sendTrackerStatus(false, msg)
    return {running: false, detail: msg}
  }

  trackerProc.on('error', err => {
    trackerProc = null
    sendTrackerStatus(false, `Ошибка процесса Python: ${err.message}`)
  })
  trackerProc.stdout?.on('data', chunk => {
    const line = chunk.toString('utf8').trim().split('\n').pop()
    if (line) sendTrackerStatus(true, line)
  })
  trackerProc.stderr?.on('data', chunk => {
    const line = chunk.toString('utf8').trim().split('\n').pop()
    if (line) sendTrackerStatus(true, line)
  })
  trackerProc.on('exit', () => {
    trackerProc = null
    sendTrackerStatus(false, 'Трекер завершил работу.')
  })

  const statusText = 'Трекер запущен автоматически — ждёт окно PS Remote Play...'
  sendTrackerStatus(true, statusText)
  return {running: true, detail: statusText}
}

function stopTrackerProcess() {
  if (trackerProc && !trackerProc.killed) {
    try { trackerProc.kill() } catch {}
    trackerProc = null
  }
  sendTrackerStatus(false, 'Трекер остановлен.')
  return {running: false, detail: 'Трекер остановлен.'}
}

function buildCsp() {
  return [
    "default-src 'self' leonida:",
    "script-src 'self' leonida:",
    "script-src-elem 'self' leonida:",
    "style-src 'self' 'unsafe-inline' leonida:",
    "style-src-elem 'self' 'unsafe-inline' leonida:",
    "img-src https://upload.wikimedia.org https://thumb.wikimedia.org 'self' data: blob: leonida:",
    "connect-src https://api.simplesvg.com https://api.unisvg.com https://upload.wikimedia.org https://thumb.wikimedia.org https://commons.wikimedia.org https://speller.yandex.net https://translate.googleapis.com 'self' leonida: https://raw.githubusercontent.com/Rc2F6/RcInteractiveMap6/main/public/initial-map.json",
    "font-src 'self' data: leonida:",
    "frame-ancestors 'none'",
    "base-uri 'self'",
  ].join('; ')
}


const appDir = dirname(fileURLToPath(import.meta.url))
const appTitle = 'Леонида · Атлас GTA VI'
const appUserModelId = 'Leonida.Atlas.GTAVI'
const appIconPath = join(publicDir, 'leonida-icon.ico')
if (process.platform === 'win32') app.setAppUserModelId(appUserModelId)

let newspaperTimer = null
let newspaperScan = null

function runNewspaperScan(reason = 'timer') {
  if (newspaperScan) return newspaperScan
  newspaperScan = (async () => {
    await writeStartupLog('NEWSPAPER_SCAN_START', {reason})
    try {
      const result = await scanNewspaper({publicDir})
      if (!result?.ok) throw new Error('Newspaper scanner reported failure')
      await writeStartupLog('NEWSPAPER_SCAN_DONE', {
        reason,
        issue: result.issueNumber || null,
        mapFinds: (result.mapFinds || []).length,
        freshFinds: (result.freshFinds || []).length,
        gtaNews: (result.gtaNews || []).length,
        imagesDownloaded: (result.localImages || []).length,
        addedPointsCount: result.addedPointsCount || 0,
        scannedAt: result.scannedAt || null,
      })
      if (window && !window.isDestroyed()) window.webContents.send('newspaper:updated')
      return {ok: true}
    } catch (error) {
      await writeStartupLog('NEWSPAPER_SCAN_ERR', {reason, error: String(error?.stack || error)})
      return {ok: false, error: String(error?.message || error)}
    }
  })().finally(() => { newspaperScan = null })
  return newspaperScan
}

function registerHandlers() {
  const dataDir = app.getPath('userData')
  const preference = join(dataDir, 'map.txt')
  const detailCache = join(dataDir, 'detail-tiles')

  async function readMissingDetailTile(pathname) {
    const coordinates = /^\/reference-map\/gtabase-in-game\/([4-7])\/\1,(\d{1,3}),(\d{1,3})\.webp$/.exec(pathname)
    if (!coordinates) return null
    const [, level, row, column] = coordinates
    const factor = 2 ** (Number(level) - 6)
    if (row < Math.floor(42 * factor) || row >= Math.ceil(199 * factor) ||
        column < Math.floor(42 * factor) || column >= Math.ceil(168 * factor)) return null
    const cacheFile = join(detailCache, `${level},${row},${column}.webp`)
    try {
      return await readFile(cacheFile)
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
    const source = `https://www.gtabase.com/images/gta-6/maps/tiles/in-game/${level}/${level},${row},${column}.webp`
    const response = await net.fetch(source, {redirect: 'error', signal: AbortSignal.timeout(5000)})
    const length = Number(response.headers.get('content-length'))
    if (!response.ok || response.headers.get('content-type') !== 'image/webp' || !length || length > 262144) {
      await response.body?.cancel()
      return null
    }
    const tile = Buffer.from(await response.arrayBuffer())
    if (tile.length !== length || tile.toString('ascii', 0, 4) !== 'RIFF' ||
        tile.toString('ascii', 8, 12) !== 'WEBP') return null
    try {
      await mkdir(detailCache, {recursive: true})
      await writeFile(cacheFile, tile)
    } catch (error) {
      writeRuntimeLog('DETAIL_TILE_CACHE_ERROR', {code: error.code})
    }
    return tile
  }

  
const customPinsFile = join(dataDir, 'custom-pins.json')
const refMediaDir = join(publicDir, 'reference-map', 'media')
registerBackupHandlers({ipcMain, dialog, getWindow: () => window, dataDir, mediaDir: refMediaDir})

async function handleCustomPinsRequest(request) {
  await mkdir(dataDir, {recursive: true})
  const userMediaDir = join(dataDir, 'backup-media')
  await mkdir(userMediaDir, {recursive: true})

  if (request.method === 'GET') {
    try {
      const raw = await readFile(customPinsFile, 'utf8')
      const parsed = JSON.parse(raw)
      return new Response(JSON.stringify({pins: Array.isArray(parsed) ? parsed : []}), {
        status: 200,
        headers: {'Content-Type': 'application/json; charset=utf-8'},
      })
    } catch {
      return new Response(JSON.stringify({pins: []}), {
        status: 200,
        headers: {'Content-Type': 'application/json; charset=utf-8'},
      })
    }
  }

  if (request.method === 'POST') {
    try {
      const body = await request.json()
      const incomingPins = Array.isArray(body?.pins) ? body.pins : []
      const normalized = []

      for (const p of incomingPins) {
        if (!p || typeof p !== 'object') continue
        const copy = {...p}
        const imgs = Array.isArray(copy.images) ? [...copy.images] : []
        const savedImgs = []

        for (let i = 0; i < imgs.length; i++) {
          const item = imgs[i]
          if (typeof item !== 'string' || !item) continue
          const m = /^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/.exec(item)
          if (m) {
            const rawExt = m[1].toLowerCase()
            const ext = rawExt === 'jpeg' ? 'jpg' : rawExt.replace(/[^a-z0-9]/g, '') || 'png'
            const buf = Buffer.from(m[2], 'base64')
            if (buf.length > 0 && buf.length <= 15 * 1024 * 1024) {
              const safeId = String(copy.id || 'pin').replace(/[^a-zA-Z0-9_-]/g, '_')
              const fname = `custom-${safeId}-${i}.${ext}`
              await writeFile(join(userMediaDir, fname), buf)
              savedImgs.push(`/reference-map/media/${fname}`)
              continue
            }
          }
          savedImgs.push(item)
        }

        copy.images = savedImgs
        normalized.push(copy)
      }

      await writeFile(customPinsFile, JSON.stringify(normalized, null, 2), 'utf8')
      return new Response(JSON.stringify({ok: true, pins: normalized}), {
        status: 200,
        headers: {'Content-Type': 'application/json; charset=utf-8'},
      })
    } catch (err) {
      return new Response(JSON.stringify({ok: false, error: String(err?.message || err)}), {
        status: 500,
        headers: {'Content-Type': 'application/json; charset=utf-8'},
      })
    }
  }

  return new Response(null, {status: 405})
}

protocol.handle('leonida', async request => {
    const url = new URL(request.url)
    if (url.pathname === '/__custom_pins') {
      return await handleCustomPinsRequest(request)
    }
    if (url.pathname === '/__client_log' && request.method === 'POST') {
      try {
        const body = await request.json()
        if (body?.line) await appendFile(startupLogFile, String(body.line) + '\n', 'utf8')
      } catch {}
      return new Response('ok', {status: 200})
    }
    if (url.host !== 'atlas' || request.method !== 'GET') {
      await writeStartupLog('FORBIDDEN_REQ', {method: request.method, pathname: url.pathname})
      return new Response(null, {status: 403})
    }

    const tile = /^\/reference-map\/(?:1[0-6])\/\d{1,5}\/\d{1,5}\.jpg$/.test(url.pathname)
    const library = /^\/media-library\/(?:index\.json|(?:icons|stickers|emoji|gif|photos)-[a-zA-Z0-9-]+\.(?:svg|png|gif|jpg))$/.test(url.pathname)
    const media = /^\/reference-map\/media\/[a-zA-Z0-9._-]+$/.test(url.pathname)
    const editorIcon = /^\/reference-map\/editor-icons\/[a-zA-Z0-9_.-]+\.(?:svg|webp|png)$/.test(url.pathname)
    const cpIcon = /^\/reference-map\/collectpin-icons\/[a-zA-Z0-9._-]+$/.test(url.pathname)
    const gzMedia = /^\/reference-map\/gazeta-media\/[a-zA-Z0-9._-]+$/.test(url.pathname)
    const gzJson = url.pathname === '/reference-map/newspaper.json'
    const gtabaseWebp = /^\/reference-map\/gtabase-in-game\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9,._-]+\.webp$/.test(url.pathname)
    const asset = assets.get(url.pathname) ?? ((tile || library || media || cpIcon || editorIcon || gzMedia || gzJson || gtabaseWebp) ? url.pathname.slice(1) : undefined)
    const custom = /^\/maps\/([a-f0-9]{64})$/.exec(url.pathname)

    if (custom) {
      try {
        const contents = await readFile(join(dataDir, custom[1] + '.image'))
        return new Response(contents, {
          status: 200,
          headers: {'Content-Type': 'image/jpeg', 'Content-Security-Policy': buildCsp()},
        })
      } catch {
        await writeStartupLog('CUSTOM_MAP_404', {pathname: url.pathname})
        return new Response(null, {status: 404})
      }
    }
    if (!asset) {
      if (!tile) await writeStartupLog('ASSET_NOT_IN_MAP_404', {pathname: url.pathname, inAssets: assets.has(url.pathname)})
      return new Response(null, {status: 404})
    }

    try {
      const fullPath = join(publicDir, asset)
      const customMedia = media && /^custom-[a-zA-Z0-9_-]+-\d+\.(?:png|jpe?g|webp|gif|avif|bmp)$/i.test(url.pathname.split('/').at(-1))
      const contents = customMedia
        ? await readFile(join(dataDir, 'backup-media', url.pathname.split('/').at(-1))).catch(error => {
            if (error.code !== 'ENOENT') throw error
            return readFile(fullPath)
          })
        : await readFile(fullPath)
      const ext = extname(fullPath).toLowerCase()
      if (url.pathname.includes('atlas.json') || url.pathname.includes('ui.json') || cpIcon) {
        await writeStartupLog('SERVED', {pathname: url.pathname, asset, bytes: contents.length})
      }
      return new Response(contents, {
        status: 200,
        headers: {
          'Content-Type': mimeTypes[ext] || 'application/octet-stream',
          'Content-Security-Policy': buildCsp(),
        },
      })
    } catch (err) {
      if (gtabaseWebp && err.code === 'ENOENT') {
        try {
          const contents = await readMissingDetailTile(url.pathname)
          if (contents) return new Response(contents, {headers: {'Content-Type': 'image/webp'}})
        } catch (error) {
          writeRuntimeLog('DETAIL_TILE_FETCH_ERROR', {pathname: url.pathname, error: String(error)})
        }
        return new Response(null, {status: 404})
      }
      await writeStartupLog('READ_FILE_404', {pathname: url.pathname, asset, error: String(err)})
      return new Response(null, {status: 404})
    }
  })


  ipcMain.on('diag:log', (_event, entry) => {
    writeRuntimeLog('RENDER_DIAG', entry)
  })

  ipcMain.handle('newspaper:scan', () => runNewspaperScan('manual'))
  ipcMain.handle('ps5:discover', () => {
    activeScan ??= discover().finally(() => { activeScan = undefined })
    return activeScan
  })

  ipcMain.handle('ps5:launchRemotePlay', async () => {
    await writeRpLog('=== Нажата кнопка "Запустить PS Remote Play" ===')
    await writeRpLog('Окружение прокси/путей:', {
      HTTP_PROXY: process.env.HTTP_PROXY || null,
      HTTPS_PROXY: process.env.HTTPS_PROXY || null,
      ALL_PROXY: process.env.ALL_PROXY || null,
      LOCALAPPDATA: process.env.LOCALAPPDATA || null,
    })

    const beforeProcs = await listRelevantProcesses()
    await writeRpLog('Процессы ДО запуска:', beforeProcs)

    const candidates = [
      join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Sony', 'PS Remote Play', 'RemotePlay.exe'),
      join(process.env['ProgramFiles'] || 'C:\\Program Files', 'Sony', 'PS Remote Play', 'RemotePlay.exe'),
    ]
    for (const exe of candidates) {
      try {
        const st = await stat(exe)
        await writeRpLog(`Найден бинарник: ${exe} (размер: ${st.size} байт)`)

        const child = spawn(exe, [], {
          cwd: dirname(exe),
          detached: true,
          stdio: ['ignore', 'pipe', 'pipe'],
        })

        await writeRpLog(`Процесс запущен, PID=${child.pid}`)

        child.stdout?.on('data', chunk => {
          void writeRpLog(`[RemotePlay stdout] ${chunk.toString('utf8').trim()}`)
        })
        child.stderr?.on('data', chunk => {
          void writeRpLog(`[RemotePlay stderr] ${chunk.toString('utf8').trim()}`)
        })
        child.on('error', err => {
          void writeRpLog(`[RemotePlay error] ${err.message}`, {code: err.code, errno: err.errno})
        })
        child.on('exit', async (code, signal) => {
          const afterProcs = await listRelevantProcesses()
          await writeRpLog(`[RemotePlay exit] code=${code}, signal=${signal}`, afterProcs)
        })

        // Делаем снимки списка процессов через 2, 5 и 12 секунд, чтобы отследить появление/закрытие окон
        for (const delay of [2000, 5000, 12000]) {
          setTimeout(async () => {
            const snap = await listRelevantProcesses()
            await writeRpLog(`Снимок процессов через ${delay / 1000}с:`, snap)
          }, delay)
        }

        child.unref()
        return {ok: true, path: exe}
      } catch (err) {
        await writeRpLog(`Кандидат недоступен: ${exe} (${err.code || err.message})`)
      }
    }
    await writeRpLog('RemotePlay.exe не найден ни по одному из путей.')
    return {ok: false}
  })

  ipcMain.handle('ps5:trackerStatus', () => ({running: Boolean(trackerProc && !trackerProc.killed)}))
  ipcMain.handle('ps5:toggleTracker', async () => {
    if (trackerProc && !trackerProc.killed) return stopTrackerProcess()
    return startTrackerProcess()
  })
  ipcMain.handle('map:current', async () => {
    try {
      const value = await readFile(preference, 'utf8')
      return ['rockstar', 'reference'].includes(value) || /^[a-f0-9]{64}$/.test(value) ? value : 'reference'
    } catch (error) {
      if (error.code === 'ENOENT') return 'reference'
      throw error
    }
  })
  ipcMain.handle('map:select', async () => {
    const result = await dialog.showOpenDialog(window, {
      title: 'Выберите изображение карты',
      properties: ['openFile'],
      filters: [{name: 'Изображения', extensions: ['jpg', 'jpeg', 'png', 'webp']}],
    })
    if (result.canceled) return null
    const path = result.filePaths[0]
    if ((await stat(path)).size > 32 * 1024 * 1024) throw new Error('Image exceeds 32 MB')
    const contents = await readFile(path)
    const jpeg = contents[0] === 0xff && contents[1] === 0xd8
    const png = contents.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
    const webp = contents.toString('ascii', 0, 4) === 'RIFF' && contents.toString('ascii', 8, 12) === 'WEBP'
    if (!jpeg && !png && !webp) throw new Error('Unsupported image')
    const id = createHash('sha256').update(contents).digest('hex')
    await writeFile(join(dataDir, id + '.image'), contents)
    return id
  })
  ipcMain.handle('map:remember', async (_event, id) => {
    if (id !== '' && id !== 'rockstar' && id !== 'reference' && (typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id))) throw new Error('Invalid map ID')
    await writeFile(preference, id)
  })
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore()
    if (window && !window.isVisible()) window.show()
    window?.focus()
  })
  app.whenReady().then(async () => {
    if (process.platform === 'win32') {
      const root = join(process.env.LOCALAPPDATA || app.getPath('userData'), 'RcInteractiveMap6', 'versions')
      const version = app.getVersion()
      const update = await findUpdate(root, version)
      if (update) {
        app.relaunch(update)
        app.quit()
        return
      }
      let status = 'Проверка обновлений…'
      const report = message => { status = message }
      ipcMain.handle('update:status', () => status)
      let busy = false
      async function check() {
        if (busy) return
        busy = true
        report('Проверка обновлений…')
        try {
          report(await downloadUpdate(root, version, (url, options) => net.fetch(url, options), report))
        } catch (error) {
          report(status === 'Проверка обновлений…'
            ? 'Не удалось проверить версию на GitHub. Повторим позже.'
            : 'Не удалось загрузить или установить обновление. Повторим позже.')
          writeRuntimeLog('UPDATE_ERROR', String(error))
        } finally { busy = false }
      }
      ipcMain.handle('update:check', check)
      void check()
      setInterval(() => void check(), 6 * 3600000).unref()
    }
    await writeRpLog('Приложение Electron запущено.')
    startTrackerBridge()
    registerHandlers()
    window = new BrowserWindow({
      title: appTitle,
      icon: appIconPath,
      width: 1280,
      height: 850,
      minWidth: 560,
      minHeight: 540,
      autoHideMenuBar: true,
      backgroundColor: '#101821',
      webPreferences: {
        preload: fileURLToPath(new URL('./preload.cjs', import.meta.url)),
        contextIsolation: true,
        spellcheck: true,
        sandbox: true,
        nodeIntegration: false,
        devTools: true,
      },
    })
    if (process.platform === 'win32') {
      window.setAppDetails({
        appId: appUserModelId,
        appIconPath,
        relaunchDisplayName: appTitle,
        relaunchCommand: app.isPackaged ? `"${process.execPath}"` : `"${process.execPath}" "${appDir}"`,
      })
    }
    installSpelling(window, Menu)
    window.webContents.on('before-input-event', (event, input) => {
      if (input.key === 'F12' || (input.control && input.shift && input.key.toLowerCase() === 'i')) {
        window.webContents.toggleDevTools()
        event.preventDefault()
      }
    })
    window.webContents.on('will-navigate', (event, targetUrl) => {
      if (!targetUrl.startsWith(base)) event.preventDefault()
    })
    window.webContents.setWindowOpenHandler(({url}) => {
      try {
        const parsed = new URL(url)
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
          void shell.openExternal(url)
        }
      } catch {}
      return {action: 'deny'}
    })
    window.webContents.once('did-finish-load', () => {
      void startTrackerProcess()
      void runNewspaperScan('startup')
      newspaperTimer = setInterval(() => { void runNewspaperScan('interval_10m') }, 10 * 60 * 1000)
    })
      writeRuntimeLog('APP_LAUNCH', { cwd: process.cwd(), publicDir })
  window.webContents.on('console-message', (_e, level, message, line, sourceId) => {
    if (level >= 2 || message.includes('[MAP_DEBUG]') || message.includes('404')) {
      writeRuntimeLog('WEB_CONSOLE', { level, message, line, sourceId })
    }
  })
  window.webContents.on('render-process-gone', (_e, details) => {
    writeRuntimeLog('RENDER_GONE', details)
  })
  window.webContents.on('did-fail-load', (_e, errorCode, errorDescription, validatedURL) => {
    writeRuntimeLog('DID_FAIL_LOAD', { errorCode, errorDescription, validatedURL })
  })
  await window.loadURL(base + '/')
  writeRuntimeLog('LOAD_URL_CALLED', base + '/')
  }).catch(error => {
    console.error(error)
    app.exit(1)
  })
  app.on('window-all-closed', () => {
    stopTrackerProcess()
    bridgeServer?.close()
    app.quit()
  })
}
