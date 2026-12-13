import {createIconDocument} from './icon-document.js'
import {createPaintTools} from './icon-paint-tools.js'
import {orderPreview} from './order-preview.js'

const paths = {
  move: 'M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3m12-6 3 3-3 3',
  select: 'M8 3H4v4m8-4h2m4 0h2v4m0 4v2m0 4v3h-4m-4 0h-2m-4 0H4v-4m0-4v-2',
  wand: 'm3 21 13-13 3 3L6 24zM12 12l3 3M18 2v4m-2-2h4M6 3v4M4 5h4m11 11v4m-2-2h4',
  paint: 'm4 15 11-11a2 2 0 0 1 3 0l2 2a2 2 0 0 1 0 3L9 20l-6 1zM13 6l5 5M4 15l5 5',
  erase: 'm3 14 10-10a2 2 0 0 1 3 0l4 4a2 2 0 0 1 0 3l-9 9H8l-5-5zM8 9l7 7m-4 4h10',
  fill: 'm3 12 8-8 9 9-8 8zM7 2l6 6M5 14h13m3 1s-2 3-2 4a2 2 0 0 0 4 0c0-1-2-4-2-4z',
  sample: 'm16 3 5 5-3 3-2-2-9 10-4 1 1-4 10-9-2-2z',
  line: 'M4 20 20 4',
  rect: 'M4 5h16v14H4z',
  ellipse: 'M21 12a9 7 0 1 1-18 0 9 7 0 1 1 18 0z',
  undo: 'm8 4-5 5 5 5M3 9h11a6 6 0 0 1 0 12h-2',
  redo: 'm16 4 5 5-5 5m5-5H10a6 6 0 0 0 0 12h2',
  grid: 'M3.5 3.5h17v17h-17zM9 4v16m6-16v16M4 9h16M4 15h16',
  minus: 'M5 12h14', plus: 'M12 5v14M5 12h14', down: 'm6 9 6 6 6-6', up: 'm6 15 6-6 6 6',
  layers: 'm3 8 9-5 9 5-9 5zM3 12l9 5 9-5M3 16l9 5 9-5',
  copy: 'M9 9h11v12H9zM6 16H3V3h12v3',
  trash: 'M4 6h16M8 6V3h8v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zm13 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0z',
  hidden: 'm3 3 18 18M2 12s3-5 7-6m4-1c5 1 9 7 9 7s-2 3-5 5m-3 2C7 20 2 12 2 12',
  lock: 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 5v2',
  unlock: 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 7.4-2m-3.4 9v3',
  import: 'M4 15v5h16v-5M12 3v12m-5-5 5 5 5-5',
}

function svg(id) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[id]}"/></svg>`
}

function iconButton(id, label, click) {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'is-btn'
  button.title = label
  button.setAttribute('aria-label', label)
  button.innerHTML = svg(id)
  button.onclick = click
  return button
}

export function createPalette(panel) {
  const field = panel.querySelector('.is-color-field')
  const marker = field.firstElementChild
  const hex = panel.querySelector('.is-hex')
  const native = panel.querySelector('[type=color]')
  const hue = panel.querySelector('.is-hue')
  const channels = [...panel.querySelectorAll('.is-rgb input')]
  let saturation = 0, brightness = 1, value = '#ffffff'

  function sync(hexValue, fromHSV = false) {
    if (!/^#[a-f\d]{6}$/i.test(hexValue)) return
    value = hexValue.toLowerCase()
    const rgb = value.slice(1).match(/../g).map(pair => parseInt(pair, 16))
    if (!fromHSV) {
      const [r,g,b] = rgb.map(channel => channel / 255)
      const max = Math.max(r,g,b), delta = max - Math.min(r,g,b)
      brightness = max
      saturation = max > 0 ? delta / max : 0
      if (delta) {
        const sector = max === r ? (g-b)/delta : max === g ? (b-r)/delta + 2 : (r-g)/delta + 4
        hue.value = Math.round((sector * 60 + 360) % 360)
      }
    }
    native.value = value
    hex.value = value.toUpperCase()
    channels.forEach((channel, index) => { channel.value = rgb[index] })
    field.style.setProperty('--hue', hue.value)
    marker.style.left = saturation * 100 + '%'
    marker.style.top = (1 - brightness) * 100 + '%'
    panel.style.setProperty('--ink', value)
  }
  function setHSV() {
    const chroma = brightness * saturation
    const sector = (Number(hue.value) % 360) / 60
    const x = chroma * (1 - Math.abs(sector % 2 - 1))
    const rgb = [[chroma,x,0],[x,chroma,0],[0,chroma,x],[0,x,chroma],[x,0,chroma],[chroma,0,x]][Math.floor(sector)]
    sync('#' + rgb.map(c => Math.round((c + brightness - chroma) * 255).toString(16).padStart(2,'0')).join(''), true)
  }
  function pick(event) {
    const bounds = field.getBoundingClientRect()
    saturation = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width))
    brightness = 1 - Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height))
    setHSV()
  }
  field.onpointerdown = event => {
    if (event.button !== 0 || !event.isPrimary) return
    field.setPointerCapture(event.pointerId)
    pick(event)
  }
  field.onpointermove = event => { if (field.hasPointerCapture(event.pointerId)) pick(event) }
  native.oninput = () => sync(native.value)
  hue.oninput = setHSV
  hex.onchange = () => {
    let candidate = hex.value.trim().replace(/^#/, '')
    if (/^[a-f\d]{3}$/i.test(candidate)) candidate = [...candidate].map(c => c+c).join('')
    sync(/^[a-f\d]{6}$/i.test(candidate) ? '#' + candidate : value)
  }
  for (const channel of channels) {
    channel.oninput = () => {
      if (channels.every(input => input.value !== '' && input.validity.valid)) {
        sync('#' + channels.map(input => Number(input.value).toString(16).padStart(2,'0')).join(''))
      }
    }
    channel.onchange = () => sync(value)
  }
  sync(value)
  return {get value() { return value }, set: sync}
}

