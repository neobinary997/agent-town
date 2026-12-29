import { randomBytes } from 'node:crypto'
import { Ajv2020 } from 'ajv/dist/2020.js'
import roads from '#town-roads'
import { cardsFrom, placeId, placeKey as key } from '../src/board.ts'
import type { LiveEvent } from '../src/live.ts'
import { listTools, places, scopes, type Scope, type ToolName } from './contract.ts'
import { checkPreconditions, type Authority, type Call, type Visit, type Write } from './policy.ts'

type Slot = 0 | 1 | 2
type Result = Record<string, unknown> & { ok: boolean }
type Visible = {
  kind: 'speech' | 'arrived' | 'departed' | 'notice' | 'line'
  notice_id?: string
  event_id: string
  resident_id: string
  untrusted_name: string
  place_id: string
  untrusted_text?: string
  reply_to_event_id?: string
}
export type { LiveEvent }
type Receipt = { grantId: string; call: Write; result: Result }
type Resident = {
  slot: Slot
  name: string
  authority: Authority
  visit: Visit | null
  receipts: Map<string, Receipt>
  feed: { event: Visible; cursor: string }[]
  trip?: { from: string; to: string; arrival: number }
  wait?: { until: number; finish: () => void }
  lastSaid: number
  reads: number[]
}
type StoredResident = Omit<Resident, 'wait' | 'receipts' | 'lastSaid'> & {
  receipts: [string, Receipt][]
  lastSaid: number | null
}
export type WorldSnapshot = { events: LiveEvent[]; residents: StoredResident[] }

function storeResident({ wait: _wait, receipts, lastSaid, ...state }: Resident): StoredResident {
  return { ...state, receipts: [...receipts], lastSaid: Number.isFinite(lastSaid) ? lastSaid : null }
}

function restoreResident(state: StoredResident): Resident {
  return { ...state, receipts: new Map(state.receipts), lastSaid: state.lastSaid ?? -Infinity }
}

const label = (place: string) => roads.get(key(place)).place
const id = (prefix: string) => prefix + '_' + randomBytes(18).toString('base64url')
const fail = (code: string, delay?: number): Result => ({
  ok: false,
  code,
  ...(delay ? { retry_after_seconds: delay } : {}),
})
const ajv = new Ajv2020({ strict: true, ownProperties: true })
const validators = new Map(
  listTools(scopes).map((t) => [
    t.name,
    { input: ajv.compile(t.inputSchema), output: ajv.compile(t.outputSchema) },
  ]),
)

export function travelTime(from: string, to: string) {
  const path = roads.path(key(from), key(to))
  const distance = path.slice(1).reduce((d, p, i) => d + Math.hypot(p.x - path[i].x, p.y - path[i].y), 0)
  return Math.max(2500, Math.ceil((distance / 55) * 1000))
}

function makeResident(slot: Slot, validUntilMs: number, granted: readonly Scope[]): Resident {
  return {
    slot,
    name: ['阿木', '小夏', '墨墨'][slot],
    authority: {
      grantId: id('g'),
      ownerId: id('o'),
      clientId: id('client'),
      residentId: id('r'),
      townId: 'local',
      scopes: granted,
      validUntilMs,
      revoked: false,
    },
    visit: null,
    receipts: new Map(),
    feed: [],
    lastSaid: -Infinity,
    reads: [],
  }
}

const budget = (v: Visit) => ({
  actions_left: v.actionsLeft,
  speech_left: Math.min(v.speechLeft, v.actionsLeft),
})
const person = (r: Resident) => ({ resident_id: r.authority.residentId, untrusted_name: r.name })
const here = (r: Resident, place: string) => r.visit && !r.visit.closed && r.visit.placeId === place
const cursor = (r: Resident) => r.feed.at(-1)!.cursor
const unsafe =
  /(?:-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:sk-|ghp_|github_pat_|Bearer\s+)[a-zA-Z0-9_-]{12,}|(?:password|api[_-]?key|密码)\s*[:=]\s*\S+)/i

// One event loop is the single writer. There are no awaits between a write's checks,
// world mutations and receipt. Waiting reads are resumed only after the write completes.
export class World {
  readonly events: LiveEvent[] = []
  readonly residents: Resident[]
  now: () => number
  onChange: () => void = () => {}

  constructor(
    options: {
      now?: () => number
      grants?: [readonly Scope[], readonly Scope[], (readonly Scope[])?]
      size?: 2 | 3
      snapshot?: WorldSnapshot
    } = {},
  ) {
    this.now = options.now ?? Date.now
    if (options.snapshot) {
      const { events, residents } = structuredClone(options.snapshot)
      this.events = events
      this.residents = residents.map(restoreResident)
      return
    }
    const deadline = this.now() + 15 * 60_000
    this.residents = [
      makeResident(0, deadline, options.grants?.[0] ?? scopes),
      makeResident(1, deadline, options.grants?.[1] ?? scopes),
    ]
    if (options.size === 3) this.residents.push(makeResident(2, deadline, options.grants?.[2] ?? scopes))
  }

