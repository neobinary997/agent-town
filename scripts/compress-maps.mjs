// Keep editable Tiled assets lossless. Ship only the web copies in Workers and offline builds.
import { execFileSync } from 'node:child_process'
import { places } from '../src/shared/geography.ts'

for (const name of Object.keys(places).flatMap((area) => [area, area + '-night'])) {
  const base = 'public/maps/' + name
  execFileSync('cwebp', [
    '-quiet',
    '-mt',
    '-q',
    '87',
    '-m',
    '5',
    '-sharp_yuv',
    base + '.png',
    '-o',
    base + '.webp',
  ])
}
