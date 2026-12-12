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

export async function downloadUpdate(root, current, request, report) {
  const temp = join(root, '.pending')
  // A previous session may have ended while the archive was still downloading.
  await rm(temp, {recursive:true, force:true, maxRetries:3})
  if (await findUpdate(root, current)) return 'Обновление готово. Перезапустите приложение.'
  const response = await request('https://api.github.com/repos/' + repo + '/releases/latest', {
    cache:'no-store', signal:AbortSignal.timeout(30000),
  })
  if (!response.ok) throw new Error('GitHub HTTP ' + response.status)
  const release = await response.json()
  const version = release.tag_name?.replace(/^v/, '')
  if (!versionPattern.test(version) || release.draft || release.prerelease || compare(version, current) <= 0) {
    return 'Установлена актуальная версия'
  }
  const name = 'GTA.6.Map.v' + version + '.zip'
  const asset = release.assets.find(item => item.name === name && item.state === 'uploaded')
  if (!asset || !/^sha256:[a-f0-9]{64}$/i.test(asset.digest)) throw new Error('Нет проверяемого архива для Windows')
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
