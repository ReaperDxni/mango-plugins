import type { Artwork } from './chatDesign'
export function illustrate(a: Artwork, target: 'banner' | 'icon') {
  const canvas = document.createElement('canvas')
  const icon = target === 'icon'
  canvas.width = icon ? 224 : 1080
  canvas.height = icon ? 224 : 432
  const ctx = canvas.getContext('2d')!
  const w = icon ? 100 : 250
  ctx.scale(canvas.height / 100, canvas.height / 100)
  const x = icon ? 50 : 165
  const y = icon ? 46 : 41
  let seed = 873
  const random = () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
  function disc(x: number, y: number, r: number, c: string) {
    ctx.fillStyle = c
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }
  const gradient = ctx.createLinearGradient(0, 0, 0, 100)
  gradient.addColorStop(0, a.sky)
  gradient.addColorStop(0.58, a.glow)
  gradient.addColorStop(1, a.accent)
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, w, 100)
  const haze = ctx.createRadialGradient(x, y, 0, x, y, 69)
  haze.addColorStop(0, a.accent)
  haze.addColorStop(1, a.accent + '00')
  ctx.fillStyle = haze
  ctx.fillRect(0, 0, w, 100)
  for (let i = 0; i < 180; i++) disc(random() * w, random() * 60, random() ** 3 * 0.49, '#ffffffaa')
  if (a.scene === 'orbit') {
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(-0.35)
    for (let i = 1; i < 6; i++) {
      ctx.strokeStyle = '#ffffff55'
      ctx.lineWidth = 0.2
      ctx.beginPath()
      ctx.ellipse(0, 0, 24 + i * 12, 6 + i * 5, 0, 0, Math.PI * 2)
      ctx.stroke()
    }
    disc(0, 0, 24, a.accent)
    disc(-4, -5, 20, a.glow)
    disc(-7, -8, 17, a.sky)
    disc(43, 15, 3, a.accent)
    ctx.restore()
  } else {
    disc(x, y, 17, a.accent)
    for (let layer = 0; layer < 4; layer++) {
      ctx.fillStyle = a.sky + ['42', '73', 'ae', 'ff'][layer]!
      ctx.beginPath()
      ctx.moveTo(-2, 102)
      for (let i = -1; i < w + 5; ) {
        const top = 51 + layer * 11 + Math.sin(i * 0.05 + layer) * 6
        if (a.scene === 'city') {
          const h = top - random() * 23
          const width = 3 + random() * 11
          ctx.lineTo(i, h)
          ctx.lineTo(i + width, h)
          i += width
        } else if (a.scene === 'waves') {
          ctx.lineTo(i, top + Math.sin(i * 0.12 + layer * 2) * 4)
          i += 0.5
        } else {
          ctx.lineTo(i, top + Math.sin(i * 0.21) * 3 - random() * 9)
          i += 2 + random() * 9
        }
      }
      ctx.lineTo(w + 4, 102)
      ctx.closePath()
      ctx.fill()
      if (a.scene === 'city')
        for (let k = 0; k < 200; k++) {
          const px = random() * w,
            py = random() * 100
          if (ctx.isPointInPath((px * canvas.height) / 100, (py * canvas.height) / 100)) {
            const color: typeof ctx.fillStyle = ctx.fillStyle
            ctx.fillStyle = a.accent + 'b0'
            ctx.fillRect(px, py, 0.55, 1.3)
            ctx.fillStyle = color
          }
        }
    }
  }
  if (a.layers?.length) {
    ctx.save()
    ctx.translate((icon ? 50 : 165) - 40, 10)
    ctx.scale(0.8, 0.8)
    for (const layer of a.layers) {
      ctx.beginPath()
      layer.points.forEach(([px, py]) => ctx.lineTo(px, py))
      ctx.closePath()
      ctx.fillStyle = layer.fill
      ctx.fill()
    }
    ctx.restore()
  }
  if (a.mark && (!icon || !a.layers?.length)) {
    ctx.font = '900 ' + (icon ? 36 : 24) + 'px system-ui'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.shadowColor = '#080a27'
    ctx.shadowBlur = 10
    ctx.fillStyle = '#ffffff'
    ctx.fillText(a.mark, icon ? 50 : 77, icon ? 52 : 42, 78)
  }
  // Encode the preview at studio size, including a JPEG fallback for WebKit.
  const result = document.createElement('canvas')
  result.width = canvas.width / 2
  result.height = canvas.height / 2
  result.getContext('2d')!.drawImage(canvas, 0, 0, result.width, result.height)
  const value = result.toDataURL('image/webp', 0.9)
  return value.startsWith('data:image/webp;') ? value : result.toDataURL('image/jpeg', 0.88)
}
