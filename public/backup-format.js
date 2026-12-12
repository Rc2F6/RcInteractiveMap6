export const maxBytes = 128 * 1024 * 1024
const validMap = /^(?:reference|rockstar|[a-f0-9]{64})$/

export function validateBackup(data) {
  if (data?.version !== 1 || typeof data.map !== 'string' || !validMap.test(data.map) ||
      !Array.isArray(data.local) || !Array.isArray(data.progress) || !Array.isArray(data.markers) ||
      !data.local.every(row => Array.isArray(row) && typeof row[0] === 'string' && /^leonida\.[^\x00]{1,512}$/.test(row[0]) && typeof row[1] === 'string') ||
      !data.progress.every(row => Array.isArray(row) && typeof row[0] === 'string' && /^leonida\.[^\x00]{1,512}$/.test(row[0])) ||
      !data.markers.every(row => row && typeof row.key === 'string' &&
        (row.deleted === true || row.changes && typeof row.changes === 'object'))) throw new Error('Invalid atlas backup')
  if (data.assets !== undefined && (!Array.isArray(data.assets) || !data.assets.every(asset =>
    Array.isArray(asset) && typeof asset[0] === 'string' && typeof asset[1] === 'string'))) throw new Error('Invalid backup assets')
  for (const [key,value] of data.progress) {
    if (key !== savedBackground) continue
    if (!value?.options || !['custom','palms','none'].includes(value.options.kind) ||
        [value.picture,value.original].some(picture => picture != null && (typeof picture !== 'string' ||
          !/^data:image\/png;base64,iVBORw0KGgo/.test(picture)))) {
      throw new Error('Invalid background')
    }
  }
  return data
}


// Keep the on-disk v1 namespace separate from the existing profile keys.
const mode = 'atlas.brightness'
const background = 'atlas.sidebar.background'
const savedMode = 'leonida.brightness'
const savedBackground = 'leonida.sidebar.background'

export async function encodeBackup(snapshot) {
  const local = snapshot.local.map(([key,value]) => [key === mode ? savedMode : key,value])
  const progress = []
  for (const [key,value] of snapshot.progress) {
    if (key !== background) {
      progress.push([key,value])
      continue
    }
    const encode = blob => blob ? new Promise((resolve,reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result)
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(blob)
    }) : null
    const [picture,original] = await Promise.all([encode(value.picture),encode(value.original)])
    progress.push([savedBackground,{options:value.options,picture,original}])
  }
  return {...snapshot,local,progress}
}

export function decodeBackup(data) {
  const local = data.local.map(([key,value]) => [key === savedMode ? mode : key,value])
  const progress = data.progress.map(([key,value]) => {
    if (key !== savedBackground) return [key,value]
    function decode(picture) {
      if (!picture) return null
      if (!/^data:image\/png;base64,/.test(picture)) throw new Error('Invalid background')
      const bytes = atob(picture.split(',')[1])
      return new Blob([Uint8Array.from(bytes, c => c.charCodeAt(0))],{type:'image/png'})
    }
    return [background,{options:value.options,picture:decode(value.picture),original:decode(value.original)}]
  })
  return {...data,local,progress}
}

export async function saveWebBackup(build) {
  const suggestedName = 'Леонида — сохранение.json'
  const handle = window.showSaveFilePicker && await window.showSaveFilePicker({
    suggestedName, types:[{description:'Сохранение атласа',accept:{'application/json':['.json']}}]
  })
  const snapshot = await build()
  validateBackup(snapshot)
  const blob = new Blob([JSON.stringify(snapshot)],{type:'application/json'})
  if (blob.size > maxBytes) throw new Error('Backup exceeds 128 MB')
  if (handle) {
    const stream = await handle.createWritable()
    try {
      await stream.write(blob)
      await stream.close()
    } catch (error) {
      await stream.abort().catch(()=>{})
      throw error
    }
  } else {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = suggestedName
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),60000)
  }
  return true
}

export async function chooseWebBackup() {
  const file = await new Promise(resolve => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.json,application/json'
    input.onchange = () => resolve(input.files[0])
    input.oncancel = () => resolve(null)
    input.click()
  })
  if (!file) return null
  if (file.size > maxBytes) throw new Error('Backup exceeds 128 MB')
  const data = validateBackup(JSON.parse(await file.text()))
  if (data.assets?.length || !['reference','rockstar'].includes(data.map)) throw new Error('Desktop assets')
  return data
}