const toolList = [
  ['move','Перемещение','V'], ['select','Выделение','M'], ['wand','Волшебная палочка','W'],
  ['paint','Карандаш','B'], ['erase','Ластик','E'], ['fill','Заливка','G'], ['sample','Пипетка','I'],
  ['line','Линия','L'], ['rect','Прямоугольник','U'], ['ellipse','Эллипс','O'],
]
const commands = [
  ['scale','Трансформировать','Ctrl+T'],
  ['select-all','Выделить всё','Ctrl+A'], ['deselect','Снять выделение','Ctrl+D'],
  ['copy','Копировать','Ctrl+C'], ['cut','Вырезать','Ctrl+X'], ['paste','Вставить','Ctrl+V'], ['delete','Очистить пиксели','Del'],
  ['flip-x','Отразить по горизонтали'], ['flip-y','Отразить по вертикали'],
  ['rotate-left','Повернуть на 90° влево'], ['rotate-right','Повернуть на 90° вправо'],
]

function transformOnCanvas(host, tools, doc, done) {
  const edit = tools.beginScale()
  if (!edit) return
  const board = host.querySelector('.is-board')
  const canvas = board.querySelector('.is-image')
  const overlay = board.querySelector('.is-overlay')
  const buffer = canvas.cloneNode()
  const panel = document.createElement('div')
  panel.className = 'is-transform'
  panel.innerHTML = `
    <label>Размер <input type="number" min="1" max="3200" step="any" value="100" aria-label="Масштаб в процентах"> %</label>
    <label>Угол <input type="number" step="any" value="0" aria-label="Угол поворота"> °</label>
    <output></output>
    <button class="is-btn" type="button" title="Отмена (Esc)">Отмена</button>
    <button class="is-btn" type="button" title="Применить (Enter)">Применить</button>`
  const [percent, angle] = panel.querySelectorAll('input')
  const [cancel, apply] = panel.querySelectorAll('button')
  const frame = document.createElement('div')
  frame.className = 'is-transform-frame'
  for (const [x,y] of [[-1,-1],[1,-1],[-1,1],[1,1]]) {
    const handle = document.createElement('span')
    handle.dataset.x = x
    handle.dataset.y = y
    handle.style.left = x < 0 ? '0' : '100%'
    handle.style.top = y < 0 ? '0' : '100%'
    handle.style.cursor = x === y ? 'nwse-resize' : 'nesw-resize'
    handle.title = 'Потяните для изменения размера'
    frame.append(handle)
  }
  const rotation = document.createElement('span')
  rotation.className = 'is-rotate'
  rotation.title = 'Поворот · Shift — шаг 15°'
  frame.append(rotation)
  const top = host.querySelector('.is-top')
  const blocked = host.closest('dialog').querySelectorAll('.is-inspector,.is-rail,.work-library,.work-header,.work-footer')
  for (const node of blocked) node.inert = true
  top.hidden = overlay.hidden = true
  top.after(panel)
  board.append(frame)
  board.classList.add('transforming')
  let cx = edit.x + edit.width / 2, cy = edit.y + edit.height / 2
  let w = edit.width, h = edit.height, degrees = 0, drag
  function draw() {
    const result = edit.resize(w, h, cx, cy, degrees)
    buffer.getContext('2d').putImageData(result.output, 0, 0)
    doc.composite(canvas.getContext('2d'), buffer)
    const preview = host.querySelector('.is-native-preview canvas').getContext('2d')
    preview.clearRect(0,0,32,32)
    preview.drawImage(canvas,0,0)
    Object.assign(frame.style, {
      left: cx / 32 * 100 + '%', top: cy / 32 * 100 + '%',
      width: w / 32 * 100 + '%', height: h / 32 * 100 + '%',
      transform: 'translate(-50%,-50%) rotate(' + degrees + 'deg)',
    })
    rotation.classList.toggle('inside', cy - Math.cos(degrees * Math.PI / 180) * h / 2 < 3)
    const info = panel.querySelector('output')
    info.textContent = !result.visible ? 'Вне кадра' : w + ' × ' + h + (result.clipped ? ' · обрезка' : '')
    info.classList.toggle('clipped', result.clipped || !result.visible)
    apply.disabled = !result.visible || !percent.value || !angle.value || !percent.validity.valid || !angle.validity.valid
  }
  function setSize(value) {
    w = Math.max(1, Math.round(edit.width * value / 100))
    h = Math.max(1, Math.round(edit.height * value / 100))
  }
  percent.oninput = () => {
    if (percent.value && percent.validity.valid) setSize(percent.valueAsNumber)
    draw()
  }
  angle.oninput = () => {
    if (angle.value && angle.validity.valid) degrees = angle.valueAsNumber % 360
    draw()
  }
  function point(e) {
    const box = board.getBoundingClientRect()
    return {x: (e.clientX - box.left) * 32 / box.width, y: (e.clientY - box.top) * 32 / box.height}
  }
  frame.onpointerdown = e => {
    if (e.button !== 0 || drag) return
    e.preventDefault()
    frame.setPointerCapture(e.pointerId)
    const p = point(e)
    const x = Number(e.target.dataset.x), y = Number(e.target.dataset.y)
    const r = degrees * Math.PI / 180
    const vx = x * edit.width * Math.cos(r) - y * edit.height * Math.sin(r)
    const vy = x * edit.width * Math.sin(r) + y * edit.height * Math.cos(r)
    drag = {p, cx, cy, degrees, id:e.pointerId, rotate:e.target === rotation, vx, vy,
      ratio: Number(percent.value) / 100, start:Math.atan2(p.y - cy, p.x - cx)}
  }
  frame.onpointermove = e => {
    if (drag?.id !== e.pointerId) return
    const p = point(e)
    const dx = p.x - drag.p.x, dy = p.y - drag.p.y
    const {vx, vy} = drag
    if (drag.rotate) {
      const delta = Math.atan2(p.y - cy, p.x - cx) - drag.start
      const step = e.shiftKey ? 15 : 0.1
      degrees = Math.round((drag.degrees + delta * 180 / Math.PI) / step) * step
      degrees = Number((((degrees + 540) % 360) - 180).toFixed(1))
      angle.value = degrees
    } else if (vx || vy) {
      const ratio = Math.max(0.01, Math.min(32, drag.ratio + (dx * vx + dy * vy) / (vx * vx + vy * vy)))
      percent.value = Number((ratio * 100).toFixed(2))
      setSize(ratio * 100)
      cx = drag.cx + (ratio - drag.ratio) * vx / 2
      cy = drag.cy + (ratio - drag.ratio) * vy / 2
    } else {
      cx = drag.cx + Math.round(dx)
      cy = drag.cy + Math.round(dy)
    }
    draw()
  }
  frame.onlostpointercapture = () => { drag = null }
  function finish(accept) {
    if (accept && apply.disabled) return
    panel.remove()
    frame.remove()
    board.classList.remove('transforming')
    top.hidden = overlay.hidden = false
    for (const node of blocked) node.inert = false
    if (accept) edit.apply()
    doc.render()
    done()
    canvas.focus({preventScroll:true})
  }
  cancel.onclick = () => finish(false)
  apply.onclick = () => finish(true)
  draw()
  apply.focus({preventScroll:true})
  return {finish}
}

