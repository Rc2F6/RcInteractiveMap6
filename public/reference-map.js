const TILE_ROOT = new URL('.', document.baseURI).href
function tileUrl(u) {
  if (typeof u !== 'string' || !u) return u
  if (/^(?:https?:|data:|blob:|leonida:)/i.test(u)) return u
  return new URL(u.replace(/^\//, ''), TILE_ROOT).href
}

export async function loadReferenceMap(onTileReady) {
  const response = await fetch('./reference-map/atlas.json')
  if (!response.ok) throw new Error('Missing reference atlas')
  const atlas = await response.json()
  const origin = Array.isArray(atlas.origin) && atlas.origin.length >= 2 ? atlas.origin : [508, 508]
  const [x0, y0] = origin
  const gtabCfg = atlas.gtabaseOverlay || {}
  const minOverlayScale = Number.isFinite(Number(gtabCfg.minScale)) ? Number(gtabCfg.minScale) : 3.5

  const baseTiles = []
  const overlayTiles = []

  for (const item of atlas.tiles || []) {
    if (!Array.isArray(item)) continue
    if (item.length >= 7) {
      const [z, a, b, x, y, w, h, src] = item
      overlayTiles.push({
        z: Number(z),
        a: Number(a),
        b: Number(b),
        x: Number(x),
        y: Number(y),
        w: Number(w),
        h: Number(h),
        source: tileUrl(src || `reference-map/${z}/${a}/${b}.jpg`),
        image: null,
        failed: false,
      })
    } else if (item.length >= 3) {
      const z = Number(item[0])
      const a = Number(item[1])
      const b = Number(item[2])
      const size = 256 / (2 ** (z - 10))
      baseTiles.push({
        z, a, b,
        x: b * size - y0 * 256,
        y: a * size - x0 * 256,
        w: size,
        h: size,
        source: tileUrl(`reference-map/${z}/${a}/${b}.jpg`),
        image: null,
        failed: false,
      })
    }
  }

  baseTiles.sort((t1, t2) => t1.z - t2.z)
  overlayTiles.sort((t1, t2) => t1.z - t2.z)
  let ovMinX = Infinity, ovMinY = Infinity, ovMaxX = -Infinity, ovMaxY = -Infinity
  for (const t of overlayTiles) {
    if (t.x < ovMinX) ovMinX = t.x
    if (t.y < ovMinY) ovMinY = t.y
    if (t.x + t.w > ovMaxX) ovMaxX = t.x + t.w
    if (t.y + t.h > ovMaxY) ovMaxY = t.y + t.h
  }

  const detailByKey = new Map(overlayTiles.map(tile => [`${tile.z}:${tile.a}:${tile.b}`, tile]))
  const fetchedDetail = new Map()
  const detailImages = new Set()
  let frame = 0
  const detailOrigin = overlayTiles[0]
  const detailX = detailOrigin && detailOrigin.x - detailOrigin.b * detailOrigin.w
  const detailY = detailOrigin && detailOrigin.y - detailOrigin.a * detailOrigin.h
  let pendingDetail = 0
  let lastView = {}
  let detailTimer

  function visibleMissingDetail(z, left, top, scale, width, height) {
    if (!detailOrigin) return []
    const span = 256 / 2 ** z
    const factor = 2 ** (z - 6)
    const firstRow = Math.max(Math.floor(42 * factor), Math.floor((-top / scale - detailY) / span))
    const firstCol = Math.max(Math.floor(42 * factor), Math.floor((-left / scale - detailX) / span))
    const endRow = Math.min(Math.ceil(199 * factor), Math.ceil(((height - top) / scale - detailY) / span))
    const endCol = Math.min(Math.ceil(168 * factor), Math.ceil(((width - left) / scale - detailX) / span))
    const tiles = []
    for (let a = firstRow; a < endRow; a++) {
      for (let b = firstCol; b < endCol; b++) {
        const key = `${z}:${a}:${b}`
        if (detailByKey.has(key)) continue
        let tile = fetchedDetail.get(key)
        if (!tile) {
          tile = {z, x: detailX + b * span, y: detailY + a * span, w: span, h: span, remote: true,
            source: tileUrl(`reference-map/gtabase-in-game/${z}/${z},${a},${b}.webp`)}
        }
        fetchedDetail.delete(key)
        fetchedDetail.set(key, tile)
        tile.frame = frame
        tiles.push(tile)
      }
    }
    const centerX = (width / 2 - left) / scale - span / 2
    const centerY = (height / 2 - top) / scale - span / 2
    const distance = tile => (tile.x - centerX) ** 2 + (tile.y - centerY) ** 2
    return tiles.sort((a, b) => distance(a) - distance(b))
  }

  const maxZ = Math.max(16, ...baseTiles.map(t => t.z))
  const minZ = Math.min(10, ...(baseTiles.length ? baseTiles.map(t => t.z) : [10]))
  const byKey = new Map(baseTiles.map(t => [`${t.z}:${t.a}:${t.b}`, t]))

  function trimDetailCache() {
    for (const tile of detailImages) {
      if (detailImages.size <= 1024 || tile.frame === frame) break
      if (tile.loading) continue
      tile.image = null
      detailImages.delete(tile)
    }
    for (const [key, tile] of fetchedDetail) {
      if (fetchedDetail.size <= 2048 || tile.frame === frame) break
      if (!tile.image && !(tile.retryAfter > Date.now())) fetchedDetail.delete(key)
    }
  }

  function getReadyImage(tile) {
    if (!tile || tile.failed || tile.retryAfter > Date.now()) return null
    if (!tile.image) {
      if (tile.remote && pendingDetail >= 6) return null
      if (tile.remote) pendingDetail++
      const img = new Image()
      tile.loading = true
      img.decoding = 'async'
      img.onload = () => {
        tile.loading = false
        if (tile.remote) pendingDetail--
        try { onTileReady?.() } catch {}
      }
      img.onerror = () => {
        tile.loading = false
        detailImages.delete(tile)
        tile.image = null
        if (!tile.remote) tile.failed = true
        if (tile.remote) {
          tile.attempts = (tile.attempts || 0) + 1
          tile.retryAfter = Date.now() + (tile.attempts === 1 ? 1500 : 60000)
          if (tile.attempts === 1) setTimeout(() => onTileReady?.(), 1550)
          pendingDetail--
          try { onTileReady?.() } catch {}
        }
      }
      img.src = tile.source
      tile.image = img
    }
    return (tile.image.complete && tile.image.naturalWidth > 0) ? tile.image : null
  }

  function findBestBaseCrop(z, a, b) {
    for (let curZ = z; curZ >= minZ; curZ--) {
      const factor = 2 ** (z - curZ)
      const ca = Math.floor(a / factor)
      const cb = Math.floor(b / factor)
      const cand = byKey.get(`${curZ}:${ca}:${cb}`)
      const img = getReadyImage(cand)
      if (img) {
        if (factor === 1) {
          return { z: curZ, img, sx: 0, sy: 0, sw: img.naturalWidth, sh: img.naturalHeight }
        }
        const subX = (b % factor) / factor
        const subY = (a % factor) / factor
        const sw = img.naturalWidth / factor
        const sh = img.naturalHeight / factor
        return { z: curZ, img, sx: subX * img.naturalWidth, sy: subY * img.naturalHeight, sw, sh }
      }
    }
    return null
  }

  return {
    ...atlas,
    draw(context, {left, top, scale, width, height}) {
      if (!scale || !width || !height) return
      frame++
      const targetZ = Math.min(maxZ, Math.max(minZ, 10 + Math.ceil(Math.log2(Math.max(0.01, scale)))))
      const overlayActive = scale >= minOverlayScale && overlayTiles.length > 0
      const localDetailVisible = overlayActive &&
        left + ovMinX * scale < width && left + ovMaxX * scale > 0 &&
        top + ovMinY * scale < height && top + ovMaxY * scale > 0
      const viewChanged = left !== lastView.left || top !== lastView.top || scale !== lastView.scale ||
        width !== lastView.width || height !== lastView.height
      if (viewChanged) {
        clearTimeout(detailTimer)
        detailTimer = overlayActive ? setTimeout(() => {
          detailTimer = undefined
          onTileReady?.()
        }, 120) : undefined
        lastView = {left, top, scale, width, height}
      }
      const baseCoverage = []
      context.save()
      context.imageSmoothingEnabled = true
      context.imageSmoothingQuality = 'high'

      for (const tile of baseTiles) {
        if (tile.z >= targetZ) break
        const x = Math.floor(left + tile.x * scale)
        const y = Math.floor(top + tile.y * scale)
        const size = Math.ceil(tile.w * scale)
        if (x >= width || y >= height || x + size <= 0 || y + size <= 0) continue
        const img = getReadyImage(tile)
        if (img) {
          context.drawImage(img, x, y, size + 0.5, size + 0.5)
          if (overlayActive) baseCoverage.push({z: tile.z, x, y, size})
        }
      }

      for (const tile of baseTiles) {
        if (tile.z !== targetZ) continue
        const x = Math.floor(left + tile.x * scale)
        const y = Math.floor(top + tile.y * scale)
        const size = Math.ceil(tile.w * scale)
        if (x >= width || y >= height || x + size <= 0 || y + size <= 0) continue
        const crop = findBestBaseCrop(tile.z, tile.a, tile.b)
        if (crop) {
          context.drawImage(crop.img, crop.sx, crop.sy, crop.sw, crop.sh, x, y, size + 0.5, size + 0.5)
          if (overlayActive) baseCoverage.push({z: crop.z, x, y, size})
        }
      }

      // WebP level z has 2 ** z source pixels per map unit.
      // Levels 5 and 6 are sparse. At higher zooms use level 7 to fill their coverage gaps.
      const maxDetailZ = targetZ >= 15 ? 7 : targetZ - 9
      let visibleDetailTiles = 0
      let drawnDetailTiles = 0
      if (overlayActive) {
        const remoteZ = Math.min(7, Math.max(4, targetZ - 9))
        const visibleTiles = localDetailVisible ? overlayTiles.filter(tile => tile.z <= maxDetailZ) : []
        visibleTiles.push(...visibleMissingDetail(remoteZ, left, top, scale, width, height))
        visibleTiles.sort((a, b) => a.z - b.z)
        for (const tile of visibleTiles) {
          const x = left + tile.x * scale
          const y = top + tile.y * scale
          const right = left + (tile.x + tile.w) * scale
          const bottom = top + (tile.y + tile.h) * scale
          if (x >= width || y >= height || right <= 0 || bottom <= 0) continue
          // A coarser WebP tile fills gaps but must preserve any sharper base imagery.
          const sharper = tile.z < targetZ - 10 ? baseCoverage.filter(base =>
            base.z > tile.z + 10 && base.x < right && base.x + base.size > x &&
            base.y < bottom && base.y + base.size > y) : []
          if (sharper.some(base => base.x <= x && base.y <= y &&
            base.x + base.size >= right && base.y + base.size >= bottom)) continue
          visibleDetailTiles++
          const img = tile.remote && !tile.image && detailTimer ? null : getReadyImage(tile)
          if (tile.image) {
            tile.frame = frame
            detailImages.delete(tile)
            detailImages.add(tile)
          }
          if (img) {
            if (sharper.length) {
              context.save()
              for (const base of sharper) {
                const clip = new Path2D()
                clip.rect(0, 0, width, height)
                clip.rect(Math.max(0, base.x), Math.max(0, base.y),
                  Math.min(width, base.x + base.size) - Math.max(0, base.x),
                  Math.min(height, base.y + base.size) - Math.max(0, base.y))
                context.clip(clip, 'evenodd')
              }
            }
            context.drawImage(img, x, y, right - x, bottom - y)
            if (sharper.length) context.restore()
            drawnDetailTiles++
          }
        }
      }

      context.restore()
      trimDetailCache()
      if (window.__refMapDiagnostics !== true) return
      const now = performance.now()
      if (!window.__refMapLastLog || now - window.__refMapLastLog > 1200) {
        window.__refMapLastLog = now
        const centerWorldX = Number((((width * 0.5) - left) / scale).toFixed(1))
        const centerWorldY = Number((((height * 0.5) - top) / scale).toFixed(1))
        const __diagPayload = {
          scale: Number(scale.toFixed(3)),
          minOverlayScale,
          overlayActiveByScale: scale >= minOverlayScale,
          targetZ,
          centerWorldX,
          centerWorldY,
          overlayTotal: overlayTiles.length,
          maxDetailZ,
          visibleDetailTiles,
          drawnDetailTiles,
        }
        console.debug('[REF_MAP_DIAG] ' + JSON.stringify(__diagPayload))
      }
    },
  }
}
