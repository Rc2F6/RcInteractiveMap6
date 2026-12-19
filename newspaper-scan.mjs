import {BrowserWindow} from 'electron'
import {createHash} from 'node:crypto'
import {mkdir, readFile, stat, writeFile} from 'node:fs/promises'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'

const BASE_URL = 'https://collectpin.com'
const MAP_URL = 'https://collectpin.com/ru/gta-6/map/'
const DATA_CSV_URL = 'https://collectpin.com/data.csv'
const PHOTOS_JS_URL = 'https://collectpin.com/gta6-map-photos.js'

const delay = ms => new Promise(resolve => setTimeout(resolve, ms))

function parseCsv(text) {
  const rows = []
  let row = []
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else {
          quoted = false
        }
      } else {
        field += c
      }
    } else if (c === '"') {
      quoted = true
    } else if (c === ',') {
      row.push(field)
      field = ''
    } else if (c === '\n') {
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else if (c !== '\r') {
      field += c
    }
  }
  if (field || row.length) {
    row.push(field)
    rows.push(row)
  }
  return rows
}

function parseCsvRows(text) {
  const rows = parseCsv(String(text || '').replace(/^\uFEFF/, ''))
  if (rows.length < 2) return []
  const header = rows[0].map(value => String(value || '').trim())
  const result = []
  for (const values of rows.slice(1)) {
    const item = {}
    for (let i = 0; i < header.length; i++) {
      const key = header[i]
      if (key) item[key] = String(values[i] ?? '').trim()
    }
    if (Object.values(item).some(Boolean)) result.push(item)
  }
  return result
}

function extractPhotosMap(jsText) {
  const result = {}
  for (const match of String(jsText || '').matchAll(/"([^"]+)"\s*:\s*"([^"]+)"/g)) {
    const id = match[1].trim()
    const rel = match[2].trim()
    if (!id || !rel) continue
    result[id] = /^https?:\/\//i.test(rel)
      ? rel
      : `${BASE_URL}/img/guides/${rel.replace(/^\/+/, '')}`
  }
  return result
}

function safeFilename(url, fallbackExt = '.jpg') {
  let ext = ''
  try {
    const parsed = new URL(url)
    const match = /\.([a-z0-9]+)$/i.exec(parsed.pathname)
    ext = match ? `.${match[1].toLowerCase()}` : ''
  } catch {}
  if (!['.jpg', '.jpeg', '.png', '.webp', '.gif', '.svg'].includes(ext)) ext = fallbackExt
  const hash = createHash('sha256').update(url, 'utf8').digest('hex').slice(0, 14)
  return `${hash}${ext}`
}

async function fetchText(ses, url, timeout = 20000) {
  try {
    const response = await ses.fetch(url, {
      cache: 'no-store',
      signal: AbortSignal.timeout(timeout),
    })
    return response.ok ? await response.text() : ''
  } catch {
    return ''
  }
}

