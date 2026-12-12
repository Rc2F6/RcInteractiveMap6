// The map consumes the composite PNG. Each editable layer keeps its own straight-alpha bitmap.
const SIDE = 32
const blends = new Set(['source-over', 'multiply', 'screen', 'overlay', 'darken', 'lighten'])
const maxHistoryBytes = 8 * 1024 * 1024

function newLayer(name, image) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SIDE
  if (image) canvas.getContext('2d').drawImage(image, 0, 0, SIDE, SIDE)
  return {id: crypto.randomUUID(), name, visible: true, locked: false, opacity: 1, blend: 'source-over', canvas}
}

function layerProperties(data) {
  return {
    name: String(data.name || 'Слой'),
    visible: data.visible !== false,
    locked: data.locked === true,
    opacity: Number.isFinite(data.opacity) ? Math.min(1, Math.max(0, data.opacity)) : 1,
    blend: blends.has(data.blend) ? data.blend : 'source-over',
  }
}

export function createIconDocument(canvas, onChange = () => {}) {
  canvas.width = canvas.height = SIDE
  const ctx = canvas.getContext('2d', {willReadFrequently: true})
  let layers = [newLayer('Слой 1')]
  let activeId = layers[0].id
  let revision = 0, savedRevision = 0, sequence = 0, generation = 0
  let history = [], future = []

  function composite(target, preview) {
    target.clearRect(0, 0, SIDE, SIDE)
    target.save()
    for (const layer of layers) {
      if (!layer.visible) continue
      target.globalAlpha = layer.opacity
      target.globalCompositeOperation = layer.blend
      target.drawImage(preview && layer.id === activeId ? preview : layer.canvas, 0, 0)
    }
    target.restore()
  }

  function render() {
    composite(ctx)
    onChange()
  }

  function snapshot() {
    return {
      activeId, revision,
      layers: layers.map(({canvas, ...props}) => ({
        ...props, pixels: canvas.getContext('2d').getImageData(0, 0, SIDE, SIDE),
      })),
    }
  }

  function remember() {
    history.push(snapshot())
    let count = history.reduce((sum, state) => sum + state.layers.length, 0)
    while (history.length > 1 && (history.length > 100 || count * SIDE * SIDE * 4 > maxHistoryBytes)) {
      count -= history.shift().layers.length
    }
    future = []
    revision = ++sequence
  }

  function restore(from, to) {
    if (!from.length) return
    to.push(snapshot())
    const state = from.pop()
    layers = state.layers.map(({pixels, ...props}) => {
      const layer = Object.assign(newLayer(props.name), props)
      layer.canvas.getContext('2d').putImageData(pixels, 0, 0)
      return layer
    })
    activeId = state.activeId
    revision = state.revision
    render()
  }

  function replace(next, selected) {
    layers = next
    activeId = layers.some(layer => layer.id === selected) ? selected : layers.at(-1).id
    history = []
    future = []
    savedRevision = revision = ++sequence
    render()
  }

  function insert(layer) {
    remember()
    layers.splice(layers.findIndex(item => item.id === activeId) + 1, 0, layer)
    activeId = layer.id
    render()
  }

  return {
    get layers() { return layers },
    get activeId() { return activeId },
    get active() { return layers.find(layer => layer.id === activeId) },
    get canUndo() { return history.length > 0 },
    get canRedo() { return future.length > 0 },
    get dirty() { return savedRevision !== revision },
    get revision() { return revision },
    render, remember, composite,
    undo() { restore(history, future) },
    redo() { restore(future, history) },
    markSaved(saved = revision) { savedRevision = saved; onChange() },
    select(id) {
      if (id !== activeId && layers.some(layer => layer.id === id)) {
        activeId = id
        onChange()
      }
    },
    add(name, image) {
      insert(newLayer(name || ('Слой ' + (layers.length + 1)), image))
    },
    duplicate() {
      const original = this.active
      const copy = Object.assign(newLayer(original.name, original.canvas), layerProperties(original))
      copy.name = original.name + ' — копия'
      insert(copy)
    },
    mergeVisible() {
      const visible = layers.filter(layer => layer.visible)
      if (visible.length < 2 || visible.some(layer => layer.locked)) return
      const merged = newLayer('Объединённый слой')
      composite(merged.canvas.getContext('2d'))
      remember()
      layers = layers.flatMap(layer => layer === visible.at(-1) ? [merged] : layer.visible ? [] : [layer])
      activeId = merged.id
      render()
    },
    remove() {
      if (layers.length < 2 || this.active.locked) return
      remember()
      const index = layers.findIndex(layer => layer.id === activeId)
      layers.splice(index, 1)
      activeId = layers[Math.max(0, index - 1)].id
      render()
    },
    reorder(id, delta) {
      const index = layers.findIndex(layer => layer.id === id)
      const target = Math.min(layers.length - 1, Math.max(0, index + Math.trunc(delta)))
      if (index < 0 || target === index) return
      remember()
      layers.splice(target, 0, layers.splice(index, 1)[0])
      render()
    },
    update(id, patch) {
      const layer = layers.find(item => item.id === id)
      if (!layer) return
      const values = layerProperties({...layer, ...patch})
      if (!Object.keys(values).some(key => values[key] !== layer[key])) return
      remember()
      Object.assign(layer, values)
      render()
    },
    reset(image) {
      generation++
      replace([newLayer(image ? 'Оригинал' : 'Слой 1', image)])
    },
    startCopy() {
      generation++
      replace(layers, activeId)
    },
    serialize() {
      return {version: 1, activeId, layers: layers.map(({canvas, ...props}) => ({...props, png: canvas.toDataURL('image/png')}))}
    },
    async load(data) {
      const ticket = ++generation
      if (data?.version !== 1 || !Array.isArray(data.layers) || !data.layers.length) {
        throw new Error('Не удалось прочитать слои иконки.')
      }
      const ids = new Set()
      const decoded = await Promise.all(data.layers.map(async item => {
        if (!item?.png?.startsWith('data:image/png;base64,')) throw new Error('Повреждён слой иконки.')
        const image = new Image()
        image.src = item.png
        await image.decode()
        const layer = Object.assign(newLayer(item.name, image), layerProperties(item))
        if (typeof item.id === 'string' && !ids.has(item.id)) layer.id = item.id
        ids.add(layer.id)
        return layer
      }))
      if (ticket !== generation) return false
      replace(decoded, data.activeId)
      return true
    },
  }
}