export function createIconStudio(host, onChange = () => {}) {
  host.classList.add('icon-studio')
  host.setAttribute('aria-label', 'Область редактирования иконки')
  host.innerHTML = `
    <div class="is-top">
      <strong class="is-tool-name"></strong>
      <label class="is-option is-size">Размер <input type="range" min="1" max="16" value="1" aria-label="Размер инструмента"><output>1 px</output></label>
      <label class="is-option is-tolerance" hidden>Допуск <input type="range" min="0" max="255" value="0" aria-label="Допуск цвета"><output>0</output></label>
      <label class="is-option is-filled" hidden><input type="checkbox"> Заливка</label>
      <div class="is-edit"><button type="button" class="is-btn is-edit-toggle" aria-expanded="false">Правка ${svg('down')}</button><div class="is-edit-menu" hidden></div></div>
      <div class="is-history"></div>
    </div>
    <div class="is-work">
      <div class="is-rail" role="toolbar" aria-label="Инструменты"></div>
      <section class="is-center" aria-label="Холст">
        <div class="is-viewport"><div class="is-board"><canvas class="is-image" width="32" height="32" tabindex="0" aria-label="Редактировать иконку"></canvas><canvas class="is-overlay" width="32" height="32" aria-hidden="true"></canvas></div></div>
        <div class="is-empty">Выберите иконку</div><div class="is-layer-hint" hidden></div>
        <div class="is-viewbar"><div class="is-zoom"></div><span class="is-native-preview" title="Иконка в натуральную величину"><canvas width="32" height="32" aria-label="Предпросмотр в масштабе 1 к 1"></canvas></span></div>
      </section>
      <aside class="is-inspector">
        <section class="is-palette" aria-label="Палитра">
          <div class="is-color-head"><h3>Цвет</h3><label class="is-swatch"><input type="color" value="#ffffff" aria-label="Выбрать цвет"></label><input class="is-hex" aria-label="Цвет HEX" maxlength="7" spellcheck="false"></div>
          <div class="is-color-field" title="Насыщенность и яркость"><i></i></div>
          <input class="is-hue" type="range" min="0" max="359" value="0" aria-label="Цветовой тон">
          <div class="is-rgb">${['R','G','B'].map((label,index) => `<label>${label}<input type="number" min="0" max="255" step="1" aria-label="${['Красный','Зелёный','Синий'][index]}"></label>`).join('')}</div>
          <div class="is-effects">
            <button type="button" class="is-btn" data-command="smart-fill">Умная заливка</button>
            <div class="is-fill-modes" role="group" aria-label="Цвета для умной заливки">
              <label title="Перекрасить все цвета с сохранением светлоты"><input type="checkbox" value="all" checked>Все</label>
              <label title="Заменить белые и почти белые пиксели цветом палитры"><input type="checkbox" value="white">Белый</label>
              <label title="Заменить чёрные и почти чёрные пиксели цветом палитры"><input type="checkbox" value="black">Чёрный</label>
            </div>
            <button type="button" class="is-btn" data-command="outline" title="Добавить внешний контур ко всему активному слою цветом палитры">Обводка</button>
            <select aria-label="Толщина обводки" title="Толщина обводки в пикселях"></select>
          </div>
        </section>
        <section class="is-layers" aria-label="Слои">
          <div class="is-layer-head"><h3>${svg('layers')}Слои</h3><span class="is-count"></span></div>
          <div class="is-layer-properties"><select aria-label="Режим наложения" title="Режим наложения"></select>
            <label>Непрозрачность <input type="number" min="0" max="100" step="1" aria-label="Непрозрачность слоя">%</label>
            <input type="range" min="0" max="100" step="1" aria-label="Изменить непрозрачность слоя">
          </div>
          <div class="is-layer-list" aria-label="Список слоёв"></div><div class="is-layer-actions" role="toolbar" aria-label="Действия со слоями"></div><button type="button" class="is-merge" title="Объединить видимые слои · Ctrl+Shift+E">Объединить видимые</button>
        </section>
      </aside>
    </div>`
  const $ = selector => host.querySelector(selector)
  const canvas = $('.is-image'), board = $('.is-board'), viewport = $('.is-viewport')
  const palette = createPalette($('.is-palette'))
  const strokeWidth = $('.is-effects select')
  const smartFill = $('[data-command="smart-fill"]')
  const fillChecks = [...host.querySelectorAll('.is-fill-modes input')]
  for (const check of fillChecks) {
    check.onchange = () => {
      if (!fillChecks.some(input => input.checked)) check.checked = true
    }
  }
  const stroke = $('[data-command="outline"]')
  for (let n = 1; n <= 8; n++) strokeWidth.add(new Option(n + ' px', n))
  for (const button of [smartFill, stroke]) {
    button.onclick = () => {
      tools.command(button.dataset.command, Number(strokeWidth.value))
      canvas.focus({preventScroll:true})
    }
  }
  const layerList = $('.is-layer-list'), blend = $('.is-layer-properties select'), alpha = $('.is-layer-properties input')
  const opacity = $('.is-layer-properties input[type=range]')
  let layerPreview
  const size = $('.is-size input'), tolerance = $('.is-tolerance input'), filled = $('.is-filled input')
  const edit = $('.is-edit'), menu = $('.is-edit-menu'), editToggle = $('.is-edit-toggle')
  const dialog = host.closest('dialog') || host
  const layerRows = new Map(), buttons = new Map(), menuItems = new Map()
  let doc, tools, transform, enabled = false, currentTool = 'paint', activeRowId
  let ready = false, zoom = null, displayedZoom = 1, grid = false, draggedLayerId = null
  const canPaint = () => Boolean(enabled && doc?.active?.visible && !doc.active.locked)
  const beforeLayerAction = callback => () => {
    if (!enabled) return
    tools.cancel()
    callback()
  }
  function activateTool(id) {
    const [, label] = toolList.find(([key]) => key === id)
    currentTool = id
    tools.setTool(id)
    for (const [name, button] of buttons) button.setAttribute('aria-pressed', String(name === id))
    $('.is-tool-name').textContent = label
    $('.is-size').hidden = !['paint','erase','line','rect','ellipse'].includes(id)
    $('.is-tolerance').hidden = !['wand','fill'].includes(id)
    $('.is-filled').hidden = !['rect','ellipse'].includes(id)
    board.dataset.tool = id
  }
  size.oninput = () => { $('.is-size output').textContent = size.value + ' px' }
  tolerance.oninput = () => { $('.is-tolerance output').textContent = tolerance.value }
  for (const [id, label, key] of toolList) {
    const button = iconButton(id, `${label} (${key})`, () => activateTool(id))
    button.dataset.tool = id
    if (['paint','line'].includes(id)) button.classList.add('is-start-group')
    buttons.set(id, button)
    $('.is-rail').append(button)
  }
  function history(direction) {
    if (!enabled) return
    tools.cancel()
    if (direction === 'undo' ? !doc.canUndo : !doc.canRedo) return
    tools.reset()
    doc[direction]()
  }
  const undo = iconButton('undo','Отменить (Ctrl+Z)', () => history('undo'))
  const redo = iconButton('redo','Повторить (Ctrl+Shift+Z)', () => history('redo'))
  $('.is-history').append(undo, redo)
  function toggleMenu(open) {
    menu.hidden = !open
    editToggle.setAttribute('aria-expanded', String(open))
  }
  editToggle.onclick = () => toggleMenu(menu.hidden)
  const dismissMenu = event => { if (!edit.contains(event.target)) toggleMenu(false) }
  dialog.addEventListener('pointerdown', dismissMenu)
  for (const [id,label,shortcut] of commands) {
    const item = document.createElement('button')
    item.type = 'button'
    item.className = 'is-btn is-menu-item'
    item.dataset.command = id
    item.textContent = label
    if (shortcut) {
      const keys = document.createElement('kbd')
      keys.textContent = shortcut
      item.append(keys)
    }
    item.onclick = () => {
      toggleMenu(false)
      canvas.focus({preventScroll:true})
      if (id === 'scale') transform = transformOnCanvas(host, tools, doc, () => { transform = null })
      else tools.command(id)
    }
    menuItems.set(id, item)
    menu.append(item)
  }
  const toolOptions = () => ({
    size: Number(size.value), tolerance: Number(tolerance.value), color: palette.value, filled: filled.checked,
    fillModes: Object.fromEntries(fillChecks.map(input => [input.value, input.checked])),
  })
  doc = createIconDocument(canvas, () => { if (ready) { refresh(); onChange(doc) } })
  tools = createPaintTools({
    canvas, overlay: $('.is-overlay'), getContext: () => doc.active.canvas.getContext('2d'), canEdit: canPaint,
    beforeEdit: () => doc.remember(), render: () => doc.render(), getOptions: toolOptions,
    onSelectionChange: () => { if (ready) refreshCommands() }, onSample: hex => { palette.set(hex); activateTool('paint') },
  })
  function sizeBoard() {
    if (!viewport.clientWidth || !viewport.clientHeight) return
    const fit = Math.max(1, Math.floor((Math.min(viewport.clientWidth, viewport.clientHeight) - 28) / 32))
    displayedZoom = zoom ?? fit
    if (zoom === null) board.style.removeProperty('--board-size')
    else board.style.setProperty('--board-size', (32 * displayedZoom) + 'px')
    zoomValue.textContent = displayedZoom * 100 + '%'
    zoomValue.title = 'Вписать холст в окно'
    zoomOut.disabled = !enabled || displayedZoom <= 1
    zoomIn.disabled = !enabled || displayedZoom >= 48
  }
  function changeZoom(direction) {
    const levels = [1,2,3,4,6,8,10,12,16,20,24,32,48]
    zoom = direction > 0 ? levels.find(level => level > displayedZoom) ?? 48 : levels.findLast(level => level < displayedZoom) ?? 1
    sizeBoard()
    viewport.scrollLeft = (viewport.scrollWidth - viewport.clientWidth) / 2
    viewport.scrollTop = (viewport.scrollHeight - viewport.clientHeight) / 2
  }
  const zoomOut = iconButton('minus','Уменьшить масштаб', () => changeZoom(-1))
  const zoomIn = iconButton('plus','Увеличить масштаб', () => changeZoom(1))
  const zoomValue = document.createElement('button')
  zoomValue.type = 'button'
  zoomValue.className = 'is-btn is-zoom-value'
  zoomValue.setAttribute('aria-label','Вписать холст в окно')
  zoomValue.onclick = () => { zoom = null; sizeBoard() }
  const gridButton = iconButton('grid','Пиксельная сетка', () => {
    grid = !grid
    gridButton.setAttribute('aria-pressed',String(grid))
    board.classList.toggle('is-grid', grid)
  })
  gridButton.setAttribute('aria-pressed','false')
  $('.is-zoom').append(zoomOut, zoomValue, zoomIn, gridButton)
  const observer = new ResizeObserver(sizeBoard)
  viewport.addEventListener('pointerdown', event => {
    if (event.target === viewport && event.button === 0 && !transform && tools.hasSelection()) tools.command('deselect')
  })
  observer.observe(viewport)

  for (const [value,label] of [['source-over','Обычный'],['multiply','Умножение'],['screen','Экран'],['overlay','Перекрытие'],['darken','Затемнение'],['lighten','Осветление']]) blend.add(new Option(label, value))
  blend.onchange = beforeLayerAction(() => doc.update(doc.activeId, {blend:blend.value}))
  let opacityLayer
  opacity.oninput = () => {
    if (!enabled || doc.active.locked) return
    if (opacityLayer !== doc.active) {
      tools.cancel()
      doc.remember()
      opacityLayer = doc.active
    }
    doc.active.opacity = opacity.valueAsNumber / 100
    doc.render()
  }
  opacity.onchange = opacity.onblur = opacity.onpointercancel = () => { opacityLayer = null }
  alpha.onchange = beforeLayerAction(() => {
    if (alpha.value.trim() === '') { alpha.value = Math.round(doc.active.opacity * 100); return }
    alpha.value = Math.round(Math.max(0, Math.min(100, Number(alpha.value))))
    doc.update(doc.activeId, {opacity: Number(alpha.value) / 100})
  })
  function rename(id) {
    const row = layerRows.get(id)
    if (!row || row.querySelector('input')) return
    const button = row.querySelector('.is-layer-select'), name = row.querySelector('.is-layer-name')
    const input = document.createElement('input')
    input.type = 'text'
    input.className = 'is-rename'
    input.setAttribute('aria-label','Название слоя')
    input.value = name.textContent
    button.hidden = true
    button.after(input)
    let finished = false
    function finish(save) {
      if (finished) return
      finished = true
      input.remove()
      button.hidden = false
      if (save && input.value.trim() && input.value.trim() !== name.textContent) doc.update(id, {name:input.value.trim()})
    }
    input.onblur = () => finish(true)
    input.onkeydown = event => {
      if (event.key !== 'Enter' && event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      finish(event.key === 'Enter')
      button.focus()
    }
    input.focus()
    input.select()
  }
  function makeLayerRow(id) {
    const row = document.createElement('div')
    row.className = 'is-layer-row'
    const eye = iconButton('eye','',beforeLayerAction(() => {
      const layer = doc.layers.find(layer => layer.id === id)
      doc.update(id, {visible: !layer.visible})
    }))
    const lock = iconButton('unlock','',beforeLayerAction(() => {
      const layer = doc.layers.find(layer => layer.id === id)
      doc.update(id, {locked: !layer.locked})
    }))
    eye.classList.add('is-eye')
    lock.classList.add('is-lock')
    const choose = document.createElement('button')
    choose.type = 'button'
    choose.className = 'is-btn is-layer-select'
    choose.innerHTML = '<canvas width="32" height="32" aria-hidden="true"></canvas><span class="is-layer-name"></span>'
    choose.onclick = beforeLayerAction(() => { if (doc.activeId !== id) doc.select(id) })
    choose.ondblclick = () => rename(id)
    choose.ondragstart = event => {
      tools.cancel()
      draggedLayerId = id
      layerPreview = orderPreview(layerList, [row])
      event.dataTransfer.setData('application/x-icon-layer', id)
      event.dataTransfer.effectAllowed = 'move'
    }
    choose.ondragend = () => {
      draggedLayerId = null
      layerPreview?.finish()
      layerPreview = null
    }
    row.ondragover = event => {
      if (!draggedLayerId) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'move'
      layerPreview.move(row, event.clientY > row.getBoundingClientRect().top + row.offsetHeight / 2)
    }
    row.ondrop = event => {
      if (!draggedLayerId) return
      event.preventDefault()
      const from = doc.layers.findIndex(layer => layer.id === draggedLayerId)
      const target = layerPreview.finish().reverse().indexOf(layerRows.get(draggedLayerId))
      layerPreview = null
      doc.select(draggedLayerId)
      doc.reorder(draggedLayerId, target - from)
      draggedLayerId = null
    }
    row.append(eye,choose,lock)
    return row
  }
  const merge = $('.is-merge')
  merge.onclick = beforeLayerAction(() => { doc.mergeVisible(); canvas.focus({preventScroll:true}) })
  const layerActions = [
    ['plus','Новый слой', () => doc.add()], ['import','Импортировать изображение как слой', () => host.dispatchEvent(new Event('importlayer'))],
    ['copy','Дублировать слой', () => doc.duplicate()], ['up','Поднять слой', () => doc.reorder(doc.activeId,1)],
    ['down','Опустить слой', () => doc.reorder(doc.activeId,-1)], ['trash','Удалить слой', () => doc.remove()],
  ].map(([icon,label,action]) => {
    const button = iconButton(icon,label,beforeLayerAction(action))
    $('.is-layer-actions').append(button)
    return button
  })
  function refreshCommands() {
    smartFill.disabled = stroke.disabled = strokeWidth.disabled = !canPaint()
    smartFill.title = tools.hasSelection()
      ? 'Перекрасить выделение с сохранением светлоты и прозрачности'
      : 'Перекрасить весь слой с сохранением светлоты и прозрачности'
    for (const [id,item] of menuItems) {
      if (id === 'scale') {
        item.disabled = !tools.canScale()
        continue
      }
      item.disabled = !enabled || (id === 'deselect' && !tools.hasSelection()) ||
        (id === 'paste' && !tools.hasClipboard()) || (!canPaint() && !['deselect','select-all','copy'].includes(id))
    }
  }
  function refresh() {
    const layers = enabled ? doc.layers : []
    const active = enabled ? doc.active : null
    const currentIds = new Set(layers.map(layer => layer.id))
    for (const [id,row] of layerRows) if (!currentIds.has(id)) { row.remove(); layerRows.delete(id) }
    for (let index = layers.length - 1; index >= 0; index--) {
      const layer = layers[index]
      let row = layerRows.get(layer.id)
      if (!row) { row = makeLayerRow(layer.id); layerRows.set(layer.id,row) }
      const position = layers.length - index - 1
      if (layerList.children[position] !== row) layerList.insertBefore(row,layerList.children[position] || null)
      row.classList.toggle('is-chosen', layer === active)
      row.classList.toggle('is-muted', !layer.visible)
      const choose = row.querySelector('.is-layer-select')
      choose.setAttribute('aria-pressed',String(layer === active))
      choose.draggable = !layer.locked
      choose.title = layer.name + ' · Двойной щелчок для переименования (F2)'
      row.querySelector('.is-layer-name').textContent = layer.name
      for (const [selector,state,on,off,label] of [
        ['.is-eye', layer.visible, 'eye', 'hidden', layer.visible ? 'Скрыть слой' : 'Показать слой'],
        ['.is-lock', !!layer.locked, 'lock','unlock', layer.locked ? 'Разблокировать слой' : 'Заблокировать слой'],
      ]) {
        const btn = row.querySelector(selector)
        if (btn.dataset.state !== String(state)) {
          btn.innerHTML = svg(state ? on : off)
          btn.dataset.state = String(state)
        }
        btn.title = label + ' «' + layer.name + '»'
        btn.setAttribute('aria-label', btn.title)
      }
      const ctx = row.querySelector('canvas').getContext('2d')
      ctx.clearRect(0,0,32,32)
      ctx.drawImage(layer.canvas,0,0)
    }
    if (active && activeRowId !== active.id) layerRows.get(active.id)?.scrollIntoView({block:'nearest', inline:'nearest', container:'nearest'})
    activeRowId = active?.id
    $('.is-count').textContent = layers.length
    blend.disabled = alpha.disabled = opacity.disabled = !active || active.locked
    opacity.value = active ? Math.round(active.opacity * 100) : 0
    if (active) {
      blend.value = active.blend
      if (document.activeElement !== alpha) alpha.value = Math.round(active.opacity * 100)
    } else alpha.value = ''
    const idx = layers.indexOf(active)
    layerActions.forEach(button => { button.disabled = !enabled })
    layerActions[3].disabled = !active || idx === layers.length - 1 || active.locked
    layerActions[4].disabled = !active || idx === 0 || active.locked
    const visible = layers.filter(layer=>layer.visible)
    merge.disabled = !enabled || visible.length < 2 || visible.some(layer=>layer.locked)
    merge.title = visible.some(layer=>layer.locked) ? 'Снимите блокировку видимых слоёв' : 'Объединить видимые слои · Ctrl+Shift+E'
    layerActions[5].disabled = !active || layers.length === 1 || active.locked
    undo.disabled = !enabled || !doc.canUndo
    redo.disabled = !enabled || !doc.canRedo
    const small = $('.is-native-preview canvas').getContext('2d')
    small.clearRect(0,0,32,32)
    if (enabled) small.drawImage(canvas,0,0)
    const hint = $('.is-layer-hint')
    hint.hidden = !enabled || canPaint()
    if (!hint.hidden) hint.textContent = active?.locked ? 'Слой заблокирован' : 'Слой скрыт'
    refreshCommands()
  }
  function setEnabled(value) {
    enabled = Boolean(value)
    if (!enabled) { tools.reset(); toggleMenu(false) }
    host.classList.toggle('is-disabled', !enabled)
    $('.is-empty').hidden = enabled
    for (const element of host.querySelectorAll('.is-rail button,.is-top input,.is-palette input,.is-edit-toggle,.is-zoom button')) element.disabled = !enabled
    $('.is-palette').inert = !enabled
    board.inert = !enabled
    refresh()
    sizeBoard()
  }
  function keydown(event) {
    if (!enabled || event.defaultPrevented || event.isComposing || event.target.closest('dialog') !== dialog) return
    if (transform) {
      if (event.key === 'Enter' || event.key === 'Escape') {
        event.preventDefault()
        transform.finish(event.key === 'Enter')
      } else if ((event.ctrlKey || event.metaKey) && ['KeyS','KeyT'].includes(event.code)) {
        event.preventDefault()
      }
      event.stopImmediatePropagation()
      return
    }
    if (event.target.closest('input,textarea,select,[contenteditable="true"]')) return
    const mod = event.ctrlKey || event.metaKey
    let action
    if (event.key === 'Escape') {
      if (!menu.hidden) action = () => { toggleMenu(false); editToggle.focus() }
      else if (tools.hasSelection()) action = () => tools.command('deselect')
    } else if (mod && !event.altKey) {
      if (event.code === 'KeyT') action = () => menuItems.get('scale').click()
      else if (event.code === 'KeyZ') action = () => history(event.shiftKey ? 'redo' : 'undo')
      else if (event.code === 'KeyY') action = () => history('redo')
      else if (event.code === 'KeyE' && event.shiftKey) action = () => merge.click()
      else if (event.code === 'KeyJ' && !event.shiftKey) action = beforeLayerAction(() => doc.duplicate())
      else if (event.code === 'KeyN' && event.shiftKey) action = beforeLayerAction(() => doc.add())
      else if (!event.shiftKey) {
        const id = {KeyA:'select-all',KeyD:'deselect',KeyC:'copy',KeyX:'cut'}[event.code]
        if (id) action = () => { if (!menuItems.get(id).disabled) tools.command(id) }
      }
    } else if (!mod && !event.altKey && !event.shiftKey) {
      if (event.key === 'Delete' || event.key === 'Backspace') action = () => { if (canPaint()) tools.command('delete') }
      else if (event.key === 'F2') action = () => rename(doc.activeId)
      else if (event.code === 'BracketLeft' || event.code === 'BracketRight') action = () => {
        size.value = Number(size.value) + (event.code === 'BracketLeft' ? -1 : 1)
        size.oninput()
      }
      else {
        const target = toolList.find(([, ,key]) => 'Key' + key === event.code)
        if (target) action = () => activateTool(target[0])
      }
    }
    if (action) { event.preventDefault(); event.stopPropagation(); action() }
  }
  async function paste(event) {
    if (!enabled || transform || event.target.closest('input:not([type=range]):not([type=checkbox]),textarea,[contenteditable=true]')) return
    const data = event.clipboardData
    let file = [...data.files].find(f => f.type.startsWith('image/'))
    const text = data.getData('text/plain').trim()
    event.preventDefault()
    const internal=data.getData('application/x-atlas-pixels')
    if (internal || !file && !text) {
      const png=data.getData('text/html').match(/data:image\/png;base64,([a-zA-Z0-9+/=]+)/)
      if (png) file=new File([Uint8Array.from(atob(png[1]),c=>c.charCodeAt(0))],'Выделение.png',{type:'image/png'})
    }
    if (!file && !text) {
      if (tools.hasClipboard()) tools.command('paste')
      return
    }
    if (!file) {
      const source=document.createElement('canvas')
      source.width=source.height=256
      const g=source.getContext('2d')
      const label = Array.from(text).slice(0,48).join('')
      g.font = '100px "Segoe UI Emoji","Segoe UI Symbol",sans-serif'
      g.fillStyle = palette.value
      const m = g.measureText(label)
      const k = 236 / Math.max(1,m.actualBoundingBoxRight+m.actualBoundingBoxLeft,m.actualBoundingBoxAscent+m.actualBoundingBoxDescent)
      g.translate(128,128)
      g.scale(k,k)
      g.fillText(label,(m.actualBoundingBoxLeft-m.actualBoundingBoxRight)/2,(m.actualBoundingBoxAscent-m.actualBoundingBoxDescent)/2)
      const blob=await new Promise(resolve=>source.toBlob(resolve))
      if(!blob||!dialog.open)return
      file=new File([blob],label+'.png',{type:'image/png'})
    }
    host.dispatchEvent(new CustomEvent('importlayer',{detail:file}))
  }
  dialog.addEventListener('paste', paste)
  dialog.addEventListener('keydown', keydown)
  ready = true
  activateTool('paint')
  setEnabled(false)
  return {
    doc, canvas, setEnabled,
    finish() { tools.finish() },
    resetTools() { tools.reset(); toggleMenu(false) },
    destroy() {
      tools.cancel()
      observer.disconnect()
      dialog.removeEventListener('pointerdown', dismissMenu)
      dialog.removeEventListener('paste', paste)
      dialog.removeEventListener('keydown', keydown)
    },
  }
}
