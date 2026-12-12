import { floodMask } from './icon-flood.js'

// The document and clipboard use the same pixel coordinates as the exported icon.
// A mask has one byte per pixel. A null selection means the entire layer is editable.
function maskBounds(mask, width, height) {
  if (!mask) return { x: 0, y: 0, w: width, h: height }
  let left = width, top = height, right = -1, bottom = -1
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!mask[y * width + x]) continue
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y)
    }
  }
  return { x: left, y: top, w: right - left + 1, h: bottom - top + 1 }
}

function eachPixel(bounds, callback) {
  for (let y = bounds.y; y < bounds.y + bounds.h; y++) {
    for (let x = bounds.x; x < bounds.x + bounds.w; x++) callback(x, y)
  }
}

function lineBetween(start, end, stamp) {
  let { x, y } = start
  const dx = Math.abs(end.x - x), stepX = x < end.x ? 1 : -1
  const dy = -Math.abs(end.y - y), stepY = y < end.y ? 1 : -1
  let error = dx + dy
  while (true) {
    stamp(x, y)
    if (x === end.x && y === end.y) break
    const step = 2 * error
    if (step >= dy) { error += dy; x += stepX }
    if (step <= dx) { error += dx; y += stepY }
  }
}

function sourceOver(target, to, source, from) {
  const alpha = source[from + 3] / 255
  if (!alpha) return
  if (alpha === 1 || !target[to + 3]) {
    target.set(source.subarray(from, from + 4), to)
    return
  }
  const remaining = target[to + 3] / 255 * (1 - alpha)
  const total = alpha + remaining
  for (let channel = 0; channel < 3; channel++) {
    target[to + channel] = (source[from + channel] * alpha + target[to + channel] * remaining) / total
  }
  target[to + 3] = total * 255
}

// Match the Color blend mode: keep luminosity and reduce chroma only at gamut limits.
function recolor(pixels, mask, color, modes = {all: true}) {
  const luminosity = (rgb, i) => 0.3 * rgb[i] + 0.59 * rgb[i + 1] + 0.11 * rgb[i + 2]
  const target = luminosity(color, 0)
  const offsets = color.slice(0, 3).map(channel => channel - target)
  const low = Math.min(...offsets), high = Math.max(...offsets)
  for (let i = 0; i < pixels.length; i += 4) {
    if (!pixels[i + 3] || (mask && !mask[i / 4])) continue
    // Classify the original RGB independently of alpha, including antialiased edges.
    const min = Math.min(pixels[i], pixels[i + 1], pixels[i + 2])
    const max = Math.max(pixels[i], pixels[i + 1], pixels[i + 2])
    const neutral = max - min <= 16
    if (neutral && ((modes.white && min >= 224) || (modes.black && max <= 31))) {
      for (let c = 0; c < 3; c++) pixels[i + c] = color[c]
      continue
    }
    if (!modes.all) continue
    const light = luminosity(pixels, i)
    let scale = 1
    if (light + low < 0) scale = light / -low
    if (light + high > 255) scale = Math.min(scale, (255 - light) / high)
    for (let c = 0; c < 3; c++) pixels[i + c] = light + offsets[c] * scale
  }
}

function strokeLayer(source, output, color, radius) {
  const {width, height, data} = source
  const offsets = []
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (dx * dx + dy * dy <= (radius + 0.5) ** 2) offsets.push([dx, dy])
    }
  }
  // Dilate the original alpha mask once, keeping the original image above the outline.
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      const alpha = data[i + 3]
      if (alpha === 255) continue
      let coverage = alpha
      for (const [dx, dy] of offsets) {
        const u = x + dx, v = y + dy
        if (u < 0 || u >= width || v < 0 || v >= height) continue
        coverage = Math.max(coverage, data[(v * width + u) * 4 + 3])
        if (coverage === 255) break
      }
      if (coverage === alpha) continue
      for (let c = 0; c < 3; c++) {
        output.data[i + c] = (alpha * data[i + c] + (coverage - alpha) * color[c]) / coverage
      }
      output.data[i + 3] = coverage
    }
  }
}