async function downloadMedia(ses, mediaDir, rawUrl) {
  if (!rawUrl) return ''
  let url = rawUrl
  if (url.startsWith('/')) url = new URL(url, BASE_URL).href
  if (!/^https?:\/\//i.test(url)) return ''
  await mkdir(mediaDir, {recursive: true})
  const filename = safeFilename(url)
  const target = join(mediaDir, filename)
  const publicPath = `/reference-map/gazeta-media/${filename}`
  try {
    const info = await stat(target)
    if (info.size > 0) return publicPath
  } catch {}
  try {
    const response = await ses.fetch(url, {signal: AbortSignal.timeout(15000)})
    if (!response.ok) return ''
    const data = Buffer.from(await response.arrayBuffer())
    if (!data.length) return ''
    await writeFile(target, data)
    return publicPath
  } catch {
    return ''
  }
}

async function downloadAllMedia(ses, mediaDir, urls) {
  const downloaded = {}
  const queue = [...urls]
  const workers = Array.from({length: Math.min(4, queue.length)}, async () => {
    while (queue.length) {
      const url = queue.shift()
      const local = await downloadMedia(ses, mediaDir, url)
      if (local) downloaded[url] = local
    }
  })
  await Promise.all(workers)
  return downloaded
}

const EXTRACT_PAYLOAD_SCRIPT = `(() => {
  const gz = document.querySelector('.gz');
  if (!gz) return { ok: false, reason: 'no .gz dialog' };

  const title = (gz.querySelector('.gz-title')?.innerText || 'LEONIDA DAILY').trim();
  const scout = (gz.querySelector('.gz-scout')?.innerText || 'COLLECTPIN SCOUT').trim();
  const lineSpans = Array.from(gz.querySelectorAll('.gz-line span')).map(s => (s.innerText || '').trim());
  const dateStr = lineSpans[0] || '';
  const issueNumber = lineSpans[1] || '';

  const parseCards = (container) => Array.from(container.querySelectorAll('.gz-news')).map((card, idx) => {
    const date = (card.querySelector('.d')?.innerText || '').trim();
    const heading = (card.querySelector('h4')?.innerText || '').trim();
    const body = (card.querySelector('p')?.innerText || '').trim();
    const pointLink = card.querySelector('a.gz-point');
    const sourceLinks = Array.from(card.querySelectorAll('a[data-a="news"], a:not(.gz-point)')).map(a => ({
      label: (a.innerText || 'источник ').trim(),
      href: a.href
    }));
    const imgs = Array.from(card.querySelectorAll('img')).map(im => im.currentSrc || im.src || im.getAttribute('data-src') || '').filter(Boolean);
    return {
      id: pointLink?.getAttribute('data-news-id') || 'card-' + (idx + 1),
      date,
      title: heading,
      text: body,
      pointId: pointLink?.getAttribute('data-id') || '',
      pointHref: pointLink ? pointLink.getAttribute('href') : '',
      links: sourceLinks,
      rawImages: imgs
    };
  });

  const mapSectionEl = Array.from(gz.querySelectorAll('section')).find(sec => /находки на карте/i.test(sec.innerText || ''));
  const mapSectionTitle = (mapSectionEl?.querySelector('.gz-sec')?.innerText || 'Находки на карте').trim();
  const mapFinds = mapSectionEl ? parseCards(mapSectionEl) : [];

  const kickEl = gz.querySelector('.gz-kick');
  const summaryKick = (kickEl?.innerText || 'НА КАРТЕ СЕЙЧАС').trim();
  const summaryHead = (gz.querySelector('.gz-head')?.innerText || '').trim();
  const summaryDeckHtml = (gz.querySelector('.gz-deck')?.innerHTML || '').trim();
  const summaryCats = (gz.querySelector('.gz-cats')?.innerText || '').trim();

  const freshHeading = Array.from(gz.querySelectorAll('.gz-kick')).find(el => /свежие находки/i.test(el.innerText || ''))?.innerText.trim() || 'СВЕЖИЕ НАХОДКИ';
  const freshItems = Array.from(gz.querySelectorAll('.gz-feed li button[data-a="pt"], .gz-feed button[data-a="pt"]')).map(b => ({
    pinId: (b.getAttribute('data-id') || '').trim(),
    title: (b.querySelector('b')?.innerText || b.innerText || '').trim(),
    categoryLabel: (b.querySelector('small')?.innerText || '').trim()
  }));

  const gtaNewsSecTitle = Array.from(gz.querySelectorAll('.gz-sec')).find(el => !el.closest('section'))?.innerText.trim() || 'НОВОСТИ GTA VI';
  const gtaNews = Array.from(gz.querySelectorAll('.gz-news')).filter(card => !card.closest('section')).map((card, idx) => {
    const date = (card.querySelector('.d')?.innerText || '').trim();
    const heading = (card.querySelector('h4')?.innerText || '').trim();
    const body = (card.querySelector('p')?.innerText || '').trim();
    const sourceLinks = Array.from(card.querySelectorAll('a[data-a="news"], a:not(.gz-point)')).map(a => ({
      label: (a.innerText || 'источник ').trim(),
      href: a.href
    }));
    const imgs = Array.from(card.querySelectorAll('img')).map(im => im.currentSrc || im.src || im.getAttribute('data-src') || '').filter(Boolean);
    return {
      id: 'gta-news-' + (idx + 1),
      date,
      title: heading,
      text: body,
      links: sourceLinks,
      rawImages: imgs
    };
  });

  const footerNote = (gz.querySelector('.gz-foot')?.innerText || '').trim();

  return {
    ok: true,
    title,
    scout,
    dateStr,
    issueNumber,
    mapSectionTitle,
    mapFinds,
    summary: {
      kick: summaryKick,
      head: summaryHead,
      deckHtml: summaryDeckHtml,
      cats: summaryCats
    },
    freshHeading,
    freshFinds: freshItems,
    gtaNewsSecTitle,
    gtaNews,
    footerNote
  };
})()`

async function waitForExpression(win, expression, timeoutMs, interval = 300) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (win.isDestroyed()) return false
    const matched = await win.webContents.executeJavaScript(expression).catch(() => false)
    if (matched) return true
    await delay(interval)
  }
  return false
}

