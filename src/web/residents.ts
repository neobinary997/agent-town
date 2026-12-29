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

const frameWidth = 32
const frameHeight = 40

// Each shade runs from the shadow to the highlight.
const outfits = [
  { hair: ['#613934', '#9d5833', '#d88640'], coat: ['#285553', '#448780', '#8fcb99'], trim: '#ffcd5c' },
  { hair: ['#673634', '#ae5343', '#ee8255'], coat: ['#31573a', '#529453', '#adcf78'], trim: '#fff1ad' },
  { hair: ['#372537', '#5a4555', '#89667c'], coat: ['#49395e', '#80669c', '#b794c1'], trim: '#f8bf69' },
  { hair: ['#683338', '#a44647', '#ee7c65'], coat: ['#9e4347', '#de6c66', '#ffb59a'], trim: '#fff7d5' },
  { hair: ['#49302e', '#65433b', '#a66a45'], coat: ['#2b4767', '#397ba8', '#80c3cf'], trim: '#fbd57a' },
  { hair: ['#563347', '#925271', '#d58092'], coat: ['#5c4275', '#8e70ae', '#cbb2e7'], trim: '#ffd88e' },
  { hair: ['#66647c', '#a4aabe', '#d3e3e4'], coat: ['#233453', '#385280', '#607ba6'], trim: '#ffcf52' },
  { hair: ['#32404a', '#477580', '#80b6bc'], coat: ['#235461', '#2f9296', '#8cd5cc'], trim: '#ffe491' },
  { hair: ['#5c3526', '#a25632', '#e89245'], coat: ['#734431', '#bf6932', '#efa548'], trim: '#f7e6af' },
  { hair: ['#62312d', '#a74032', '#ea8145'], coat: ['#476130', '#8ba646', '#c7d568'], trim: '#fce697' },
]

const ink = '#382432'
const skin = '#ffdbac'
const shade = '#e69c73'
const blush = '#f88d7a'
const cream = '#fff5d9'

type Paint = (x: number, y: number, w: number, h: number, color: string) => void

