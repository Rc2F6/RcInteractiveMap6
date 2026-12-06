import {createHash, randomUUID} from 'node:crypto'
import {mkdir, readFile, rename, rm, stat, writeFile} from 'node:fs/promises'
import {join} from 'node:path'

const maxBytes = 128 * 1024 * 1024
const validMap = /^(?:reference|rockstar|[a-f0-9]{64})$/
const validMedia = /^custom-[a-zA-Z0-9_-]+-\d+\.(?:png|jpe?g|webp|gif|avif|bmp)$/i

async function atomicWrite(file, text) {
  const temporary = file + '.' + randomUUID() + '.tmp'
  try {
    await writeFile(temporary, text)
    await rename(temporary, file)
  } finally {
    await rm(temporary, {force: true})
  }
}

function parseBackup(text) {
  if (Buffer.byteLength(text) > maxBytes) throw new Error('Backup exceeds 128 MB')
  const data = JSON.parse(text)
  if (data?.version !== 1 || !validMap.test(data.map) ||
      !Array.isArray(data.local) || !Array.isArray(data.progress) || !Array.isArray(data.markers) ||
      !data.local.every(row => Array.isArray(row) && typeof row[0] === 'string' && /^leonida\.[^\x00]{1,512}$/.test(row[0]) && typeof row[1] === 'string') ||
      !data.progress.every(row => Array.isArray(row) && typeof row[0] === 'string' && /^leonida\.[^\x00]{1,512}$/.test(row[0])) ||
      !data.markers.every(row => row && typeof row.key === 'string' &&
        (row.deleted === true || row.changes && typeof row.changes === 'object'))) throw new Error('Invalid atlas backup')
  if (data.assets !== undefined && (!Array.isArray(data.assets) || !data.assets.every(asset =>
    Array.isArray(asset) && typeof asset[0] === 'string' && typeof asset[1] === 'string'))) throw new Error('Invalid backup assets')
  return data
}

export function registerBackupHandlers({ipcMain, dialog, getWindow, dataDir, mediaDir}) {
  const autoFile = join(dataDir, 'atlas-autosave.json')
  const backupDir = join(dataDir, 'backup-media')
  let pending = Promise.resolve()
  const enqueue = operation => {
    const result = pending.then(operation)
    pending = result.catch(() => {})
    return result
  }

  async function collectAssets(data) {
    const assets = []
    const serialized = JSON.stringify([data.local, data.progress, data.markers])
    const media = new Set([...serialized.matchAll(/\/reference-map\/media\/(custom-[a-zA-Z0-9_.-]+)/g)].map(match => match[1]))
    const maps = new Set([...data.local, ...data.progress].flatMap(([key]) =>
      key.match(/^leonida\.(?:camera|points|completed|filters)\.v1\.([a-f0-9]{64})$/)?.[1] || []))
    if (/^[a-f0-9]{64}$/.test(data.map)) maps.add(data.map)
    for (const name of [...media, ...[...maps].map(id => id + '.image')]) {
      const isMap = /^[a-f0-9]{64}\.image$/.test(name)
      if (!isMap && !validMedia.test(name)) continue
      const locations = isMap ? [dataDir] : [backupDir, mediaDir]
      for (const directory of locations) {
        try {
          assets.push([name, (await readFile(join(directory, name))).toString('base64')])
          break
        } catch (error) {
          if (error.code !== 'ENOENT') throw error
        }
      }
    }
    return assets
  }

  async function restoreAssets(data, overwrite = false) {
    await mkdir(backupDir, {recursive: true})
    for (const [name, encoded] of data.assets || []) {
      const isMap = /^[a-f0-9]{64}\.image$/.test(name)
      if (!isMap && !validMedia.test(name)) continue
      if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) continue
      const bytes = Buffer.from(encoded, 'base64')
      if (isMap && createHash('sha256').update(bytes).digest('hex') + '.image' !== name) continue
      const file = join(isMap ? dataDir : backupDir, name)
      if (overwrite && !isMap) {
        await atomicWrite(file, bytes)
        continue
      }
      try { await stat(file) } catch (error) {
        if (error.code !== 'ENOENT') throw error
        await atomicWrite(file, bytes)
      }
    }
  }

  async function readBackup(path) {
    if ((await stat(path)).size > maxBytes) throw new Error('Backup exceeds 128 MB')
    return parseBackup(await readFile(path, 'utf8'))
  }

  ipcMain.handle('backup:read-auto', () => enqueue(async () => {
    try {
      const data = await readBackup(autoFile)
      await restoreAssets(data)
      return data
    } catch (error) {
      if (error.code !== 'ENOENT') console.warn('Could not read atlas backup', error)
      return null
    }
  }))

  ipcMain.handle('backup:save', (_event, snapshot, manual) => enqueue(async () => {
    const data = parseBackup(JSON.stringify(snapshot))
    if (manual === true) {
      const {canceled, filePath} = await dialog.showSaveDialog(getWindow(), {
        defaultPath: 'Леонида — сохранение.json',
        filters: [{name: 'Сохранение атласа', extensions: ['json']}],
      })
      if (canceled || !filePath) return false
      data.assets = await collectAssets(data)
      const text = JSON.stringify(data)
      parseBackup(text)
      await atomicWrite(filePath, text)
      await atomicWrite(autoFile, text)
    } else {
      data.assets = await collectAssets(data)
      const text = JSON.stringify(data)
      parseBackup(text)
      await atomicWrite(manual === 'before-import' ? join(dataDir, 'atlas-before-import.json') : autoFile, text)
    }
    return true
  }))

  ipcMain.handle('backup:restore-assets', (_event, snapshot) =>
    enqueue(() => restoreAssets(parseBackup(JSON.stringify(snapshot)), true)))

  ipcMain.handle('backup:choose', async () => {
    const {canceled, filePaths} = await dialog.showOpenDialog(getWindow(), {
      properties: ['openFile'],
      filters: [{name: 'Сохранение атласа', extensions: ['json']}],
    })
    if (canceled) return null
    return readBackup(filePaths[0])
  })
}
