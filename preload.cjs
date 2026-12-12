const {contextBridge, ipcRenderer} = require('electron')

contextBridge.exposeInMainWorld('atlas', {
  updateStatus: () => ipcRenderer.invoke('update:status'),
  checkUpdates: () => ipcRenderer.invoke('update:check'),
  discover: () => ipcRenderer.invoke('ps5:discover'),
  launchRemotePlay: () => ipcRenderer.invoke('ps5:launchRemotePlay'),
  toggleTracker: () => ipcRenderer.invoke('ps5:toggleTracker'),
  trackerStatus: () => ipcRenderer.invoke('ps5:trackerStatus'),
  onPlayerPosition: cb => {
    const listener = (_e, pos) => cb(pos)
    ipcRenderer.on('player:position', listener)
    return () => ipcRenderer.removeListener('player:position', listener)
  },
  onTrackerStatus: cb => {
    const listener = (_e, status) => cb(status)
    ipcRenderer.on('tracker:status', listener)
    return () => ipcRenderer.removeListener('tracker:status', listener)
  },
  refreshNewspaper: () => ipcRenderer.invoke('newspaper:scan'),
  onNewspaperUpdated: callback => {
    const listener = () => callback()
    ipcRenderer.on('newspaper:updated', listener)
    return () => ipcRenderer.removeListener('newspaper:updated', listener)
  },
  readAutoBackup: () => ipcRenderer.invoke('backup:read-auto'),
  saveBackup: (data, manual = false) => ipcRenderer.invoke('backup:save', data, manual),
  chooseBackup: () => ipcRenderer.invoke('backup:choose'),
  restoreBackupAssets: data => ipcRenderer.invoke('backup:restore-assets', data),
  currentMap: () => ipcRenderer.invoke('map:current'),
  selectMap: () => ipcRenderer.invoke('map:select'),
  rememberMap: id => ipcRenderer.invoke('map:remember', id),
  loadCustomPins: async () => {
    const r = await fetch('/__custom_pins')
    if (!r.ok) return []
    const j = await r.json()
    return Array.isArray(j?.pins) ? j.pins : []
  },
  saveCustomPins: async pins => {
    const r = await fetch('/__custom_pins', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({pins}),
    })
    if (!r.ok) return null
    return await r.json()
  },
})
