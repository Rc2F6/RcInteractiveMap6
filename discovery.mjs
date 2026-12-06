import {createSocket} from 'node:dgram'
import {networkInterfaces} from 'node:os'

export function discover() {
  return new Promise((resolve, reject) => {
    const socket = createSocket('udp4')
    const consoles = new Map()
    const timer = setTimeout(() => {
      socket.close()
      resolve([...consoles.values()])
    }, 2300)
    socket.on('error', error => {
      clearTimeout(timer)
      socket.close()
      reject(error)
    })
    socket.on('message', (packet, peer) => {
      if (peer.port !== 9302 || packet.length > 4096) return
      const [status, ...lines] = packet.toString().split(/\r?\n/)
      if (!/^HTTP\/1\.1 (200|620)\b/.test(status)) return
      const fields = new Map(lines.map(line => {
        const index = line.indexOf(':')
        return [line.slice(0, index).toLowerCase(), line.slice(index + 1).trim()]
      }))
      if (fields.get('host-type')?.toUpperCase() !== 'PS5') return
      consoles.set(peer.address, {
        address: peer.address,
        name: (fields.get('host-name') || 'PS5').slice(0, 100),
        standby: status.startsWith('HTTP/1.1 620'),
      })
    })
    socket.bind(0, '0.0.0.0', () => {
      socket.setBroadcast(true)
      const addresses = new Set(['255.255.255.255'])
      for (const adapter of Object.values(networkInterfaces()).flat()) {
        if (adapter.family !== 'IPv4' || adapter.internal) continue
        const mask = adapter.netmask.split('.').map(Number)
        addresses.add(adapter.address.split('.').map((octet, i) => Number(octet) | (255 ^ mask[i])).join('.'))
      }
      const message = Buffer.from('SRCH * HTTP/1.1\ndevice-discovery-protocol-version:00030010\n\0')
      for (const address of addresses) socket.send(message, 9302, address, () => {})
    })
  })
}
