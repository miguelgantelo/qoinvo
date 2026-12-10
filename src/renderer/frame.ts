import { BEZEL, kindOf, safeArea, type Device } from '../shared/workspace'

/** [length, thickness, gap from the edge, corner radius] */
export const SHAPES = { island: [124, 36, 11, 18], notch: [160, 30, 0, 18], hole: [16, 16, 10, 8] } as const
export const OUTER_RADIUS = { phone: 60, tablet: 44, screen: 12 }
export const INNER_RADIUS = { phone: 46, tablet: 20, screen: 4 }

/** A viewport screenshot inside its device, on a transparent background (PNG, base64). */
export async function framed(shot: string, device: Device): Promise<string> {
  const image = new Image()
  image.src = `data:image/png;base64,${shot}`
  await image.decode()

  const kind = kindOf(device)
  const bezel = BEZEL[kind]
  const { width, height } = device
  const scale = image.width / width
  const canvas = document.createElement('canvas')
  canvas.width = Math.round((width + bezel * 2) * scale)
  canvas.height = Math.round((height + bezel * 2) * scale)
  const draw = canvas.getContext('2d')!
  draw.scale(scale, scale)

  const box = (x: number, y: number, w: number, h: number, radius: number, color: string) => {
    draw.fillStyle = color
    draw.beginPath()
    draw.roundRect(x, y, w, h, radius)
    draw.fill()
  }
  box(0, 0, width + bezel * 2, height + bezel * 2, OUTER_RADIUS[kind], '#171717')
  draw.save()
  draw.beginPath()
  draw.roundRect(bezel, bezel, width, height, INNER_RADIUS[kind])
  draw.clip()
  draw.fillStyle = '#fff' // pages with no background paint nothing; a browser shows white
  draw.fillRect(bezel, bezel, width, height)
  draw.drawImage(image, bezel, bezel, width, height)
  draw.restore()

  const cutout = device.cutout ?? 'island'
  if (kind === 'phone' && cutout !== 'none') {
    const [length, thickness, gap, radius] = SHAPES[cutout]
    if (width > height) box(bezel + gap, bezel + (height - length) / 2, thickness, length, radius, '#000')
    else box(bezel + (width - length) / 2, bezel + gap, length, thickness, radius, '#000')
  }
  if (kind === 'tablet') box(width / 2 + bezel - 4, bezel / 2 - 4, 8, 8, 4, '#525252')
  if (safeArea(device).bottom > 0) box(bezel + width / 2 - 72, bezel + height - 14, 144, 6, 3, 'rgb(0 0 0 / 0.6)')

  return canvas.toDataURL('image/png').split(',')[1]!
}
