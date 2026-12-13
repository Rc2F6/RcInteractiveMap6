import {openMediaLibrary} from './media-browser.js'
import {createIconStudio} from './icon-studio.js'
import {orderPreview} from './order-preview.js'

const paths = {
  resources: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  layers: 'm3 8 9-5 9 5-9 5z M3 12l9 5 9-5 M3 16l9 5 9-5',
  library: 'M3 4h18v16H3z M9 4v16',
  close: 'm6 6 12 12 M18 6 6 18',
  add: 'M12 5v14 M5 12h14',
  upload: 'M12 16V3 m-5 5 5-5 5 5 M4 15v5h16v-5',
  download: 'M12 3v13 m-5-5 5 5 5-5 M4 16v5h16v-5',
  rename: 'm4 16 11-11 4 4L8 20l-5 1z M13 7l4 4',
  remove: 'M3 6h18 M9 6V3h6v3 M6 6l1 15h10l1-15',
  duplicate: 'M8 8h13v13H8z M16 8V3H3v13h5',
  move: 'M3 19V6h6l2 2h10v11z M9 14h7 m-3-3 3 3-3 3',
  search: 'M16 16l5 5 M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
  save: 'M4 3h13l4 4v14H3V3z M7 3v6h9V3 M7 21v-8h10v8',
  grip: 'M8 6h1m6 0h1 M8 12h1m6 0h1 M8 18h1m6 0h1',
}

function glyph(name) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round" stroke-linecap="round"><path d="${paths[name]}"/></svg>`
}

function button(id, title, icon, label = '') {
  return `<button type="button" data-${id} title="${title}" aria-label="${title}">${glyph(icon)}${label}</button>`
}

function ask(message, actions) {
  const dialog = document.createElement('dialog')
  dialog.className = 'work-prompt'
  const title = document.createElement('h3')
  title.textContent = message
  const row = document.createElement('div')
  row.className = 'work-tools'
  for (const [value, label] of actions) {
    const choice = document.createElement('button')
    choice.textContent = label
    choice.onclick = () => dialog.close(value)
    row.append(choice)
  }
  dialog.append(title, row)
  document.body.append(dialog)
  dialog.showModal()
  return new Promise(resolve => dialog.addEventListener('close', () => {
    resolve(dialog.returnValue)
    dialog.remove()
  }, {once: true}))
}