function drawFrame(ctx: CanvasRenderingContext2D, index: number, direction: number, frame: number) {
  const {
    hair: [dark, hair, light],
    coat: [shadow, coat, highlight],
    trim,
  } = outfits[index]
  const side = direction === 1 || direction === 2
  const back = direction === 3
  const step = frame === 1 ? 1 : frame === 3 ? -1 : 0
  const bob = step ? -1 : 0
  ctx.save()
  ctx.translate(16, 0)
  if (direction === 2) ctx.scale(-1, 1)
  const pixel: Paint = (x, y, w, h, color) => {
    ctx.fillStyle = color
    ctx.fillRect(x, y, w, h)
  }
  // Row spans keep the outline aligned with the pixel grid at every scale.
  function rows(y: number, color: string, spans: [number, number][]) {
    spans.forEach(([x, width], i) => pixel(x, y + i, width, 1, color))
  }
  function bordered(x: number, y: number, w: number, h: number, color: string) {
    pixel(x, y, w, h, ink)
    pixel(x + 1, y + 1, w - 2, h - 2, color)
  }

  // Separate feet so alternating steps change the silhouette even from behind.
  for (const foot of [-1, 1]) {
    const stride = foot * step
    const x = side ? -3 + stride * 3 : (foot < 0 ? -6 : 1) + stride
    const y = 34 - (stride > 0 ? 2 : 0)
    pixel(x + 1, 31, 3, y - 30, ink)
    pixel(x + 2, 32, 2, y - 31, shadow)
    bordered(x, y, 5, 4, dark)
    pixel(x + 1, y + 1, 2, 1, light)
    pixel(x + 1, y + 2, 3, 1, back ? dark : trim)
  }

  ctx.translate(0, bob)
  const arm = (x: number, y: number) => {
    bordered(x, y, 5, 8, coat)
    pixel(x + 1, y + 1, 1, 3, highlight)
    pixel(x + 1, y + 4, 3, 1, shadow)
    pixel(x + 1, y + 5, 3, 2, skin)
    pixel(x + 3, y + 6, 1, 1, shade)
  }
  if (side) arm(-7 + step * 2, 25)
  else {
    arm(-9, 25 + step)
    arm(4, 25 - step)
  }
  bordered(side ? -5 : -6, 22, side ? 10 : 12, 12, shadow)
  pixel(side ? -4 : -5, 24, side ? 8 : 10, 7, coat)
  pixel(side ? -4 : -5, 24, side ? 8 : 10, 2, highlight)
  pixel(side ? -4 : -5, 31, side ? 8 : 10, 1, trim)
  if (back) {
    pixel(-3, 25, 6, 1, shadow)
    pixel(-2, 26, 4, 1, highlight)
  } else if (!side) {
    pixel(-1, 24, 2, 6, shadow)
    pixel(-1, 26, 1, 1, trim)
    pixel(-1, 29, 1, 1, trim)
  }
  if (index === 1 || index === 3 || index === 5) {
    const x = side ? -4 : -5
    bordered(x, 27, side ? 9 : 10, 7, index === 1 ? highlight : cream)
    pixel(x + 1, 31, side ? 7 : 8, 1, index === 1 ? coat : shade)
    if (!back) {
      pixel(x + 2, 28, 2, 2, coat)
      pixel(x + 6, 28, 2, 2, coat)
    }
  }
  if (index === 4) {
    for (let i = 0; i < 7; i++) pixel(3 - i, 24 + i, 2, 1, trim)
    bordered(back ? -4 : 1, 28, 7, 6, '#c47743')
    pixel(back ? -3 : 2, 29, 5, 2, '#f2ad50')
    pixel(back ? -1 : 4, 30, 1, 2, cream)
  }
  if (side) arm(1 - step * 2, 25)

  if (index === 6) {
    // Double-breasted coat with gold epaulettes and sleeve braid.
    for (const x of side ? [1 - step * 2] : [-8, 4]) {
      pixel(x, 25, 4, 2, trim)
      pixel(x + 1, 29, 3, 1, trim)
    }
    if (!back) {
      pixel(-2, 24, 4, 2, cream)
      for (const x of side ? [-3] : [-3, 2]) {
        pixel(x, 27, 1, 1, trim)
        pixel(x, 29, 1, 1, trim)
      }
    }
  } else if (index === 7) {
    // Striped jersey underneath a yellow waterproof bib.
    for (const y of [25, 28]) {
      pixel(side ? -4 : -5, y, side ? 5 : 10, 1, cream)
    }
    const x = side ? -4 : -5
    bordered(x, 28, side ? 6 : 10, 6, '#e4a33b')
    pixel(x + 1, 29, side ? 4 : 8, 1, trim)
    if (!back) {
      pixel(x + 1, 25, 2, 4, '#e4a33b')
      if (!side) pixel(x + 7, 25, 2, 4, '#e4a33b')
      pixel(x + 2, 31, side ? 2 : 6, 1, '#bc7531')
    }
  } else if (index === 8) {
    // Denim overalls with brass clasps and a front pocket.
    const denim = '#3c6082'
    bordered(side ? -4 : -5, 28, side ? 6 : 10, 6, denim)
    for (const x of side ? [-3] : [-4, 2]) {
      pixel(x, 24, 2, 5, denim)
      pixel(x, 28, 2, 1, trim)
    }
    if (!back) {
      pixel(side ? -3 : -2, 30, 4, 2, '#5b91ab')
      pixel(side ? -3 : -2, 30, 4, 1, '#83b7c5')
    }
  } else if (index === 9) {
    // Orchard smock with a red neckerchief and a pleated hem.
    pixel(side ? -4 : -5, 24, side ? 6 : 10, 2, '#ce5740')
    pixel(back ? 2 : -1, 26, 2, 2, '#e77946')
    pixel(side ? -4 : -5, 29, side ? 6 : 10, 3, highlight)
    for (const x of side ? [-3, 0] : [-4, -1, 2]) pixel(x, 29, 1, 3, coat)
    pixel(side ? -4 : -5, 32, side ? 6 : 10, 1, trim)
  }

  // Head and ears.
  rows(6, ink, [
    [-6, 12],
    [-8, 16],
    [-9, 18],
    [-10, 20],
    [-10, 20],
    [-11, 22],
  ])
  pixel(-11, 12, 22, 7, ink)
  rows(19, ink, [
    [-10, 20],
    [-9, 18],
    [-8, 16],
    [-6, 12],
    [-4, 8],
  ])
  rows(7, dark, [
    [-5, 10],
    [-7, 14],
    [-8, 16],
    [-9, 18],
    [-9, 18],
  ])
  pixel(-10, 12, 20, 7, dark)
  rows(19, dark, [
    [-9, 18],
    [-8, 16],
    [-7, 14],
    [-5, 10],
  ])
  rows(8, hair, [
    [-5, 11],
    [-7, 14],
    [-8, 16],
    [-9, 18],
  ])
  pixel(-9, 12, 18, 6, hair)
  pixel(-7, 18, 14, 2, hair)
  pixel(-6, 10, 5, 1, light)
  pixel(-7, 11, 3, 1, light)
  pixel(-2, 9, 4, 1, light)
  pixel(5, 11, 2, 1, light)
  if (back) {
    pixel(-7, 18, 2, 3, dark)
    pixel(-3, 16, 2, 5, dark)
    pixel(2, 17, 2, 4, dark)
    pixel(6, 15, 1, 5, dark)
    pixel(-6, 20, 2, 2, hair)
    pixel(-1, 20, 2, 2, hair)
    pixel(4, 19, 2, 2, hair)
  } else {
    const left = side ? -9 : -8
    const width = side ? 13 : 16
    pixel(left, 14, width, 6, skin)
    rows(
      20,
      skin,
      side
        ? [
            [-8, 11],
            [-7, 9],
            [-5, 6],
          ]
        : [
            [-7, 14],
            [-6, 12],
            [-4, 8],
          ],
    )
    pixel(left, 14, width, 1, shade)
    pixel(left + 1, 15, 2, 1, shade)
    pixel(side ? -5 : -4, 22, side ? 6 : 8, 1, shade)
    pixel(side ? 1 : 6, 15, 2, 2, shade)
    if (!side) {
      pixel(-10, 16, 2, 3, skin)
      pixel(-9, 17, 1, 1, blush)
      pixel(8, 16, 2, 3, skin)
      pixel(8, 17, 1, 1, blush)
    } else {
      pixel(3, 16, 3, 4, skin)
      pixel(4, 17, 1, 2, blush)
      pixel(5, 18, 1, 1, shade)
      pixel(-10, 18, 1, 1, skin)
      pixel(-10, 19, 1, 1, ink)
    }
    const eye = (x: number) => {
      pixel(x, 16, 2, 3, ink)
      pixel(x, 16, 1, 1, cream)
      pixel(x, 18, 2, 1, dark)
    }
    eye(side ? -6 : -5)
    if (!side) eye(3)
    pixel(side ? -3 : -7, 19, 3, 1, blush)
    if (!side) pixel(4, 19, 3, 1, blush)
    pixel(side ? -8 : -1, 20, 2, 1, '#a75349')
    // Strands over the forehead and temples.
    pixel(left, 13, width, 1, hair)
    pixel(left + 1, 14, 3, 1, hair)
    pixel(left + 2, 15, 1, 1, dark)
    pixel(side ? -1 : 0, 13, 3, 2, dark)
    pixel(side ? 0 : 1, 15, 1, 1, dark)
    pixel(side ? 1 : 5, 13, 3, 2, hair)
    pixel(side ? 1 : 6, 15, 2, 2, dark)
    if (index === 2) {
      for (const x of side ? [-8] : [-7, 1]) {
        pixel(x, 15, 6, 1, ink)
        pixel(x, 16, 1, 3, ink)
        pixel(x + 5, 16, 1, 3, ink)
        pixel(x + 1, 19, 4, 1, dark)
        pixel(x + 1, 16, 1, 1, cream)
      }
      pixel(side ? -2 : -1, 16, side ? 5 : 2, 1, ink)
    }
  }

  if (index === 0) {
    // Copper work cap and brass goggles.
    rows(3, ink, [
      [-5, 10],
      [-7, 14],
      [-9, 18],
      [-10, 20],
      [-11, 22],
    ])
    rows(4, '#eda338', [
      [-4, 8],
      [-6, 12],
      [-8, 16],
      [-9, 18],
      [-10, 20],
    ])
    pixel(-11, 8, 22, 4, ink)
    pixel(-10, 9, 20, 2, '#bc6533')
    pixel(-6, 5, 7, 1, '#ffdf79')
    pixel(-8, 6, 4, 1, '#ffdf79')
    pixel(-9, 8, 18, 1, '#ffcd5c')
    if (!back) {
      for (const x of side ? [-9] : [-8, 1]) {
        bordered(x, 8, 7, 5, '#dfb263')
        pixel(x + 2, 9, 4, 3, '#40716e')
        pixel(x + 2, 9, 2, 1, '#a0e7d8')
        pixel(x + 2, 10, 1, 1, '#a0e7d8')
      }
      pixel(side ? -2 : -1, 10, 2, 1, ink)
    }
    pixel(side ? -13 : -12, 12, side ? 10 : 24, 1, ink)
    pixel(side ? -12 : -11, 11, side ? 5 : 22, 1, trim)
  } else if (index === 1) {
    // Straw brim and a flower tucked over one ear.
    bordered(-8, 5, 16, 6, '#efb85f')
    pixel(-6, 4, 12, 2, ink)
    pixel(-5, 5, 10, 2, '#ffe49a')
    pixel(-7, 7, 14, 1, '#ffe49a')
    pixel(-7, 8, 14, 2, coat)
    bordered(-12, 10, 24, 4, '#f7c76b')
    pixel(-10, 11, 20, 1, '#ffebac')
    const flowerX = side ? 4 : 6
    pixel(flowerX + 2, 6, 3, 5, shadow)
    pixel(flowerX + 3, 7, 2, 2, highlight)
    pixel(flowerX - 3, 7, 7, 5, ink)
    pixel(flowerX - 2, 6, 5, 7, ink)
    pixel(flowerX - 2, 8, 5, 3, '#ed7866')
    pixel(flowerX - 1, 7, 3, 5, '#ffaaa1')
    pixel(flowerX, 9, 1, 1, '#fff07c')
  } else if (index === 2) {
    // Dark hair with a side part and a little tied bun.
    bordered(3, 3, 7, 6, hair)
    pixel(4, 2, 4, 1, ink)
    pixel(4, 4, 3, 1, light)
    pixel(4, 7, 5, 1, trim)
    pixel(-7, 11, 6, 2, hair)
    pixel(-5, 12, 3, 2, hair)
    pixel(-4, 14, 2, 1, dark)
    if (!back) {
      pixel(side ? 5 : 7, 12, 2, 4, dark)
      pixel(side ? 6 : 8, 15, 1, 3, dark)
    }
  } else if (index === 3) {
    // Pleated baker's toque.
    for (const x of [-9, -4, 2]) {
      const y = x === -4 ? 2 : 4
      bordered(x, y, 8, 7, cream)
      pixel(x + 2, y - 1, 4, 1, ink)
      pixel(x + 2, y + 1, 3, 1, '#ffffff')
      pixel(x + 1, y + 4, 1, 2, '#dcc7b2')
    }
    bordered(-7, 7, 14, 6, cream)
    pixel(-6, 7, 12, 1, cream)
    pixel(-6, 10, 12, 2, coat)
    pixel(-6, 10, 12, 1, highlight)
    pixel(-8, 12, 16, 1, ink)
    pixel(-8, 13, 3, 2, hair)
    pixel(5, 13, 3, 2, hair)
  } else if (index === 4) {
    // Postal cap with a winged badge.
    rows(4, ink, [
      [-6, 12],
      [-9, 18],
      [-10, 20],
      [-11, 22],
    ])
    rows(5, coat, [
      [-6, 12],
      [-8, 16],
      [-10, 20],
    ])
    pixel(-11, 8, 22, 3, ink)
    pixel(-10, 8, 20, 2, shadow)
    pixel(-6, 5, 8, 1, highlight)
    pixel(-8, 6, 3, 1, highlight)
    pixel(-9, 9, 18, 1, trim)
    if (!back) {
      const x = side ? -7 : -2
      bordered(x, 6, 4, 4, trim)
      pixel(x - 2, 7, 2, 1, cream)
      pixel(x + 4, 7, 2, 1, cream)
      bordered(side ? -13 : -8, 10, side ? 14 : 16, 3, shadow)
      pixel(side ? -11 : -6, 11, side ? 9 : 12, 1, coat)
    }
  } else if (index === 5) {
    // Berry beret, worn on a tilt.
    pixel(1, 2, 2, 2, ink)
    pixel(2, 1, 2, 1, ink)
    rows(3, ink, [
      [-3, 10],
      [-6, 16],
      [-8, 19],
      [-9, 21],
      [-10, 22],
      [-10, 22],
      [-9, 20],
      [-8, 16],
    ])
    rows(4, '#c04e7e', [
      [-3, 10],
      [-5, 14],
      [-7, 17],
      [-8, 19],
      [-9, 20],
      [-8, 18],
      [-7, 14],
    ])
    pixel(-4, 5, 6, 1, '#f991ac')
    pixel(-6, 6, 4, 1, '#f991ac')
    pixel(7, 6, 2, 2, '#903759')
    pixel(-8, 9, 17, 1, '#903759')
    pixel(-7, 10, 14, 1, '#903759')
    pixel(6, 8, 3, 2, trim)
    pixel(7, 7, 1, 4, trim)
  } else if (index === 6) {
    // White peaked cap, gold anchor and silver sideburns.
    rows(3, ink, [
      [-7, 14],
      [-10, 20],
      [-12, 24],
      [-12, 24],
      [-11, 22],
      [-10, 20],
    ])
    rows(4, cream, [
      [-7, 14],
      [-10, 20],
      [-11, 22],
      [-10, 20],
    ])
    pixel(-8, 4, 9, 1, '#ffffff')
    pixel(-8, 7, 17, 1, '#c9d8da')
    bordered(-10, 8, 20, 5, shadow)
    pixel(-9, 11, 18, 1, trim)
    if (!back) {
      const badge = side ? -5 : 0
      pixel(badge - 1, 6, 2, 2, trim)
      pixel(badge - 1, 8, 2, 3, trim)
      pixel(badge - 3, 9, 6, 1, trim)
      pixel(badge - 2, 10, 4, 1, trim)
      pixel(side ? -13 : -8, 12, side ? 12 : 16, 2, ink)
      pixel(side ? -12 : -7, 12, side ? 8 : 14, 1, coat)
      pixel(side ? 5 : 7, 13, 2, 3, light)
      if (!side) pixel(-9, 13, 2, 3, light)
      pixel(side ? -7 : -4, 20, side ? 5 : 8, 1, light)
      pixel(side ? -6 : -3, 21, side ? 4 : 6, 1, hair)
    }
  } else if (index === 7) {
    // Ribbed watch cap and a curl over the forehead.
    rows(3, ink, [
      [-4, 8],
      [-7, 14],
      [-9, 18],
      [-10, 20],
      [-10, 20],
      [-11, 22],
    ])
    rows(4, '#bf4e38', [
      [-4, 8],
      [-7, 14],
      [-8, 16],
      [-9, 18],
      [-9, 18],
    ])
    pixel(-6, 5, 5, 1, '#fc8f5c')
    pixel(-8, 6, 3, 1, '#fc8f5c')
    bordered(-11, 8, 22, 5, '#ed7645')
    for (let x = -9; x < 10; x += 3) pixel(x, 9, 1, 3, '#b54936')
    pixel(-9, 9, 18, 1, '#ffaf70')
    if (!back) {
      pixel(side ? -6 : -3, 13, 4, 2, hair)
      pixel(side ? -5 : -2, 15, 2, 1, dark)
      pixel(side ? -6 : -3, 13, 2, 1, light)
      pixel(side ? 6 : 8, 13, 2, 3, dark)
    }
  } else if (index === 8) {
    // Broad straw hat and a checked ribbon.
    rows(3, ink, [
      [-6, 12],
      [-8, 16],
      [-9, 18],
      [-9, 18],
      [-9, 18],
    ])
    rows(4, '#e8af55', [
      [-6, 12],
      [-8, 16],
      [-8, 16],
      [-8, 16],
    ])
    pixel(-6, 4, 8, 1, trim)
    pixel(-7, 6, 10, 1, '#ffcd73')
    pixel(-8, 7, 16, 3, '#a64a35')
    for (let x = -7; x < 8; x += 3) pixel(x, 8, 1, 1, '#f2ae64')
    rows(9, ink, [
      [-12, 24],
      [-14, 28],
      [-14, 28],
      [-12, 24],
    ])
    pixel(-12, 10, 24, 2, '#f3c068')
    pixel(-10, 10, 17, 1, trim)
    if (!back) {
      pixel(side ? -8 : -6, 13, 4, 2, hair)
      pixel(side ? -7 : -5, 14, 2, 1, light)
      pixel(side ? 4 : 5, 13, 4, 2, hair)
      pixel(side ? 6 : 7, 15, 2, 1, dark)
      pixel(side ? -3 : -6, 19, 1, 1, dark)
      if (!side) pixel(5, 19, 1, 1, dark)
    }
  } else if (index === 9) {
    // Apple-shaped cap, leaf and a tied ponytail.
    pixel(-7, 4, 5, 1, ink)
    pixel(2, 4, 5, 1, ink)
    rows(5, ink, [
      [-9, 18],
      [-10, 20],
      [-11, 22],
      [-11, 22],
      [-10, 20],
      [-9, 18],
    ])
    rows(5, '#d84b3a', [
      [-7, 5],
      [-8, 16],
      [-9, 18],
      [-10, 20],
      [-9, 18],
    ])
    pixel(2, 5, 5, 1, '#d84b3a')
    pixel(-6, 6, 4, 1, '#ff9573')
    pixel(-8, 7, 3, 1, '#ff9573')
    pixel(-8, 9, 16, 1, '#a63637')
    pixel(-1, 2, 2, 4, dark)
    pixel(1, 2, 5, 3, ink)
    pixel(2, 1, 3, 1, ink)
    pixel(2, 2, 3, 2, '#7fb64d')
    pixel(2, 2, 2, 1, '#c5df6e')
    const tail = side ? 8 : 7
    bordered(tail, 15, 5, 8, hair)
    pixel(tail + 1, 16, 3, 2, trim)
    pixel(tail + 1, 19, 2, 2, light)
    pixel(tail + 1, 23, 3, 2, dark)
    pixel(tail + 1, 25, 2, 1, ink)
    if (!back) {
      pixel(side ? -8 : -6, 12, 5, 2, hair)
      pixel(side ? -8 : -6, 12, 3, 1, light)
      pixel(side ? -5 : -3, 14, 2, 1, hair)
    }
  }

  if (index === 1 || index === 5) {
    // Loose locks stay behind the face when turning.
    for (const x of side ? [7] : [-10, 7]) {
      bordered(x, 18, 4, 7, dark)
      pixel(x + 1, 19, 2, 4, hair)
      pixel(x + 1, 20, 1, 1, light)
      pixel(x + 1, 24, 2, 2, ink)
      pixel(x + 1, 23, 2, 1, trim)
    }
  }
  if (!back && !side && index === 2) {
    bordered(2, 26, 7, 7, '#a65545')
    pixel(4, 27, 4, 1, cream)
    pixel(4, 29, 2, 1, trim)
  }
  ctx.restore()
}

function canvas(width: number, height: number) {
  const result = document.createElement('canvas')
  result.width = width
  result.height = height
  return result
}

export function makeResidentSheet(index: number): HTMLCanvasElement {
  const sheet = canvas(frameWidth * 4, frameHeight * 4)
  const ctx = sheet.getContext('2d')!
  for (let direction = 0; direction < 4; direction++) {
    for (let frame = 0; frame < 4; frame++) {
      ctx.save()
      ctx.translate(frame * frameWidth, direction * frameHeight)
      drawFrame(ctx, index, direction, frame)
      ctx.restore()
    }
  }
  return sheet
}

export function makePortrait(index: number): HTMLCanvasElement {
  const portrait = canvas(32, 32)
  drawFrame(portrait.getContext('2d')!, index, 0, 0)
  return portrait
}
