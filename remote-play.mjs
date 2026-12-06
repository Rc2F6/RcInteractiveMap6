import {spawn} from 'node:child_process'
import {access} from 'node:fs/promises'
import {join} from 'node:path'
import {discover} from './discovery.mjs'

try {
  const consoles = await discover()
  for (const console of consoles) {
    process.stdout.write(console.name + ' · ' + console.address + (console.standby ? ' · standby' : ' · online') + '\n')
  }
  if (!consoles.length) console.log('No PS5 answered on the local network.')
} catch (error) {
  console.error('PS5 discovery failed:', error.message)
}

let client
for (const directory of new Set([process.env.ProgramW6432, process.env.ProgramFiles, process.env['ProgramFiles(x86)']])) {
  if (!directory) continue
  const candidate = join(directory, 'Sony', 'PS Remote Play', 'RemotePlay.exe')
  try {
    await access(candidate)
    client = candidate
    break
  } catch {}
}
if (!client) {
  console.error('PS Remote Play installation was not found.')
  process.exitCode = 1
} else {
  const child = spawn(client, [], {cwd:join(client, '..'), detached:true, stdio:'ignore'})
  child.once('error', error => {
    console.error('Could not open PS Remote Play:', error.message)
    process.exitCode = 1
  })
  child.once('spawn', () => child.unref())
}
