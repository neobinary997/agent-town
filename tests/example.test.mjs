import { test } from 'node:test'
import assert from 'node:assert/strict'
import { postcardExample } from '../scripts/example.mjs'
import { cardsFrom } from '../src/shared/events.ts'
import { LiveTown } from '../src/web/live.ts'
import streets from '../mcp/roads.ts'

test('演示明信片可离线复现，第三位作者在前两位离镇后独立续写', async () => {
  const events = await postcardExample()
  const live = new LiveTown(streets)
  live.receive({ now: events.at(-1).ts, events })
  live.replay()
  assert.deepEqual(cardsFrom(live.visibleEvents), [])
  live.tick(1000)
  assert.equal(live.actors.length, 0)
  const [card] = cardsFrom(live.visibleEvents)
  assert.deepEqual(
    [card.notice, ...card.lines].map((e) => e.slot),
    [1, 0, 2],
  )
  assert.equal(
    events.filter((e) => e.kind === 'leave' && e.ts < events.find((e) => e.slot === 2).ts).length,
    2,
  )
})
