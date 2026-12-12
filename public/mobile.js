export function mobileMap(canvas, {origin, move, pan, zoom, tapMap, updateSidebar}) {
  let drag
  const touches = new Map()
  let pinch, edgeStart
  function fingerPair() {
    const [a,b] = touches.values()
    return {x:(a.x+b.x)/2, y:(a.y+b.y)/2, distance:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))}
  }
  canvas.onpointerdown = event => {
    if (event.button !== 0 || touches.size >= 2) return
    const id = event.pointerId
    canvas.setPointerCapture(id)
    touches.set(id,{x:event.clientX,y:event.clientY})
    if (touches.size === 2) {
      pinch = fingerPair()
      drag = undefined
      return
    }
    drag = {id,x:event.clientX,y:event.clientY,...origin(),moved:false}
  }
  canvas.onpointermove = event => {
    if (!touches.has(event.pointerId)) return
    touches.set(event.pointerId,{x:event.clientX,y:event.clientY})
    if (pinch) {
      const next = fingerPair()
      pan(next.x - pinch.x, next.y - pinch.y)

      zoom(next.distance / pinch.distance, next.x, next.y)
      pinch = next
      return
    }
    if (!drag) return
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y
    if (!drag.moved && Math.hypot(dx,dy)<7) return
    drag.moved = true
    if (drag.x < 30 && dx > 72 && Math.abs(dy)<40) {
      move(drag.left, drag.top)
      drag = undefined
      updateSidebar(false)
    } else {
      move(drag.left + dx, drag.top + dy)
    }

  }
  function endTouch(event) {
    if (!touches.delete(event.pointerId)) return
    const tap = drag && !drag.moved && event.type === 'pointerup'
    drag = pinch = undefined
    if (touches.size) {
      const [[id,p]] = touches
      drag = {id,...p,...origin(),moved:true}
    } else if (tap) {
      tapMap(event.offsetX,event.offsetY)

    }
  }
  canvas.onpointerup = canvas.onpointercancel = canvas.onlostpointercapture = endTouch
  const drawer = document.getElementById('atlas-sidebar')
  drawer.addEventListener('touchstart', event => {
    edgeStart = event.touches.length === 1 && !event.target.closest('input,textarea,select,[draggable=true]') ? event.touches[0] : null
  }, {passive:true})
  drawer.addEventListener('touchend', event => {
    if (!edgeStart) return
    const end = event.changedTouches[0]
    if (edgeStart.clientX - end.clientX > 80 && Math.abs(edgeStart.clientY-end.clientY)<45) updateSidebar(true)
    edgeStart = null
  }, {passive:true})
  enableTouchSorting()
}

// Reuse the desktop drop handlers. A short swipe still scrolls the gallery.
function enableTouchSorting() {
  let pending, timer, active, previous
  function send(type, node, point, relatedTarget = null) {
    if (!node) return
    node.dispatchEvent(new DragEvent(type, {
      bubbles: true, cancelable: true, dataTransfer: active.transfer,
      clientX: point.clientX, clientY: point.clientY, relatedTarget,
    }))
  }
  function finish(event) {
    clearTimeout(timer)
    pending = null
    if (!active) return
    if (event.cancelable) event.preventDefault()
    const point = event.changedTouches[0]
    const target = document.elementFromPoint(point.clientX, point.clientY)
    if (event.type === 'touchend' && previous && target) send('drop', target, point)
    send('dragend', active.source, point)
    active = previous = null
  }
  document.addEventListener('touchstart', event => {
    if (event.touches.length > 1) return finish(event)
    const source = event.target.closest('[draggable=true]')
    if (!source || !source.closest('.sidebar,.icon-workshop')) return
    const start = event.touches[0]
    pending = {source, start}
    function begin() {
      active = {source, transfer:new DataTransfer()}
      send('dragstart', source, start)
    }
    if (source.matches('.filter-drag-handle,[data-grip]')) begin()
    else timer = setTimeout(begin, 350)
  }, {passive:false})
  document.addEventListener('contextmenu', event => {
    if (pending || active) event.preventDefault()
  }, true)
  document.addEventListener('touchmove', event => {
    if (!pending) return
    const point = event.touches[0]
    if (!active) {
      const start = pending.start
      if (Math.hypot(point.clientX-start.clientX,point.clientY-start.clientY)>8) finish(event)
      return
    }
    event.preventDefault()
    const target = document.elementFromPoint(point.clientX, point.clientY)
    if (target !== previous) send('dragleave', previous, point, target)
    send('dragover', target, point)
    previous = target
  }, {passive:false})
  document.addEventListener('touchend', finish, {passive:false})
  document.addEventListener('touchcancel', finish, {passive:false})
}
