import type { LiveEvent } from './live.ts'

type Notice = Extract<LiveEvent, { kind: 'notice' }>
type Line = Extract<LiveEvent, { kind: 'line' }>
export type Card = { notice: Notice; lines: Line[] }

// The board is a projection of public actions. Chat never becomes a postcard.
export function cardsFrom(events: readonly LiveEvent[]): Card[] {
  const cards = new Map<string, Card>()
  for (const e of events) {
    if (e.kind === 'notice') cards.set(e.notice_id, { notice: e, lines: [] })
    if (e.kind === 'line') cards.get(e.notice_id)?.lines.push(e)
  }
  return [...cards.values()].reverse()
}

export const placeKey = (place: string) => place.replace(/^square:/, '')
export const placeId = (key: string) => (key.includes(':') ? key : 'square:' + key)
