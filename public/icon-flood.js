// Adapted from miniPaint's contiguous fill by ViliusL (MIT).
// https://github.com/viliusle/miniPaint/blob/master/src/js/tools/fill.js
// License: ./licenses/miniPaint-MIT.txt

/** Find four-connected pixels within an RGBA tolerance of the seed, optionally clipped to a selection. */
export function floodMask(data, width, height, x, y, tolerance = 0, allowed = null) {
  const mask = new Uint8Array(width * height)
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || x >= width || y < 0 || y >= height) return mask

  const seed = y * width + x
  if (allowed && !allowed[seed]) return mask
  const seedOffset = seed * 4
  const limit = Math.max(0, Math.min(255, tolerance))
  const pending = [seed]
  mask[seed] = 1

  function visit(pixel) {
    if (mask[pixel] || (allowed && !allowed[pixel])) return
    const offset = pixel * 4
    for (let channel = 0; channel < 4; channel++) {
      if (Math.abs(data[offset + channel] - data[seedOffset + channel]) > limit) return
    }
    mask[pixel] = 1
    pending.push(pixel)
  }

  while (pending.length) {
    const pixel = pending.pop()
    const column = pixel % width
    if (column > 0) visit(pixel - 1)
    if (column + 1 < width) visit(pixel + 1)
    if (pixel >= width) visit(pixel - width)
    if (pixel + width < mask.length) visit(pixel + width)
  }
  return mask
}
