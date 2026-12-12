import {createHash} from 'node:crypto'
import {createWriteStream} from 'node:fs'
import {access, mkdir, readFile, readdir, rename, rm} from 'node:fs/promises'
import {join} from 'node:path'
import {pipeline} from 'node:stream/promises'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'

const run = promisify(execFile)
const repo = 'Rc2F6/RcInteractiveMap6'
const versionPattern = /^\d+\.\d+\.\d+$/
const executable = 'node_modules/electron/dist/electron.exe'

function compare(a, b) {
  const other = b.split('.').map(Number)
  return a.split('.').map((v, i) => Number(v) - other[i]).find(Boolean) || 0
}

async function validate(dir, version) {
  const pkg = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8'))
  if (pkg.name !== 'leonida-desktop' || pkg.version !== version || pkg.main !== 'desktop.mjs') {
    throw new Error('Неверная версия пакета')
  }
  for (const file of [executable, 'desktop.mjs', 'preload.cjs', 'public/index.html', 'public/app.js', 'public/initial-map.json']) {
    await access(join(dir, file))
  }
}

export async function findUpdate(root, current) {
  const entries = await readdir(root, {withFileTypes:true}).catch(() => [])
  const versions = entries.filter(e => e.isDirectory() && versionPattern.test(e.name) && compare(e.name, current) > 0)
    .map(e => e.name).sort((a,b) => compare(b,a))
  for (const version of versions) {
    const dir = join(root, version)
    try {
      await validate(dir, version)
      return {execPath:join(dir, executable), args:[dir]}
    } catch { /* A damaged installation must not prevent startup. */ }
  }
}

export const upToDate = 'Установлена последняя версия'
const releases = 'https://github.com/' + repo + '/releases'

async function latestVersion(request, current) {
  // The public release redirect does not use the unauthenticated REST quota.
  let version
  try {
    const page = await request(releases + '/latest', {
      redirect:'follow', cache:'no-store', signal:AbortSignal.timeout(12000),
    })
    const prefix = releases + '/tag/v'
    if (page.ok) {
      // Electron net.fetch can leave Response.url empty after redirects.
      const canonical = (await page.text()).match(/<meta\s+property=["']og:url["']\s+content=["']([^"']+)["']/i)?.[1]
      const url = page.url?.startsWith(prefix) ? page.url : new URL(canonical || '/', releases).href
      const tag = url.startsWith(prefix) ? url.slice(prefix.length) : ''
      if (versionPattern.test(tag)) version = tag
    }
  } catch { /* Fall back to the releases API if the redirect is unavailable. */ }
  if (version && compare(version,current) <= 0) return {version}
  try {
    const response = await request('https://api.github.com/repos/' + repo + '/releases/latest', {
      cache:'no-store', signal:AbortSignal.timeout(15000),
    })
    if (!response.ok) throw new Error('GitHub HTTP ' + response.status)
    const release = await response.json()
    const tag = release.tag_name?.replace(/^v/, '')
    if (!versionPattern.test(tag) || release.draft || release.prerelease) throw new Error('Invalid release')
    if (version && compare(tag,version) < 0) throw new Error('Stale release metadata')
    version = tag
    if (compare(version,current) <= 0) return {version}
    const asset = release.assets.find(item => item.name === 'GTA.6.Map.v' + version + '.zip' && item.state === 'uploaded')
    if (asset?.digest) return {version,asset}
  } catch (error) {
    if (!version) throw error
  }
  // A release may include the same size and digest as a small JSON attachment.
  try {
    const response = await request(releases + '/download/v' + version + '/windows-update.json', {
      cache:'no-store', signal:AbortSignal.timeout(15000),
    })
    if (response.ok) return {version,asset:await response.json()}
  } catch { /* The version is known, but downloading an unchecked ZIP is unsafe. */ }
  return {version}
}

export async function downloadUpdate(root, current, request, report) {
  const temp = join(root, '.pending')
  if (await findUpdate(root, current)) return 'Обновление готово. Перезапустите приложение.'
  const {version,asset} = await latestVersion(request,current)
  if (compare(version,current) <= 0) return upToDate
  const name = 'GTA.6.Map.v' + version + '.zip'
  if (asset?.name !== name || !Number.isSafeInteger(asset.size) || asset.size <= 0 ||
      !/^sha256:[a-f0-9]{64}$/i.test(asset.digest)) {
    return 'Доступна v' + version + '. Не удалось проверить архив Windows. Повторим позже.'
  }
  // Never touch a staging directory during a version-only check.
  await rm(temp, {recursive:true, force:true, maxRetries:3})
  await mkdir(temp, {recursive:true})
  const zip = join(temp, 'release.zip')
  const staging = join(temp, 'app')
  try {
    report('Загрузка v' + version + '…')
    const file = await request('https://github.com/' + repo + '/releases/download/v' + version + '/' + name, {
      signal:AbortSignal.timeout(3600000), cache:'no-store',
    })
    if (!file.ok) throw new Error('Загрузка HTTP ' + file.status)
    const hash = createHash('sha256')
    let received = 0, percent = -1
    await pipeline(file.body, async function* (stream) {
      for await (const chunk of stream) {
        received += chunk.length
        if (received > asset.size) throw new Error('Неверный размер архива')
        hash.update(chunk)
        const next = Math.floor(received * 100 / asset.size)
        if (next !== percent) report('Загрузка v' + version + ' · ' + next + '%')
        percent = next
        yield chunk
      }
    }, createWriteStream(zip, {flags:'wx'}))
    if (received !== asset.size || 'sha256:' + hash.digest('hex') !== asset.digest.toLowerCase()) {
      throw new Error('Ошибка проверки архива')
    }
    report('Установка v' + version + '…')
    await mkdir(staging)
    await run(join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-xf', zip, '-C', staging], {windowsHide:true})
    await validate(staging, version)
    await rename(staging, join(root, version))
    return 'Версия ' + version + ' готова. Перезапустите приложение.'
  } finally {
    await rm(temp, {recursive:true, force:true, maxRetries:3}).catch(() => {})
  }
}
