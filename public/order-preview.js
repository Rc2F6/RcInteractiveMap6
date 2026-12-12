// CSS order keeps the native drag source attached. Only drop persists a change.
export function orderPreview(container, moving) {
  const rows = [...container.children]
  const rest = rows.filter(row => !moving.includes(row))
  let order = rows
  for (const row of moving) row.classList.add('drag-origin')
  return {
    move(target, after) {
      if (moving.includes(target)) return
      const index = target ? rest.indexOf(target) + Number(after) : rest.length
      if (index < 0) return
      const next = [...rest]
      next.splice(index, 0, ...moving)
      if (next.every((row, i) => order[i] === row)) return
      order = next
      order.forEach((row, i) => { row.style.order = i })
    },
    finish() {
      for (const row of rows) row.style.removeProperty('order')
      for (const row of moving) row.classList.remove('drag-origin')
      return order
    },
  }
}