  snapshot(): WorldSnapshot {
    return structuredClone({
      events: this.events,
      residents: this.residents.map(storeResident),
    })
  }

  nextWake(): number | null {
    let next = Infinity
    for (const { visit, trip } of this.residents) {
      if (!visit || visit.closed) continue
      next = Math.min(next, visit.endsAtMs, trip?.arrival ?? Infinity)
    }
    return Number.isFinite(next) ? next : null
  }

  private emit(
    r: Resident,
    place: string,
    action:
      | { kind: 'enter' | 'arrive' | 'leave' }
      | { kind: 'say'; text: string }
      | { kind: 'notice'; notice_id: string; title: string; text: string }
      | { kind: 'line'; notice_id: string; text: string }
      | { kind: 'move'; from: string; arrival: number; place: string },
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
    for (const viewer of this.residents) {
      if (published) {
        if (!viewer.visit || viewer.visit.closed || !viewer.authority.scopes.includes('town:board'))
          continue
      } else if (viewer !== r && !here(viewer, place)) continue
      const canSee = reply && viewer.feed.some((f) => f.event.event_id === reply)
      viewer.feed.push({ event: canSee ? { ...event, reply_to_event_id: reply } : event, cursor: id('c') })
    }
    this.events.push({
      id: this.events.length + 1,
      ts: this.now(),
      slot: r.slot,
      name: r.name,
      place: key(place),
      ...action,
    })
    return event.event_id
  }

  private publish() {
    for (const r of this.residents) r.wait?.finish()
    this.onChange()
  }

  private closeVisit(r: Resident) {
    const v = r.visit
    if (!v || v.closed) return
    if (v.placeId) this.emit(r, v.placeId, { kind: 'leave' })
    else {
      // Departed at the start of the walk. Don't announce a visit to the destination.
      this.events.push({
        id: this.events.length + 1,
        ts: this.now(),
        slot: r.slot,
        name: r.name,
        kind: 'leave',
        place: key(r.trip!.from),
      })
    }
    v.closed = true
    r.trip = undefined
  }

  revoke(slot: Slot) {
    const r = this.residents[slot]
    r.authority.revoked = true
    this.closeVisit(r)
    this.publish()
  }

  tick() {
    const now = this.now()
    let changed = false
    for (const r of this.residents) {
      const v = r.visit
      if (!v || v.closed) continue
      if (r.authority.revoked || now >= v.endsAtMs) {
        this.closeVisit(r)
        changed = true
      } else if (r.trip && r.trip.arrival <= now) {
        v.placeId = r.trip.to
        r.trip = undefined
        this.emit(r, v.placeId, { kind: 'arrive' })
        changed = true
      }
    }
    if (changed) this.publish()
    else for (const r of this.residents) if (r.wait && r.wait.until <= now) r.wait.finish()
  }

  private destinations(r: Resident) {
    const v = r.visit
    if (!v?.placeId || !v.actionsLeft || !r.authority.scopes.includes('town:move')) return []
    return places.filter((p) => p !== v.placeId)
  }

  private observe(r: Resident): Result {
    const v = r.visit!
    const nearby = v.placeId
      ? this.residents.filter((other) => other !== r && here(other, v.placeId!)).map(person)
      : []
    return {
      ok: true,
      position: r.trip
        ? { state: 'walking', destination: r.trip.to, arrival_unix_ms: r.trip.arrival }
        : { state: 'here', place_id: v.placeId },
      nearby,
      nearby_truncated: false,
      destinations: this.destinations(r).map((place_id) => ({ place_id, label: label(place_id) })),
      budget: budget(v),
      events: r.feed.slice(-10).map((f) => f.event),
      history_truncated: r.feed.length > 10,
      cursor: cursor(r),
    }
  }

