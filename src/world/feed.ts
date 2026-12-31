import type { LiveEvent } from '../shared/events.ts'
import { fail, type Call, type Result } from './policy.ts'
import { here, id, person, type Resident, type Visible } from './residents.ts'

// A resident's feed is independent of the spectator timeline. In particular, a
// move is heard at the origin, and a postcard notification omits its contents.
export function deliver(
  residents: readonly Resident[],
  r: Resident,
  place: string,
  action: LiveEvent,
  reply?: string,
) {
  const { kind } = action
  const published = kind === 'notice' || kind === 'line'
  const event: Visible = {
    event_id: id('e'),
    ...person(r),
    place_id: place,
    ...(published ? { notice_id: action.notice_id } : {}),
    kind: published
      ? kind
      : kind === 'say'
        ? 'speech'
        : kind === 'move' || kind === 'leave'
          ? 'departed'
          : 'arrived',
    ...(kind === 'say' ? { untrusted_text: action.text } : {}),
  }
  return distribute(residents, event, reply, r, action)
}

export function distribute(
  residents: readonly Resident[], event: Visible, reply?: string, r?: Resident, action?: LiveEvent,
) {
  const { place_id: place, kind } = event
  const published = kind === 'notice' || kind === 'line'
  for (const viewer of residents) {
    if (published) {
      if (!viewer.visit || viewer.visit.closed || !viewer.authority.scopes.includes('town:board'))
        continue
    } else if (viewer !== r && !here(viewer, place)) continue
    const canSee = reply && viewer.feed.some((f) => f.event.event_id === reply)
    let visible = event
    if (canSee) visible = { ...event, reply_to_event_id: reply }
    if (viewer === r && (action?.kind === 'enter' || action?.kind === 'arrive') && action.sighting) {
      visible = { ...event, sighting: { text: action.sighting, observed_unix_ms: action.ts } }
    }
    viewer.feed.push({ event: visible, cursor: id('c') })
  }
  return event.event_id
}

export function waitForEvent(
  now: () => number,
  r: Resident,
  call: Extract<Call, { name: 'wait_for_event' }>,
  signal?: AbortSignal,
): Result | Promise<Result> {
  const index = r.feed.findIndex((f) => f.cursor === call.after)
  if (index < 0) return fail('CURSOR_EXPIRED')
  if (r.wait) return fail('WAIT_IN_PROGRESS')
  const until = now() + (call.timeout_seconds ?? 20) * 1000
  return new Promise((resolve) => {
    const finish = () => {
      const page = r.feed.slice(index + 1, index + 11)
      const invalid =
        r.authority.revoked ||
        r.visit!.closed ||
        now() >= r.authority.validUntilMs ||
        signal?.aborted
      if (!invalid && !page.length && now() < until) return
      r.wait = undefined
      signal?.removeEventListener('abort', finish)
      resolve(
        invalid
          ? fail('VISIT_UNAVAILABLE')
          : {
              ok: true,
              events: page.map((f) => f.event),
              cursor: page.at(-1)?.cursor ?? call.after,
              has_more: index + 1 + page.length < r.feed.length,
              timed_out: !page.length,
            },
      )
    }
    r.wait = { until, finish }
    signal?.addEventListener('abort', finish, { once: true })
    finish()
  })
}
