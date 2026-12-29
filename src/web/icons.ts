const paths: Record<string, string> = {
  plus: 'M5 12h14M12 5v14',
  minus: 'M5 12h14',
  close: 'M6 6l12 12M6 18L18 6',
  aim: 'M12 2v3m0 14v3M2 12h3m14 0h3M19 12a7 7 0 1 1-14 0a7 7 0 1 1 14 0M12 11v2',
  expand: 'M4 9V4h5m6 0h5v5m0 6v5h-5M9 20H4v-5',
  shrink: 'M4 9h5V4m6 0v5h5m0 6h-5v5m-6 0v-5H4',
  down: 'M5 9l7 7 7-7',
  right: 'M9 5l7 7-7 7',
  pause: 'M8 5v14M16 5v14',
  play: 'M7 5v14l12-7Z',
  tick: 'M4 13l5 5L20 6',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  moon: 'M20.5 15A9 9 0 0 1 9 3.5 9 9 0 1 0 20.5 15ZM17 3v5m-2.5-2.5h5',
  map: 'M2.5 5.5l6.3-2.4 6.4 2.4 6.3-2.4v15.4l-6.3 2.4-6.4-2.4-6.3 2.4ZM8.8 3.1v15.4m6.4-13v15.4',
  people:
    'M14 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM2.5 20a7.5 6 0 0 1 15 0M16 4.5a3.7 3.7 0 0 1 0 7M17.5 14.5a6 5 0 0 1 4 5.5',
  book: 'M5 3h14v18H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2M4 19a2 2 0 0 1 2-2h13M9 7h6m-6 4h4',
  plug: 'M9 2v5m6-5v5M5 7h14M6.5 7v4a5.5 5.5 0 0 0 11 0V7M12 16.5V19a3 3 0 0 1-3 3H6',
  letter: 'M3 5h18v14H3ZM3 6l9 7 9-7M3 18l6-7m12 7-6-7',
  heart: 'M12 21C8 17 2 13 2 8.5A5.5 5.5 0 0 1 12 5a5.5 5.5 0 0 1 10 3.5C22 13 16 17 12 21Z',
  // The clock tower and its two wings echo the town hall on the square.
  house:
    'M2 35h36M4 35V22h10m12 0h10v13M3 22l4-7h7m12 0h7l4 7M14 35V11h12v24M13 11l7-9 7 9M20 2V1M23.5 17a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0ZM20 15v2l1.5 1M17 35v-6a3 3 0 0 1 6 0v6M8 26v4m3-4v4m18-4v4m3-4v4M14 23h12M5 38h30',
}

export function icon(key: string) {
  const size = key === 'house' ? 40 : 24
  const weight = key === 'pause' ? 3 : key === 'house' ? 1.4 : 1.65
  const fill = key === 'play' || key === 'heart' ? 'currentColor' : 'none'
  return `<svg aria-hidden="true" viewBox="0 0 ${size} ${size}" fill="${fill}" stroke="currentColor" stroke-width="${weight}" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[key]}"/></svg>`
}