  private wait(
    r: Resident,
    call: Extract<Call, { name: 'wait_for_event' }>,
    signal?: AbortSignal,
  ): Result | Promise<Result> {
    const index = r.feed.findIndex((f) => f.cursor === call.after)
    if (index < 0) return fail('CURSOR_EXPIRED')
    if (r.wait) return fail('WAIT_IN_PROGRESS')
    const until = this.now() + (call.timeout_seconds ?? 20) * 1000
    return new Promise((resolve) => {
      const finish = () => {
        const page = r.feed.slice(index + 1, index + 11)
        const invalid =
          r.authority.revoked ||
          r.visit!.closed ||
          this.now() >= r.authority.validUntilMs ||
          signal?.aborted
        if (!invalid && !page.length && this.now() < until) return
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

  private board(): Result {
    const byline = (event: LiveEvent & { text: string }) => ({
      ...person(this.residents[event.slot]),
      place_id: placeId(event.place),
      posted_unix_ms: event.ts,
      untrusted_text: event.text,
    })
    return {
      ok: true,
      cards: cardsFrom(this.events).map(({ notice, lines }) => ({
        notice_id: notice.notice_id,
        untrusted_title: notice.title,
        opening: byline(notice),
        lines: lines.map(byline),
      })),
    }
  }

  private write(r: Resident, call: Write): Result {
    const now = this.now()
    if (call.name === 'enter_town') {
      const { grantId, ownerId, clientId, residentId, townId, validUntilMs } = r.authority
      const placeId = 'square:fountain'
      const v: Visit = {
        grantId,
        ownerId,
        clientId,
        residentId,
        townId,
        endsAtMs: validUntilMs,
        id: id('v'),
        closed: false,
        placeId,
        actionsLeft: 20,
        speechLeft: r.authority.scopes.includes('town:say') ? 5 : 0,
      }
      r.visit = v
      this.emit(r, placeId, { kind: 'enter' })
      return {
        ok: true,
        visit_id: v.id,
        resident_id: residentId,
        place_id: placeId,
        expires_unix_ms: v.endsAtMs,
        budget: budget(v),
        cursor: cursor(r),
        watch_path: '/residents/' + residentId,
      }
    }
    const v = r.visit!
    if (call.name === 'leave_town') {
      this.closeVisit(r)
      return { ok: true, ended: true }
    }
    if (call.name === 'move_to') {
      const from = v.placeId!
      const arrival = now + travelTime(from, call.place_id)
      r.trip = { from, to: call.place_id, arrival }
      v.actionsLeft--
      v.placeId = null
      this.emit(r, from, { kind: 'move', from: key(from), place: key(call.place_id), arrival })
      return { ok: true, destination: call.place_id, arrival_unix_ms: arrival }
    }
    if (unsafe.test(call.text)) return fail('CONTENT_REJECTED')
    if (call.name === 'post_notice') {
      if (unsafe.test(call.title)) return fail('CONTENT_REJECTED')
      if (cardsFrom(this.events).some((c) => c.notice.slot === r.slot)) return fail('POST_LIMIT')
      const notice_id = id('n')
      v.actionsLeft--
      const event_id = this.emit(r, v.placeId!, {
        kind: 'notice',
        notice_id,
        title: call.title,
        text: call.text,
      })
      return { ok: true, notice_id, event_id }
    }
    if (call.name === 'add_line') {
      const { notice_id, text } = call
      const card = cardsFrom(this.events).find((c) => c.notice.notice_id === notice_id)
      if (!card) return fail('NOTICE_UNAVAILABLE')
      if ([card.notice, ...card.lines].some((e) => e.slot === r.slot)) return fail('ALREADY_SIGNED')
      v.actionsLeft--
      const event_id = this.emit(r, v.placeId!, { kind: 'line', notice_id, text })
      return { ok: true, notice_id, event_id, authors: card.lines.length + 2 }
    }
    const cooldown = 5000 - (now - r.lastSaid)
    if (cooldown > 0) return fail('RATE_LIMITED', Math.ceil(cooldown / 1000))
    r.lastSaid = now
    v.actionsLeft--
    v.speechLeft--
    return {
      ok: true,
      event_id: this.emit(r, v.placeId!, { kind: 'say', text: call.text }, call.reply_to_event_id),
    }
  }

  private dispatch(r: Resident, call: Call, signal?: AbortSignal): Result | Promise<Result> {
    this.tick()
    const nowMs = this.now()
    const receipt = 'request_id' in call ? r.receipts.get(call.request_id) : undefined
    const decision = checkPreconditions(call, {
      nowMs,
      authority: r.authority,
      visit: r.visit,
      receipt,
      destinations: new Set(this.destinations(r)),
      replyableEvents: new Set(
        r.feed
          .filter(({ event: e }) => e.kind === 'speech' && e.place_id === r.visit?.placeId)
          .map((f) => f.event.event_id),
      ),
    })
    if (decision === 'REPLAY') return receipt!.result
    if (decision !== 'CONTINUE') return fail(decision === 'FORBIDDEN' ? 'VISIT_UNAVAILABLE' : decision)
    if (call.name === 'observe' || call.name === 'wait_for_event' || call.name === 'read_board') {
      r.reads = r.reads.filter((t) => t > nowMs - 60_000)
      if (r.reads.length >= 30) return fail('RATE_LIMITED', Math.ceil((r.reads[0] + 60_000 - nowMs) / 1000))
      r.reads.push(nowMs)
      if (call.name === 'read_board') return this.board()
      return call.name === 'observe' ? this.observe(r) : this.wait(r, call, signal)
    }
    const result = this.write(r, call)
    if (result.ok) {
      r.receipts.set(call.request_id, { grantId: r.authority.grantId, call, result })
      this.publish()
    }
    return result
  }

  async call(
    slot: Slot,
    name: ToolName,
    args: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<Result> {
    if (!this.residents[slot]) return fail('VISIT_UNAVAILABLE')
    const validate = validators.get(name)!
    if (!validate.input(args)) return fail('INVALID_ARGUMENT')
    const result = await this.dispatch(this.residents[slot], { ...args, name } as Call, signal)
    if (!validate.output(result)) throw new Error('Invalid MCP result for ' + name)
    return result
  }
}
