type BaseEvent = { id: number; ts: number; slot: number; name: string; place: string }
export type LiveAction =
  | { kind: 'enter' | 'arrive'; sighting?: string }
  | { kind: 'leave' }
  | { kind: 'say'; text: string }
  | { kind: 'response'; speaker: string; text: string }
  | { kind: 'move'; from: string; place: string; arrival: number }
  | { kind: 'notice'; notice_id: string; title: string; text: string }
  | { kind: 'line'; notice_id: string; text: string }
export type LiveEvent = BaseEvent & LiveAction
export type Snapshot = { now: number; events: LiveEvent[] }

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
