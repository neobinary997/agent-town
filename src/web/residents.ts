export const residents = [
  { id: 'amu', name: '阿木', role: '修理匠', color: '#db8b30' },
  { id: 'xia', name: '小夏', role: '花艺师', color: '#47996c' },
  { id: 'mo', name: '墨墨', role: '作家', color: '#7f5b9f' },
  { id: 'tang', name: '糖糖', role: '烘焙师', color: '#d96c68' },
  { id: 'lin', name: '林野', role: '邮差', color: '#407bb9' },
  { id: 'qiao', name: '乔乔', role: '画家', color: '#bc528d' },
  { id: 'haiyan', name: '海盐', role: '船长', color: '#325481' },
  { id: 'paopao', name: '泡泡', role: '渔夫', color: '#289e9e' },
  { id: 'songguo', name: '松果', role: '农夫', color: '#cb7934' },
  { id: 'yezi', name: '叶子', role: '果农', color: '#83a83c' },
]

export const appearance = (slot: number) => slot % residents.length

// The two sheets have five residents each. The figures have slightly different
// baselines, so use each row's actual top and sole rather than an even grid.
export const atlases = ['square', 'coast'] as const
const rows = [
  [20, 320], [335, 634], [647, 942], [953, 1251], [1258, 1535],
  [18, 296], [318, 605], [628, 909], [933, 1217], [1243, 1522],
]
const centers = [
  [124, 322, 513, 709, 906],
  [114, 312, 510, 709, 909],
]
export const frameWidth = 88
export const frameHeight = 128

export function residentFrames(source: HTMLImageElement, index: number) {
  const [top, bottom] = rows[index]
  const columns = centers[Math.floor(index / 5)]
  const height = bottom - top + 1
  const sheet = document.createElement('canvas')
  sheet.width = frameWidth * columns.length
  sheet.height = frameHeight
  const ctx = sheet.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  const scale = (frameHeight - 2) / height
  const width = 188 * scale
  for (const [i, x] of columns.entries()) {
    const left = (i + 0.5) * frameWidth - width / 2
    ctx.drawImage(source, x - 94, top, 188, height, left, 1, width, height * scale)
  }
  // Discard the translucent studio backdrop before compositing over the town.
  const strip = ctx.getImageData(0, 0, sheet.width, sheet.height)
  for (let i = 3; i < strip.data.length; i += 4) {
    strip.data[i] = (strip.data[i] - 80) * 1.55
  }
  ctx.putImageData(strip, 0, 0)
  const portrait = document.createElement('canvas')
  portrait.width = portrait.height = 88
  const face = portrait.getContext('2d')!
  const head = columns[0]
  face.fillStyle = '#bcb098'
  face.fillRect(0, 0, 88, 88)
  face.drawImage(source, head - 44, top, 88, 84, 0, 4, 88, 84)
  return { sheet, portrait: portrait.toDataURL() }
}

// Source columns: standing, approaching, profile, stride, walking away.
// Directions are south, west, east and north in both live and simulated towns.
export function pose(direction: number, moving: boolean, distance: number) {
  const step = moving ? Math.floor(distance / 12) % 4 : 0
  if (direction === 0) return { frame: step % 2, flip: step === 3 }
  if (direction === 3) return { frame: 4, flip: step >= 2 }
  return { frame: 2 + step % 2, flip: direction === 1 }
}
