// Original low-resolution HUD icons share the residents' palette.
const colors: Record<string, string> = {
  k: '#4a3023',
  b: '#925337',
  t: '#ce8648',
  o: '#edaa48',
  y: '#ffdb75',
  w: '#fff4ce',
  r: '#bb4835',
  p: '#f37753',
  h: '#ffac74',
  l: '#c1dc76',
  g: '#65a15a',
  d: '#326251',
  v: '#596191',
  a: '#61b9c3',
  s: '#b9e8de',
  m: '#774441',
  i: '#fcce99',
}
const icons: Record<string, string[]> = {
  house: [
    '                 kk       ',
    '               kkggk      ',
    '          kk  kglggk      ',
    '         kkkk  kdkk  kk   ',
    '        khppykkdk  kglgk  ',
    '       khppprrkk  kglggk  ',
    '      khpppprrrkkkkdggk   ',
    '     khppprppprrkkktkk    ',
    '    khppprrpppprrrktk     ',
    '   khprprrrprpprrrrkk     ',
    '  khprryyyyrrrrprrrrk     ',
    ' khrkkwwwwwwkrrrrrrrrk    ',
    'krrkwwwwwwwwwkrrrrrrrrk   ',
    ' kkwwktttkwwwwkkkkkkkk    ',
    '  kwwkaskkwwwwkyyyyyk     ',
    '  kwwkavkkwwwwkykkkyk     ',
    '  kwwkkkkkwwwwkykaskk     ',
    '  kwwwwwwwwwwwkykavkk kgk ',
    '  kwwkbbbkwwwwkykkkykklggk',
    ' kggkkbttkwwwwkyyyykglggdk',
    'klgggkbtykwwkkgkkgkglgddk ',
    'kggddkbttkwkllgggldgggdk  ',
    ' kkkkkkkkkkkddddddkkkkk   ',
  ],
  letter: [
    '        kk          ',
    '       kyyk         ',
    '      kywwyk        ',
    ' kkkkkkkkkkkkkkkkkk ',
    ' kbwwwwwwwwwwwwwwbk ',
    ' kowbwwwwwwwwwwbwok ',
    ' kyowbwwwwwwwwbwoyk ',
    ' kyyowbwwwwwwbwoyyk ',
    ' kyyyowbwwwwbwoyyyk ',
    ' kyyyyoorrroooyyyyk ',
    ' kyyyoorkprrooyyyyk ',
    ' kyyobbrrrrrbbooyyk ',
    ' kyobyyorrroyybooyk ',
    ' kobyyyyyyyyyyyybok ',
    ' kttttttttttttttttk ',
    '  kkkkkkkkkkkkkkkk  ',
  ],
  sun: [
    '        k        ',
    '       kyk       ',
    '  kk   kok   kk  ',
    '  kyk   k   kyk  ',
    '   kk kkkkk kk   ',
    '     kowyyok     ',
    '    kowyyyyok    ',
    ' kk kywyyyyok kk ',
    'kyokkyyyyyyokkoyk',
    ' kk koyyyyyok kk ',
    '    kooyyyook    ',
    '     koooook     ',
    '   kk kkkkk kk   ',
    '  kyk   k   kyk  ',
    '  kk   kok   kk  ',
    '       kyk       ',
    '        k        ',
  ],
  moon: [
    '     kkkk       ',
    '    kyyok    k  ',
    '   kywok    kyk ',
    '  kywyyk     k  ',
    '  kywyyk        ',
    ' kyyyyyk        ',
    ' kyyyyyok   k   ',
    ' kyyoyyyok  y   ',
    ' koyyyyyyokk kk ',
    '  koyyyyyyyykok ',
    '  kooyyyyyyyok  ',
    '   kooyyyyook   ',
    '    kkoooook    ',
    '      kkkkk     ',
  ],
  map: [
    '    kk        kkk ',
    '  kkyykk    kkwwk ',
    'kkwwylggkkkkwwyykk',
    'kwyyglggkwwkyyglgk',
    'kwslgggdkppkllgggk',
    'kwsagglkphprklgglk',
    'kysaagykpwrpkggggk',
    'kyysasykrprrkgglyk',
    'kglgsaskkrrkkyywwk',
    'kgglysaakrkkyyaglk',
    'kglggkyskkykaaaglk',
    'kgyyykwwsaakslggdk',
    'kywwkkytwsskglgdkk',
    'kwkk  kkwwskykkk  ',
    'kk      kkykk     ',
    '          kk      ',
  ],
  people: [
    '          kkkkk   ',
    '         kggllgk  ',
    '    kkkkkgggggggk ',
    '   koyyyokddddddk ',
    '  koyhyyookiikibk ',
    '  kootttttkiikibk ',
    ' kktkaskaskkiibk  ',
    ' kbikkkkkikkkkgkk ',
    ' kbikiikibkllgglgk',
    '  kiiiiiiikgggggdk',
    '   kkiiiikkdkkkkk ',
    '  kgdkkkkdgk      ',
    ' kglggyygglgk     ',
    ' kggggyyggggk     ',
    ' kddggyyggddk     ',
    '  kkkkkkkkkk      ',
  ],
  book: [
    '    kkkkkkkkkkk  ',
    '   kwwwwwwwwwkk  ',
    '  kwkkkkkkkkkhk  ',
    '  kkprrrrrrrrkk  ',
    '  krkppppppprkk  ',
    '  krkprrrrrrrkk  ',
    '  krkproyyorrkk  ',
    '  krkprowyorrkk  ',
    '  krkprrrrrrrkk  ',
    '  krkppppppprkk  ',
    '  krkprrrrrrrkk  ',
    '  krkrrrrrrrrkk  ',
    '  kkkkkkkkkkkbk  ',
    '  kwwwwwwwwwkik  ',
    '  kyyygdyyyykk   ',
    '   kkkggkkkkk    ',
    '      dd         ',
  ],
  heart: [' kk  kk ', 'kppkkppk', 'kpwppppk', 'kppppprk', ' kppprk ', '  kprk  ', '   kk   '],
}
export function pixel(key: string) {
  const c = document.createElement('canvas'),
    rows = icons[key]
  c.width = Math.max(...rows.map((r) => r.length))
  c.height = rows.length
  const ctx = c.getContext('2d')!
  rows.forEach((row, y) =>
    [...row].forEach((char, x) => {
      if (colors[char]) {
        ctx.fillStyle = colors[char]
        ctx.fillRect(x, y, 1, 1)
      }
    }),
  )
  return c
}
const lines: Record<string, string> = {
  plus: 'M5 12h14M12 5v14',
  minus: 'M5 12h14',
  close: 'M6 6l12 12M6 18L18 6',
  aim: 'M12 2v3m0 14v3M2 12h3m14 0h3M19 12a7 7 0 1 1-14 0a7 7 0 1 1 14 0M12 11v2',
  expand: 'M4 9V4h5m6 0h5v5m0 6v5h-5M9 20H4v-5',
  shrink: 'M4 9h5V4m6 0v5h5m0 6h-5v5m-6 0v-5H4',
  down: 'M5 9l7 7 7-7',
  right: 'M9 5l7 7-7 7',
  pause: 'M7.5 5v14M16.5 5v14',
  play: 'M7 5v14l12-7Z',
  tick: 'M4 13l5 5L20 6',
}
export function icon(key: string) {
  return (
    '<svg aria-hidden="true" viewBox="0 0 24 24"><path stroke="currentColor" stroke-width="' +
    (key === 'pause' ? 4.5 : 2.7) +
    '" fill="' +
    (key === 'play' ? 'currentColor' : 'none') +
    '" stroke-linecap="round" stroke-linejoin="round" d="' +
    lines[key] +
    '"/></svg>'
  )
}
