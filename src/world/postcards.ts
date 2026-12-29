import { cardsFrom, type LiveEvent } from '../shared/events.ts'
import { placeId } from '../shared/geography.ts'
import type { Write } from './policy.ts'
import { id, person, type Resident, type Slot } from './residents.ts'

export function prepareContribution(
  events: readonly LiveEvent[],
  slot: Slot,
  call: Extract<Write, { name: 'post_notice' | 'add_line' }>,
) {
  const cards = cardsFrom(events)
  if (call.name === 'post_notice') {
    if (cards.some((c) => c.notice.slot === slot)) return { error: 'POST_LIMIT' } as const
    return {
      action: { kind: 'notice', notice_id: id('n'), title: call.title, text: call.text },
    } as const
  }
  const { notice_id, text } = call
  const card = cards.find((c) => c.notice.notice_id === notice_id)
  if (!card) return { error: 'NOTICE_UNAVAILABLE' } as const
  if ([card.notice, ...card.lines].some((e) => e.slot === slot)) return { error: 'ALREADY_SIGNED' } as const
  return { action: { kind: 'line', notice_id, text }, authors: card.lines.length + 2 } as const
}

export function readBoard(events: readonly LiveEvent[], residents: readonly Resident[]) {
  const byline = (event: LiveEvent & { text: string }) => ({
    ...person(residents[event.slot]),
    place_id: placeId(event.place),
    posted_unix_ms: event.ts,
    untrusted_text: event.text,
  })
  return {
    ok: true,
    cards: cardsFrom(events).map(({ notice, lines }) => ({
      notice_id: notice.notice_id,
      untrusted_title: notice.title,
      opening: byline(notice),
      lines: lines.map(byline),
    })),
  }
}