export async function scanNewspaper({
  publicDir,
  rootDir = dirname(fileURLToPath(import.meta.url)),
  mapUrl = MAP_URL,
  dataCsvUrl = DATA_CSV_URL,
  photosJsUrl = PHOTOS_JS_URL,
  loadTimeout = 45000,
} = {}) {
  const publicRoot = publicDir || join(rootDir, 'public')
  const refDir = join(publicRoot, 'reference-map')
  const mediaDir = join(refDir, 'gazeta-media')
  const newspaperPath = join(refDir, 'newspaper.json')
  const atlasPath = join(refDir, 'atlas.json')

  let win = null
  try {
    win = new BrowserWindow({
      show: false,
      width: 1280,
      height: 900,
      webPreferences: {
        partition: 'newspaper-scan',
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
      },
    })
    const ses = win.webContents.session
    let resolveNews
    let resolveData
    const newsReady = new Promise(resolve => { resolveNews = resolve })
    const dataReady = new Promise(resolve => { resolveData = resolve })
    const csvFilter = {urls: ['https://collectpin.com/news.csv*', 'https://collectpin.com/data.csv*']}
    const isNewsUrl = url => /\/news\.csv(?:$|\?)/.test(url)
    const isDataUrl = url => /\/data\.csv(?:$|\?)/.test(url)
    ses.webRequest.onCompleted(csvFilter, details => {
      const done = isNewsUrl(details.url) ? resolveNews : isDataUrl(details.url) ? resolveData : null
      if (!done) return
      if (details.statusCode >= 200 && details.statusCode < 400) setTimeout(done, 350)
      else done()
    })
    ses.webRequest.onErrorOccurred(csvFilter, details => {
      if (isNewsUrl(details.url)) resolveNews()
      else if (isDataUrl(details.url)) resolveData()
    })

    const loadPromise = win.loadURL(mapUrl)
    const [dataCsv, photosJs] = await Promise.all([
      fetchText(ses, dataCsvUrl),
      fetchText(ses, photosJsUrl),
    ]).catch(() => ['', ''])
    await Promise.race([
      loadPromise,
      delay(loadTimeout).then(() => { throw new Error('Timed out loading collectpin.com map') }),
    ])

    const photosByPin = extractPhotosMap(photosJs)

    // Gazeta renders from NEWS and POINTS only: wait for both CSV requests and the live map
    // rebuild so the dialog is never captured half-initialized.
    await Promise.all([
      Promise.race([newsReady, delay(12000)]),
      Promise.race([dataReady, delay(12000)]),
    ])
    const hasButton = await waitForExpression(win, `Boolean(document.querySelector('button.gz-btn'))`, 15000)
    await waitForExpression(win, `(() => {
      const live = document.body.classList.contains('cp-live');
      const from = typeof POINTS_FROM === 'string' ? POINTS_FROM : '';
      const builtIn = /встроен|built-in/i.test(from);
      const count = typeof POINTS !== 'undefined' && Array.isArray(POINTS) ? POINTS.length : 0;
      return live && !builtIn && count > 0;
    })()`, 15000)

    let hasUnread = false
    if (hasButton) {
      hasUnread = Boolean(await win.webContents.executeJavaScript(`(() => {
        const btn = document.querySelector('button.gz-btn');
        return Boolean(btn && btn.classList.contains('unread'));
      })()`).catch(() => false))
      // Opening the paper marks the edition as read in localStorage. Reset seen state before each
      // scan so repeated scans in the same session still render the full current edition and feed.
      await win.webContents.executeJavaScript(`(() => {
        try { localStorage.removeItem('cp_gz_seen'); } catch {}
      })()`).catch(() => {})
      await win.webContents.executeJavaScript(`(() => {
        const btn = document.querySelector('button.gz-btn');
        if (btn) btn.click();
      })()`).catch(() => {})
    }

    await waitForExpression(win, `Boolean(document.querySelector('.gz .gz-title'))`, 10000)
    await waitForExpression(
      win,
      `Boolean(document.querySelector('.gz .gz-news') || document.querySelector('.gz .gz-empty') || document.querySelector('.gz .gz-feed li') || document.querySelector('.gz .gz-head'))`,
      5000,
    )
    await delay(500)

    const domPayload = await win.webContents.executeJavaScript(EXTRACT_PAYLOAD_SCRIPT)
    if (!domPayload?.ok) throw new Error(domPayload?.reason || 'Newspaper dialog is unavailable on collectpin.com')

    const allImageUrls = new Set()
    for (const item of domPayload.mapFinds || []) {
      const pid = item.pointId
      if (pid && photosByPin[pid]) item.rawImages = [...(item.rawImages || []), photosByPin[pid]]
      for (const url of item.rawImages || []) allImageUrls.add(url)
    }
    for (const item of domPayload.gtaNews || []) {
      for (const url of item.rawImages || []) allImageUrls.add(url)
    }
    for (const find of domPayload.freshFinds || []) {
      const pid = find.pinId
      if (pid && photosByPin[pid]) {
        find.photoUrl = photosByPin[pid]
        allImageUrls.add(photosByPin[pid])
      }
    }
    const csvPoints = dataCsv ? parseCsvRows(dataCsv) : []
    for (const row of csvPoints) {
      const id = row.id || ''
      if (id && photosByPin[id]) allImageUrls.add(photosByPin[id])
    }

    const downloaded = await downloadAllMedia(ses, mediaDir, [...allImageUrls])

    for (const item of domPayload.mapFinds || []) {
      item.images = (item.rawImages || []).filter(url => downloaded[url]).map(url => downloaded[url])
      delete item.rawImages
    }
    for (const item of domPayload.gtaNews || []) {
      item.images = (item.rawImages || []).filter(url => downloaded[url]).map(url => downloaded[url])
      delete item.rawImages
    }
    for (const find of domPayload.freshFinds || []) {
      const photoUrl = find.photoUrl
      delete find.photoUrl
      if (photoUrl && downloaded[photoUrl]) find.image = downloaded[photoUrl]
    }

    let addedPoints = 0
    try {
      const atlas = JSON.parse(await readFile(atlasPath, 'utf8'))
      const points = Array.isArray(atlas.points) ? atlas.points : (atlas.points = [])
      const existingIds = new Set(points.map(point => String(point?.id || '')).filter(Boolean))

      for (const row of csvPoints) {
        const rawId = row.id || ''
        if (!rawId) continue
        const fullId = rawId.startsWith('collectpin:') ? rawId : `collectpin:${rawId}`
        if (existingIds.has(fullId)) continue
        let rx = Number.parseFloat(row.x || '0.5')
        let ry = Number.parseFloat(row.y || '0.5')
        if (!Number.isFinite(rx)) rx = 0.5
        if (!Number.isFinite(ry)) ry = 0.5
        if (rx > 1) rx = Math.max(0, Math.min(1, rx / 4096))
        if (ry > 1) ry = Math.max(0, Math.min(1, ry / 4096))

        const categoryRaw = (row.cat || 'collect').trim().toLowerCase()
        const category = categoryRaw.startsWith('collectpin_') ? categoryRaw : `collectpin_${categoryRaw}`
        const images = []
        if (photosByPin[rawId] && downloaded[photosByPin[rawId]]) {
          images.push(downloaded[photosByPin[rawId]].split('/').at(-1))
        }
        points.push({
          id: fullId,
          name: row.name_ru || row.name_en || rawId,
          name_en: row.name_en || row.name_ru || rawId,
          category,
          kind: 'collectpin',
          x: Math.round(rx * 1e6) / 1e6,
          y: Math.round(ry * 1e6) / 1e6,
          region: row.region || 'leonida',
          description: row.hint_ru || row.hint_en || '',
          description_en: row.hint_en || row.hint_ru || '',
          source: row.source || MAP_URL,
          images,
        })
        existingIds.add(fullId)
        addedPoints++
      }

      for (const find of domPayload.freshFinds || []) {
        const pid = find.pinId || ''
        if (!pid) continue
        const fullId = pid.startsWith('collectpin:') ? pid : `collectpin:${pid}`
        if (existingIds.has(fullId)) continue
        const category = pid.includes('loot-box') ? 'collectpin_yellow-loot-box' : 'collectpin_collect'
        const images = find.image ? [find.image.split('/').at(-1)] : []
        points.push({
          id: fullId,
          name: find.title || pid,
          name_en: find.title || pid,
          category,
          kind: 'collectpin',
          x: 0.5,
          y: 0.5,
          region: 'leonida',
          description: `Свежая находка из Leonida Daily (${find.categoryLabel || 'CollectPin'}).`,
          description_en: `Fresh find from Leonida Daily (${find.categoryLabel || 'CollectPin'}).`,
          source: MAP_URL,
          images,
        })
        existingIds.add(fullId)
        addedPoints++
      }

      if (addedPoints > 0) {
        await writeFile(atlasPath, JSON.stringify(atlas, null, 2), 'utf8')
      }
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error
    }

    const result = {
      ok: true,
      title: domPayload.title || 'LEONIDA DAILY',
      scout: domPayload.scout || 'COLLECTPIN SCOUT',
      dateStr: domPayload.dateStr || '',
      issueNumber: domPayload.issueNumber || '',
      mapSectionTitle: domPayload.mapSectionTitle || 'Находки на карте',
      mapFinds: domPayload.mapFinds || [],
      summary: domPayload.summary || {},
      freshHeading: domPayload.freshHeading || 'СВЕЖИЕ НАХОДКИ',
      freshFinds: domPayload.freshFinds || [],
      gtaNewsSecTitle: domPayload.gtaNewsSecTitle || 'НОВОСТИ GTA VI',
      gtaNews: domPayload.gtaNews || [],
      footerNote: domPayload.footerNote || '',
      localImages: Object.values(downloaded),
      hasUnread,
      addedPointsCount: addedPoints,
      scannedAt: new Date().toISOString(),
    }

    await writeFile(newspaperPath, JSON.stringify(result, null, 2), 'utf8')
    return result
  } finally {
    if (win && !win.isDestroyed()) {
      try {
        win.webContents.session.webRequest.onCompleted(null)
        win.webContents.session.webRequest.onErrorOccurred(null)
      } catch {}
      win.destroy()
    }
  }
}