export function showIconWorkshop({initialKey, workshop, getIcons, getSets, swatch, getSprite, resolveAsset, persist, editText, cropImage}) {
  const dialog = document.createElement('dialog')
  dialog.className = 'icon-workshop'
  dialog.setAttribute('aria-labelledby', 'work-title')
  dialog.innerHTML = `
    <header class="work-header">
      <span class="work-emblem">${glyph('layers')}</span><h2 id="work-title">Редактор иконок</h2>
      ${button('resources', 'Библиотека ресурсов', 'resources', 'Ресурсы')}
      ${button('library', 'Библиотека иконок', 'library', 'Библиотека')}
      ${button('close', 'Закрыть редактор иконок', 'close')}
    </header>
    <div class="work-body">
      <section class="work-library" aria-label="Библиотека иконок">
        <div class="work-library-title"><h3>Библиотека</h3><span data-count></span></div>
        <div class="work-set-box"><div class="work-set-top">
          <button class="work-set-toggle" aria-label="Выбрать набор" aria-expanded="false"></button>
          ${button('group', 'Создать набор', 'add')}
        </div><div class="work-set-list" hidden></div></div>
        <label class="work-search">${glyph('search')}<input type="search" placeholder="Найти иконку" aria-label="Найти иконку"></label>
        <div class="work-gallery"><div class="icon-picker-grid" aria-label="Иконки выбранного набора"></div><p class="work-empty" hidden></p></div>
        <div class="work-library-actions">
          ${button('new', 'Новая иконка', 'add', 'Новая иконка')}${button('upload', 'Загрузить иконку', 'upload', 'Импорт')}
        </div>
        <div class="work-icon-actions">${button('duplicate', 'Дублировать иконку', 'duplicate', 'Копия')}${button('move', 'Переместить в набор', 'move')}${button('delete', 'Удалить иконку', 'remove')}</div>
      </section>
      <div class="work-studio-host"></div>
    </div>
    <footer class="work-footer">
      <div class="work-file"><label for="work-name">Имя иконки</label><input id="work-name" class="work-name" autocomplete="off" placeholder="Выберите иконку"></div>
      <span class="work-state"></span>
      ${button('export', 'Экспортировать PNG', 'download', 'PNG')}
      ${button('save', 'Сохранить иконку (Ctrl+S)', 'save', 'Сохранить')}
    </footer><p class="work-status" role="status" hidden></p>`
  document.body.append(dialog)
  const $ = s => dialog.querySelector(s)
  const host = $('.work-studio-host'), gallery = $('.work-gallery'), grid = $('.icon-picker-grid')
  const search = $('.work-search input'), nameInput = $('.work-name'), setList = $('.work-set-list')
  const setButton = $('.work-set-toggle')
  let key = '', set = '', savedName = '', ready = false, generation = 0, saveTicket = 0
  let icons = getIcons(), anchor = '', dragging, dragFrame, scrollDirection = 0
  let selection = new Set(), statusTimer
  const studio = createIconStudio(host, updateState)
  const doc = studio.doc
  const canvas = studio.canvas

  function status(text, temporary = false) {
    clearTimeout(statusTimer)
    $('.work-status').hidden = !text
    $('.work-status').textContent = text
    if (text && temporary) statusTimer = setTimeout(() => status(''), 2600)
  }

  function updateState(model) {
    const dirty = ready && (model?.dirty || nameInput.value !== savedName)
    const state = $('.work-state')
    state.textContent = ready ? (dirty ? 'Есть изменения' : 'Сохранено') : ''
    state.classList.toggle('dirty', Boolean(dirty))
    for (const id of ['export', 'save', 'duplicate']) $('[data-' + id + ']').disabled = !ready
    nameInput.disabled = !ready
    $('[data-delete]').disabled = !key
    $('[data-move]').disabled = !(key || selection.size)
  }

  function setReady(value) {
    ready = value
    studio.setEnabled(value)
    updateState(doc)
  }

  async function write() {
    try {
      if (await persist() !== false) return true
    } catch {}
    status('Сохранение не удалось. Попробуйте ещё раз.')
    return false
  }

  async function save() {
    if (!ready) return false
    studio.finish()
    const icon = icons.find(item => item.key === key)
    if (!icon) return false
    const name = nameInput.value.trim() || savedName
    const version = generation, ticket = ++saveTicket, revision = doc.revision
    nameInput.value = name
    workshop.icons[key] = {...icon, label: name, labelRu: name, type: 'svg', composed: true,
      src: canvas.toDataURL('image/png'), sprite: undefined, layerDocument: doc.serialize()}
    if (!await write()) return false
    if (ticket === saveTicket && version === generation) {
      savedName = name
      doc.markSaved(revision)
      refresh()
    }
    return true
  }

  async function leave() {
    studio.finish()
    if (!ready || (!doc.dirty && nameInput.value === savedName)) return true
    const choice = await ask('Сохранить изменения в иконке?', [
      ['save', 'Сохранить'], ['discard', 'Не сохранять'], ['cancel', 'Отмена'],
    ])
    return choice === 'save' ? save() : choice === 'discard'
  }

  function selectRows() {
    for (const row of grid.children) {
      row.setAttribute('aria-pressed', String(row.dataset.iconKey === key))
      row.classList.toggle('multi-selected', selection.has(row.dataset.iconKey))
    }
    updateState(doc)
  }

  async function open(icon) {
    const version = ++generation
    studio.resetTools()
    setReady(false)
    doc.reset()
    key = icon?.key || ''
    savedName = nameInput.value = icon?.label || ''
    selection.clear()
    anchor = key
    selectRows()
    status('')
    if (!icon) return
    try {
      if (icon.layerDocument) {
        await doc.load(icon.layerDocument)
      } else if (icon.src) {
        const image = new Image()
        image.src = resolveAsset(icon.src)
        await image.decode()
        if (version !== generation) return
        doc.reset(image)
      } else if (icon.sprite) {
        const sprite = getSprite()
        if (!sprite) throw new Error()
        await sprite.decode()
        if (version !== generation) return
        const surface = document.createElement('canvas')
        surface.width = surface.height = 32
        const {x, y, w, h} = icon.sprite
        surface.getContext('2d').drawImage(sprite, x, y, w, h, 0, 0, 32, 32)
        doc.reset(surface)
      }
      if (version === generation) setReady(true)
    } catch {
      if (version === generation) status('Не удалось открыть изображение. Выберите иконку ещё раз.')
    }
  }

  function closeSetList() {
    setList.hidden = true
    setButton.setAttribute('aria-expanded', 'false')
  }

  function showLibrary(show) {
    dialog.classList.toggle('library-open', show)
    $('[data-library]').setAttribute('aria-expanded', String(show))
    if (!show) closeSetList()
  }

  async function chooseSet(id) {
    closeSetList()
    if (set !== id && !await leave()) return
    if (set === id) return
    set = id
    search.value = ''
    refresh()
    void open(icons.find(icon => !id || (icon.source || 'atlas') === id))
  }

  function regroupGallery() {
    if (workshop.iconOrder?.all) {
      const sets = getSets()
      const rank = new Map(sets.map(([id], i)=>[id,i]))
      const position = icon => rank.get(icon.source || 'atlas') ?? Infinity
      workshop.iconOrder.all = sortedIcons(icons, workshop, sets)
        .sort((a,b)=>position(a)-position(b)).map(icon=>icon.key)
    }
    renderGallery()
  }

  function reorderSet(id, before, after = false) {
    const order = getSets().map(([key]) => key).filter(key => key !== id)
    order.splice(order.indexOf(before) + Number(after), 0, id)
    workshop.setOrder = order
    regroupGallery()
    void write()
    renderSets()
  }

  function renderSets() {
    const sets = getSets()
    setButton.textContent = sets.find(([id]) => id === set)?.[1] || 'Все наборы'
    setList.replaceChildren()
    for (const [id, name] of [['', 'Все наборы'], ...sets]) {
      const row = document.createElement('div')
      row.className = 'work-set-row'
      row.dataset.setId = id
      const choose = document.createElement('button')
      choose.type = 'button'
      choose.textContent = name
      choose.onclick = () => void chooseSet(id)
      row.append(choose)
      if (id) {
        row.insertAdjacentHTML('beforeend', button('rename', 'Переименовать набор', 'rename') +
          button('remove', 'Удалить набор', 'remove') + button('grip', 'Переставить набор', 'grip'))
        row.querySelector('[data-rename]').onclick = () => editText('Название набора', name, value => {
          ;(workshop.setNames ||= {})[id] = value
          void write()
          renderSets()
        })
        row.querySelector('[data-remove]').onclick = async () => {
          if (await ask('Удалить набор «' + name + '» вместе с его иконками?', [['cancel', 'Отмена'], ['remove', 'Удалить набор']]) !== 'remove') return
          const removed = icons.filter(item => (item.source || 'atlas') === id).map(item => item.key)
          workshop.hidden = [...new Set([...workshop.hidden, ...removed])]
          ;(workshop.deletedSets ||= []).push(id)
          if (set === id) set = ''
          if (removed.includes(key)) void open(null)
          closeSetList()
          refresh()
          void write()
        }
        const grip = row.querySelector('[data-grip]')
        grip.draggable = true
        grip.ondragstart = e => {
          dragging = {set:id, preview:orderPreview(setList, [row])}
          e.dataTransfer.setData('text/plain', id)
        }
        grip.ondragend = () => { dragging?.preview.finish(); dragging = null }
        grip.onkeydown = e => {
          if (!['ArrowUp', 'ArrowDown'].includes(e.key)) return
          e.preventDefault()
          const delta = e.key === 'ArrowUp' ? -1 : 1
          const next = sets[sets.findIndex(([key]) => key === id) + delta]
          if (next) reorderSet(id, next[0], delta > 0)
        }
        row.ondragover = e => {
          if (!dragging?.set) return
          e.preventDefault()
          dragging.preview.move(row, e.clientY > row.getBoundingClientRect().top + row.offsetHeight / 2)
        }
        row.ondrop = e => {
          if (!dragging?.set) return
          e.preventDefault()
          workshop.setOrder = dragging.preview.finish().map(item => item.dataset.setId).filter(Boolean)
          regroupGallery()
          dragging = null
          renderSets()
          void write()
        }
      }
      setList.append(row)
    }
  }

  setButton.onclick = () => {
    setList.hidden = !setList.hidden
    setButton.setAttribute('aria-expanded', String(!setList.hidden))
  }
  dialog.addEventListener('pointerdown', e => { if (!e.target.closest('.work-set-box')) closeSetList() })

  function orderedIcons() {
    return sortedIcons(icons, workshop, getSets(), set)

  }

  function renderGallery() {
    const term = search.value.trim().toLowerCase()
    const visible = orderedIcons().filter(item => !term || item.label.toLowerCase().includes(term) || item.key.toLowerCase().includes(term))
    const rows = document.createDocumentFragment()
    for (const icon of visible) {
      const row = document.createElement('button')
      row.type = 'button'
      row.title = icon.label
      row.setAttribute('aria-label', icon.label)
      row.dataset.iconKey = icon.key
      row.draggable = true
      row.append(swatch(icon, 26, true))
      rows.append(row)
    }
    grid.replaceChildren(rows)
    $('.work-empty').hidden = Boolean(visible.length)
    $('.work-empty').textContent = term ? 'Иконки не найдены' : 'Пустой набор'
    $('[data-count]').textContent = visible.length
    selectRows()
  }

  function refresh() {
    icons = getIcons()
    renderSets()
    renderGallery()
  }

  grid.onclick = async e => {
    const row = e.target.closest('[data-icon-key]')
    if (!row) return
    const id = row.dataset.iconKey
    if (e.shiftKey) {
      const keys = [...grid.children].map(row => row.dataset.iconKey)
      const start = keys.indexOf(anchor), end = keys.indexOf(id)
      selection = new Set(start < 0 ? [id] : keys.slice(Math.min(start, end), Math.max(start, end) + 1))
    } else if (e.ctrlKey || e.metaKey) {
      selection.has(id) ? selection.delete(id) : selection.add(id)
      anchor = id
    } else {
      if ((key !== id || !ready) && await leave()) {
        void open(icons.find(icon => icon.key === id))
        showLibrary(false)
      } else if (key === id) {
        selection.clear()
        showLibrary(false)
      }
    }
    selectRows()
  }

  function stopScroll() {
    cancelAnimationFrame(dragFrame)
    scrollDirection = 0
  }
  gallery.ondragover = e => {
    if (!dragging?.keys) return
    e.preventDefault()
    const target = e.target.closest('[data-icon-key]')
    if (target) dragging.preview.move(target, e.clientX > target.getBoundingClientRect().left + target.offsetWidth / 2)
    else if (e.clientY >= grid.getBoundingClientRect().bottom) dragging.preview.move(null)
    const bounds = gallery.getBoundingClientRect()
    const direction = e.clientY < bounds.top + 32 ? -1 : e.clientY > bounds.bottom - 32 ? 1 : 0
    if (direction === scrollDirection) return
    stopScroll()
    scrollDirection = direction
    function scroll() {
      gallery.scrollTop += 7 * scrollDirection
      dragFrame = requestAnimationFrame(scroll)
    }
    if (direction) scroll()
  }
  gallery.ondragleave = e => { if (!gallery.contains(e.relatedTarget)) stopScroll() }
  grid.ondragstart = e => {
    const id = e.target.closest('[data-icon-key]')?.dataset.iconKey
    if (!id) return
    if (!selection.has(id)) selection = new Set([id])
    const moving = [...grid.children].filter(row => selection.has(row.dataset.iconKey))
    dragging = {keys: moving.map(row => row.dataset.iconKey), preview:orderPreview(grid, moving)}
    e.dataTransfer.setData('text/plain', id)
    e.dataTransfer.effectAllowed = 'move'
    selectRows()
  }
  gallery.ondrop = e => {
    if (!dragging?.keys) return
    e.preventDefault()
    stopScroll()
    const visible = dragging.preview.finish().map(row => row.dataset.iconKey)
    const shown = new Set(visible)
    let i = 0
    const order = orderedIcons().map(item => shown.has(item.key) ? visible[i++] : item.key)
    ;(workshop.iconOrder ||= {})[set || 'all'] = order
    if (!set) {
      const positions = new Map(order.map((key,i)=>[key,i]))
      for (const [id] of getSets()) {
        workshop.iconOrder[id] = icons.filter(icon => (icon.source || 'atlas') === id)
          .sort((a,b)=>positions.get(a.key)-positions.get(b.key)).map(icon=>icon.key)
      }
    }
    dragging = null
    const scroll = gallery.scrollTop
    renderGallery()
    gallery.scrollTop = scroll
    void write()
  }
  grid.ondragend = () => { dragging?.preview.finish(); dragging = null; stopScroll() }
  search.oninput = renderGallery

  function createIcon(name, image, duplicate) {
    let source = duplicate ? (duplicate.source || 'atlas') : set
    if (!source) {
      source = getSets().find(([id]) => workshop.groups.includes(id))?.[0]
      if (!source) {
        source = 'set:' + crypto.randomUUID()
        workshop.groups.push(source)
        ;(workshop.setNames ||= {})[source] = 'Мои иконки'
      }
    }
    studio.resetTools()
    if (duplicate) doc.startCopy()
    else doc.reset(image)
    const id = 'user:' + crypto.randomUUID()
    workshop.icons[id] = {...duplicate, key: id, label: name, labelRu: name, source, type: 'svg',
      composed: true, sprite: undefined, src: canvas.toDataURL('image/png'), layerDocument: doc.serialize()}
    set = source
    key = anchor = id
    selection.clear()
    savedName = nameInput.value = name
    search.value = ''
    generation++
    setReady(true)
    refresh()
    grid.querySelector('[aria-pressed="true"]')?.scrollIntoView({block: 'nearest'})
    showLibrary(false)
    status('')
    return write()
  }

  $('[data-new]').onclick = async () => {
    if (await leave()) createIcon('Новая иконка')
  }
  $('[data-duplicate]').onclick = async () => {
    if (!ready) return
    const original = icons.find(item => item.key === key)
    if (!await leave()) return
    const base = (nameInput.value.trim() || original.label) + ' — копия'
    let name = base, n = 2
    while (icons.some(icon => icon.label === name)) name = base + ' ' + n++
    createIcon(name, null, original)
  }
  $('[data-group]').onclick = () => editText('Название нового набора', 'Новый набор', name => {
    const id = 'set:' + crypto.randomUUID()
    workshop.groups.push(id)
    ;(workshop.setNames ||= {})[id] = name
    void write()
    renderSets()
    void chooseSet(id)
  })

  $('[data-move]').onclick = () => {
    const keys = selection.size ? [...selection] : [key]
    const move = document.createElement('dialog')
    move.className = 'work-prompt'
    move.innerHTML = '<form class="text-edit-form"><label>Переместить в набор<select></select></label><div class="work-tools"><button type="button">Отмена</button><button>Переместить</button></div></form>'
    const select = move.querySelector('select')
    for (const [id, name] of getSets()) select.add(new Option(name, id))
    select.value = set || icons.find(item => item.key === keys[0])?.source || 'atlas'
    move.querySelector('button').onclick = () => move.close()
    move.querySelector('form').onsubmit = e => {
      e.preventDefault()
      for (const item of icons.filter(item => keys.includes(item.key))) workshop.icons[item.key] = {...item, source: select.value}
      if (keys.includes(key)) set = select.value
      selection.clear()
      search.value = ''
      refresh()
      void write()
      move.close()
    }
    move.onclose = () => move.remove()
    document.body.append(move)
    move.showModal()
  }

  $('[data-delete]').onclick = async () => {
    if (!key || await ask('Удалить иконку «' + savedName + '» из библиотеки?', [['cancel', 'Отмена'], ['delete', 'Удалить']]) !== 'delete') return
    workshop.hidden.push(key)
    refresh()
    void open(orderedIcons()[0])
    void write()
  }

  async function importImage(asLayer, pasted) {
    if (asLayer && !ready) return
    const version = generation
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/png,image/webp,image/jpeg,image/gif,image/bmp,image/x-icon'
    input.onchange = async () => {
      const file = pasted || input.files?.[0]
      if (!file) return
      const url = URL.createObjectURL(file)
      try {
        const image = new Image()
        image.src = url
        await image.decode()
        if (!dialog.open || version !== generation) return
        const source = await cropImage(image, asLayer)
        if (!source || !dialog.open || version !== generation) return
        const name = file.name.replace(/\.[^.]+$/, '') || 'Изображение'
        if (asLayer) { studio.resetTools(); doc.add(name, source) }
        else if (await leave()) createIcon(name, source)
      } catch { status('Не удалось прочитать файл изображения.') }
      finally { URL.revokeObjectURL(url) }
    }
    if (pasted) await input.onchange()
    else input.click()
  }
  $('[data-resources]').onclick = () => {
    closeSetList()
    const sets = getSets()
    openMediaLibrary({
      sets, current:set || sets.find(([id])=>workshop.groups.includes(id))?.[0],
      resolveAsset, cropImage,
      async accept(name,source,destination) {
        if (!dialog.open || !await leave()) return false
        set = destination
        await createIcon(name,source)
        // Keep the new icon editable if storage was full; write() reports the error.
        return true
      },
    })
  }
  $('[data-upload]').onclick = () => void importImage(false)
  host.addEventListener('importlayer', event => void importImage(true,event.detail))
  $('[data-export]').onclick = () => {
    if (!ready) return
    studio.finish()
    const link = document.createElement('a')
    link.download = (nameInput.value.trim() || 'Иконка') + '.png'
    link.href = canvas.toDataURL('image/png')
    link.click()
  }
  nameInput.oninput = () => updateState(doc)
  nameInput.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); void save() } }
  $('[data-save]').onclick = () => void save()
  $('[data-library]').onclick = () => showLibrary(!dialog.classList.contains('library-open'))
  const close = async () => { if (await leave()) dialog.close() }
  $('[data-close]').onclick = close
  dialog.oncancel = e => {
    e.preventDefault()
    if (!setList.hidden) closeSetList()
    else if (dialog.classList.contains('library-open')) showLibrary(false)
    else void close()
  }
  dialog.onkeydown = e => {
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') { e.preventDefault(); void save() }
  }
  dialog.onclose = () => {
    generation++
    clearTimeout(statusTimer)
    stopScroll()
    studio.destroy()
    dialog.remove()
  }

  const initial = icons.find(item => item.key === initialKey) || icons[0]
  set = initial ? initial.source || 'atlas' : ''
  refresh()
  dialog.showModal()
  void open(initial)
  grid.querySelector('[aria-pressed="true"]')?.scrollIntoView({block: 'nearest'})
}

// A set owns its internal order. An explicit mixed gallery keeps its slots.
export function sortedIcons(icons, workshop, sets, set = '') {
  const orders = workshop.iconOrder || {}
  const rank = ids => new Map((ids || []).map((id,i)=>[id,i]))
  const all = rank(orders.all)
  const source = icon => icon.source || 'atlas'
  const compare = map => (a,b) => (map.get(a.key) ?? Infinity) - (map.get(b.key) ?? Infinity)
  const groups = new Map(sets.map(([id])=>[id,[]]))
  const list = icons.filter(icon => !set || source(icon) === set).sort(compare(all))
  for (const icon of list) {
    const id = source(icon)
    if (!groups.has(id)) groups.set(id, [])
    groups.get(id).push(icon)
  }
  for (const [id, members] of groups) members.sort(compare(rank(orders[id])))
  if (set || !all.size) return [...groups.values()].flat()
  const offsets = new Map()
  return list.map(icon => {
    const id = source(icon), index = offsets.get(id) || 0
    offsets.set(id, index+1)
    return groups.get(id)[index]
  })
}