function dragBounds(start, end) {
  return {
    x: Math.min(start.x, end.x), y: Math.min(start.y, end.y),
    w: Math.abs(start.x - end.x) + 1, h: Math.abs(start.y - end.y) + 1,
  }
}

function constrainedEnd(start, end, tool) {
  const dx = end.x - start.x, dy = end.y - start.y
  const distance = Math.max(Math.abs(dx), Math.abs(dy))
  if (tool === 'line' || tool === 'move') {
    const step = tool === 'line' ? Math.PI / 4 : Math.PI / 2
    const angle = Math.round(Math.atan2(dy, dx) / step) * step
    const cos = Math.cos(angle), sin = Math.sin(angle)
    const scale = distance / Math.max(Math.abs(cos), Math.abs(sin))
    return { x: start.x + Math.round(cos * scale), y: start.y + Math.round(sin * scale) }
  }
  return { x: start.x + (dx < 0 ? -distance : distance), y: start.y + (dy < 0 ? -distance : distance) }
}

export function createPaintTools({
  canvas, overlay, getContext, canEdit, beforeEdit, render, getOptions, onSelectionChange, onSample,
}) {
  const width = canvas.width, height = canvas.height, area = width * height
  const outline = overlay.getContext('2d')
  const scale = 12
  overlay.width = width * scale
  overlay.height = height * scale
  let tool = 'paint', selection = null, clipboard = null, gesture = null
  const inside = (x, y) => x >= 0 && x < width && y >= 0 && y < height
  const read = ctx => ctx.getImageData(0, 0, width, height)
  const notify = () => onSelectionChange?.(Boolean(selection), Boolean(clipboard))

  function drawOutline() {
    outline.clearRect(0, 0, overlay.width, overlay.height)
    if (!selection) return
    outline.beginPath()
    const edge = (x1, y1, x2, y2) => {
      outline.moveTo(x1 * scale, y1 * scale)
      outline.lineTo(x2 * scale, y2 * scale)
    }
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x
        if (!selection[i]) continue
        if (!x || !selection[i - 1]) edge(x, y, x, y + 1)
        if (x === width - 1 || !selection[i + 1]) edge(x + 1, y, x + 1, y + 1)
        if (!y || !selection[i - width]) edge(x, y, x + 1, y)
        if (y === height - 1 || !selection[i + width]) edge(x, y + 1, x + 1, y + 1)
      }
    }
    outline.lineWidth = 2
    outline.setLineDash([])
    outline.strokeStyle = '#151820'
    outline.stroke()
    outline.setLineDash([4, 4])
    outline.strokeStyle = '#ffffff'
    outline.stroke()
  }

  function setSelection(mask) {
    selection = mask?.some(Boolean) ? mask : null
    drawOutline()
    notify()
  }

  function combineSelection(previous, region, mode) {
    if (mode === 'replace') return region
    const result = new Uint8Array(previous || area)
    for (let i = 0; i < area; i++) {
      if (region[i]) result[i] = mode === 'add' ? 1 : 0
    }
    return result
  }

  function position(event) {
    const rect = canvas.getBoundingClientRect()
    // Keep captured pointers outside the surface outside the bitmap.
    return {
      x: Math.max(-width, Math.min(2 * width, Math.floor((event.clientX - rect.left) * width / rect.width))),
      y: Math.max(-height, Math.min(2 * height, Math.floor((event.clientY - rect.top) * height / rect.height))),
    }
  }

  function options() {
    const { color, size, tolerance, filled } = getOptions()
    const rgb = Number.parseInt(/^#[\da-f]{6}$/i.test(color) ? color.slice(1) : 'ffffff', 16)
    return {
      rgba: [rgb >> 16, (rgb >> 8) & 255, rgb & 255, 255],
      size: Math.min(Math.max(width, height), Math.max(1, Math.round(Number(size)) || 1)),
      tolerance: Math.max(0, Math.min(255, Number(tolerance) || 0)),
      filled: Boolean(filled),
    }
  }

  function extract(image, mask) {
    const bounds = maskBounds(mask, width, height)
    const data = new Uint8ClampedArray(bounds.w * bounds.h * 4)
    const footprint = new Uint8Array(bounds.w * bounds.h)
    eachPixel(bounds, (x, y) => {
      const source = y * width + x
      if (mask && !mask[source]) return
      const index = (y - bounds.y) * bounds.w + x - bounds.x
      data.set(image.data.subarray(source * 4, source * 4 + 4), index * 4)
      footprint[index] = 1
    })
    return { ...bounds, data, footprint }
  }

  function clearMasked(image, mask) {
    if (!mask) return image.data.fill(0)
    for (let i = 0; i < area; i++) {
      if (mask[i]) image.data.fill(0, i * 4, i * 4 + 4)
    }
  }

  function place(image, part, destination) {
    const footprint = new Uint8Array(area)
    for (let y = 0; y < part.h; y++) {
      for (let x = 0; x < part.w; x++) {
        const from = y * part.w + x
        if (!part.footprint[from]) continue
        const [dx, dy] = destination(x, y)
        if (!inside(dx, dy)) continue
        const to = dy * width + dx
        sourceOver(image.data, to * 4, part.data, from * 4)
        footprint[to] = 1
      }
    }
    return footprint
  }

  function drawSegment(g, start, end) {
    const offset = Math.floor((g.options.size - 1) / 2)
    lineBetween(start, end, (cx, cy) => {
      eachPixel({ x: cx - offset, y: cy - offset, w: g.options.size, h: g.options.size }, (x, y) => {
        if (inside(x, y)) writeColor(g, x, y)
      })
    })
  }

  function writeColor(g, x, y) {
    const id = y * width + x
    if (g.mask && !g.mask[id]) return
    if (g.tool === 'erase') g.output.data.fill(0, id * 4, id * 4 + 4)
    else g.output.data.set(g.options.rgba, id * 4)
  }

  function drawShape(g, end) {
    const bounds = dragBounds(g.start, end)
    const rx = bounds.w / 2, ry = bounds.h / 2
    const innerX = rx - g.options.size, innerY = ry - g.options.size
    const ellipse = (dx, dy, a, b) => a > 0 && b > 0 && (dx / a) ** 2 + (dy / b) ** 2 <= 1
    eachPixel(bounds, (x, y) => {
      if (!inside(x, y)) return
      const dx = Math.abs(x - bounds.x + 0.5 - rx), dy = Math.abs(y - bounds.y + 0.5 - ry)
      if (g.tool === 'ellipse') {
        if (!ellipse(dx, dy, rx, ry) || (!g.options.filled && ellipse(dx, dy, innerX, innerY))) return
      } else if (!g.options.filled && dx < innerX && dy < innerY) return
      writeColor(g, x, y)
    })
  }

  function preview(event) {
    const g = gesture
    if (!g || g.pointerId !== event.pointerId) return
    let end = position(event)
    if (event.shiftKey && ['line', 'move', 'rect', 'ellipse'].includes(g.tool)) {
      end = constrainedEnd(g.start, end, g.tool)
    }
    if (g.last && g.last.x === end.x && g.last.y === end.y) return
    if (g.tool === 'select') {
      if (g.mode === 'replace' && g.mask && !g.mask[g.start.y * width + g.start.x] &&
          end.x === g.start.x && end.y === g.start.y) {
        setSelection(null)
        g.last = end
        return
      }
      const region = new Uint8Array(area)
      eachPixel(dragBounds(g.start, end), (x, y) => {
        if (inside(x, y)) region[y * width + x] = 1
      })
      setSelection(combineSelection(g.mask, region, g.mode))
    } else {
      if (g.tool === 'paint' || g.tool === 'erase') {
        drawSegment(g, g.last || g.start, end)
      } else {
        g.output.data.set(g.original.data)
        if (g.tool === 'move') {
          clearMasked(g.output, g.mask)
          const moved = place(g.output, g.part, (x, y) => [
            g.part.x + x + end.x - g.start.x, g.part.y + y + end.y - g.start.y,
          ])
          if (g.mask) setSelection(moved)
        } else if (g.tool === 'line') drawSegment(g, g.start, end)
        else drawShape(g, end)
      }
      g.ctx.putImageData(g.output, 0, 0)
      render()
    }
    g.last = end
  }

  function commit(ctx, original, output) {
    if (original.data.every((value, i) => value === output.data[i])) return
    beforeEdit()
    ctx.putImageData(output, 0, 0)
    render()
  }

  function finish(accept = true) {
    const g = gesture
    if (!g) return
    gesture = null
    if (canvas.hasPointerCapture(g.pointerId)) canvas.releasePointerCapture(g.pointerId)
    if (g.tool !== 'select') {
      // History observes the document before the stroke, including after any number of live previews.
      g.ctx.putImageData(g.original, 0, 0)
      if (accept) commit(g.ctx, g.original, g.output)
      else render()
    }
    if (!accept && (g.tool === 'move' || g.tool === 'select')) setSelection(g.mask)
  }

  function pointerDown(event) {
    if (event.button !== 0 || gesture) return
    const ctx = getContext()
    const start = position(event)
    if (!ctx || !inside(start.x, start.y)) return
    if (!canEdit() && !['sample', 'select', 'wand'].includes(tool)) return
    event.preventDefault()
    canvas.focus({ preventScroll: true })
    if (tool === 'sample') {
      const pixel = canvas.getContext('2d').getImageData(start.x, start.y, 1, 1).data
      const hex = [...pixel.subarray(0, 3)].map(v => v.toString(16).padStart(2, '0')).join('')
      onSample?.('#' + hex)
      return
    }
    const original = read(ctx)
    const settings = options()
    const mode = event.altKey ? 'subtract' : event.shiftKey || event.ctrlKey || event.metaKey ? 'add' : 'replace'
    if (tool === 'wand' || tool === 'fill') {
      const allowed = tool === 'fill' ? selection : null
      const region = floodMask(original.data, width, height, start.x, start.y, settings.tolerance, allowed)
      if (tool === 'wand') setSelection(combineSelection(selection, region, mode))
      else {
        const output = read(ctx)
        for (let i = 0; i < area; i++) if (region[i]) output.data.set(settings.rgba, i * 4)
        commit(ctx, original, output)
      }
      return
    }
    gesture = {
      ctx, tool, start, original, mode, mask: selection, options: settings, pointerId: event.pointerId,
      output: read(ctx), part: tool === 'move' ? extract(original, selection) : null, last: null,
    }
    canvas.setPointerCapture(event.pointerId)
    preview(event)
  }

  function transform(id, output, part) {
    clearMasked(output, selection)
    const rotate = id.startsWith('rotate')
    const centerOffset = rotate ? Math.floor(part.w / 2) - Math.floor(part.h / 2) : 0
    const left = part.x + centerOffset, top = part.y - centerOffset
    const positions = {
      'flip-x': (x, y) => [left + part.w - 1 - x, top + y],
      'flip-y': (x, y) => [left + x, top + part.h - 1 - y],
      'rotate-left': (x, y) => [left + y, top + part.w - 1 - x],
      'rotate-right': (x, y) => [left + part.h - 1 - y, top + x],
    }
    return place(output, part, positions[id])
  }

  function canScale() {
    return canEdit() && read(getContext()).data.some((v, i) =>
      i % 4 === 3 && v && (!selection || selection[Math.floor(i / 4)]))
  }

  function beginScale() {
    finish()
    if (!canScale()) return null
    const ctx = getContext()
    const original = read(ctx)
    const mask = selection || Uint8Array.from({length: area}, (_, i) => Number(original.data[i * 4 + 3] > 0))
    const part = extract(original, mask)
    const output = read(ctx)
    const scaledMask = new Uint8Array(area)
    // Sample from the initial pixels on every preview, preserving sharp pixel edges.
    function resize(w, h, cx, cy, degrees) {
      output.data.set(original.data)
      clearMasked(output, mask)
      scaledMask.fill(0)
      let visible = false
      const radians = degrees * Math.PI / 180
      const cos = Math.cos(radians), sin = Math.sin(radians)
      const halfX = (Math.abs(cos) * w + Math.abs(sin) * h) / 2
      const halfY = (Math.abs(sin) * w + Math.abs(cos) * h) / 2
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const dx = x + 0.5 - cx, dy = y + 0.5 - cy
          const sx = Math.floor(((dx * cos + dy * sin) / w + 0.5) * part.w + 1e-9)
          const sy = Math.floor(((dy * cos - dx * sin) / h + 0.5) * part.h + 1e-9)
          if (sx < 0 || sx >= part.w || sy < 0 || sy >= part.h) continue
          const from = sy * part.w + sx
          if (!part.footprint[from]) continue
          const to = y * width + x
          if (part.data[from * 4 + 3]) visible = true
          sourceOver(output.data, to * 4, part.data, from * 4)
          scaledMask[to] = 1
        }
      }
      const clipped = halfX > Math.min(cx, width - cx) + 1e-8 || halfY > Math.min(cy, height - cy) + 1e-8
      return {output, visible, clipped}
    }
    return {
      width: part.w, height: part.h, x: part.x, y: part.y, resize,
      apply() {
        commit(ctx, original, output)
        if (selection) setSelection(scaledMask)
      },
    }
  }

  function command(id, radius = 1) {
    finish()
    const ctx = getContext()
    if (!ctx) return false
    if (id === 'select-all' || id === 'deselect') {
      setSelection(id === 'select-all' ? new Uint8Array(area).fill(1) : null)
      return true
    }
    if (id !== 'copy' && !canEdit()) return false
    const original = read(ctx)
    if (id === 'copy' || id === 'cut') {
      clipboard = extract(original, selection)
      const mark = event => {
        event.preventDefault()
        const copy = document.createElement('canvas')
        copy.width = clipboard.w
        copy.height = clipboard.h
        copy.getContext('2d').putImageData(new ImageData(clipboard.data,copy.width,copy.height),0,0)
        event.clipboardData.setData('text/html','<img src="' + copy.toDataURL() + '">')
        event.clipboardData.setData('application/x-atlas-pixels','1')
      }
      document.addEventListener('copy',mark,{once:true})
      try { document.execCommand('copy') }
      finally { document.removeEventListener('copy',mark) }
      notify()
      if (id === 'copy') return true
    }
    const output = read(ctx)
    let nextSelection = selection
    switch (id) {
      case 'smart-fill':
        recolor(output.data, selection, options().rgba, getOptions().fillModes)
        break
      case 'outline':
        strokeLayer(original, output, options().rgba, radius)
        break
      case 'cut':
      case 'delete':
        clearMasked(output, selection)
        break
      case 'paste': {
        if (!clipboard) return false
        const origin = selection ? maskBounds(selection, width, height) : clipboard
        nextSelection = place(output, clipboard, (x, y) => [origin.x + x, origin.y + y])
        break
      }
      case 'flip-x':
      case 'flip-y':
      case 'rotate-left':
      case 'rotate-right': {
        const transformed = transform(id, output, extract(original, selection))
        if (selection) nextSelection = transformed
        break
      }
      default: return false
    }
    commit(ctx, original, output)
    if (nextSelection !== selection) setSelection(nextSelection)
    return true
  }

  canvas.addEventListener('pointerdown', pointerDown)
  canvas.addEventListener('pointermove', preview)
  canvas.addEventListener('pointerup', event => {
    if (gesture?.pointerId !== event.pointerId) return
    preview(event)
    finish()
  })
  const cancelPointer = event => {
    if (gesture?.pointerId === event.pointerId) finish(false)
  }
  canvas.addEventListener('pointercancel', cancelPointer)
  canvas.addEventListener('lostpointercapture', cancelPointer)
  return {
    setTool(id) { finish(); tool = id },
    command, beginScale, canScale,
    reset() { finish(false); setSelection(null) },
    cancel() { finish(false) },
    finish,
    hasSelection: () => Boolean(selection),
    hasClipboard: () => Boolean(clipboard),
  }
}
