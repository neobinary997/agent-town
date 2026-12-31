import type { LiveAction, LiveEvent } from '../shared/events.ts'
import { placeKey as key, type Streets } from '../shared/geography.ts'
import { chooseScenery, type Environment, type Scenery } from './exploration.ts'
import { Encounters, plazaFrame } from './encounters.ts'
import { deliver, waitForEvent } from './feed.ts'
import { destinations, travelTime } from './movement.ts'
import { checkPreconditions, fail, scopes, type Call, type Result, type Scope, type Write } from './policy.ts'
import { prepareContribution, readBoard } from './postcards.ts'
import {
  budget, createVisit, cursor, here, makeResident, person, restoreResident, storeResident,
  type Resident, type Slot, type WorldSnapshot,
} from './residents.ts'

export type WorldOptions = {
  now?: () => number
  expiresAt?: number
  grants?: readonly (readonly Scope[])[]
  shared?: boolean
  size?: 2 | 3
  names?: readonly string[]
  snapshot?: WorldSnapshot
  environment?: Environment
}

const unsafe =
  /(?:-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:sk-|ghp_|github_pat_|Bearer\s+)[a-zA-Z0-9_-]{12,}|(?:password|api[_-]?key|密码)\s*[:=]\s*\S+)/i

// One event loop is the single writer. There are no awaits between a write's checks,
// world mutations and receipt. Waiting reads are resumed only after the write completes.
export class WorldEngine {
  readonly events: LiveEvent[] = []
  readonly residents: Resident[]
  now: () => number
  onChange: () => void = () => {}

  private readonly encounters?: Encounters
  private readonly roads: Streets
  private readonly scenery?: Scenery

  constructor(roads: Streets, options: WorldOptions = {}) {
    this.roads = roads
    this.now = options.now ?? Date.now
    if (options.snapshot) {
      const { events, residents, scenery, shared } = structuredClone(options.snapshot)
      this.events = events
      this.residents = residents.map(restoreResident)
      this.scenery = scenery
      if (shared) this.encounters = new Encounters(roads, this.now(), shared)
      return
    }
    if (options.shared) this.encounters = new Encounters(roads, this.now())
    this.scenery = chooseScenery(options.environment)
    const deadline = Math.min(this.now() + 15 * 60_000, options.expiresAt ?? Infinity)
    this.residents = Array.from({ length: options.names?.length ?? options.size ?? 2 }, (_, slot) =>
      makeResident(slot, deadline, options.grants?.[slot] ?? scopes, options.names?.[slot]))
  }

  addResident(name: string) {
    const deadline = this.residents[0].authority.validUntilMs
    this.residents.push(makeResident(this.residents.length, deadline, scopes, name))
    this.onChange()
  }

  plaza() {
    return plazaFrame(this.now(), this.encounters, this.residents)
  }

  snapshot(): WorldSnapshot {
    return structuredClone({
      events: this.events,
      ...(this.encounters && { shared: this.encounters.state }),
      residents: this.residents.map(storeResident),
      ...(this.scenery && { scenery: this.scenery }),
    })
  }

  nextWake(): number | null {
    let next = this.encounters?.nextWake(this.residents) ?? Infinity
    for (const { visit, trip } of this.residents) {
      if (!visit || visit.closed) continue
      next = Math.min(next, visit.endsAtMs, trip?.arrival ?? Infinity)
    }
    return Number.isFinite(next) ? next : null
  }

  private emit(r: Resident, place: string, action: LiveAction, reply?: string, ts = this.now()) {
    if (this.scenery && (action.kind === 'enter' || action.kind === 'arrive')) {
      action = { ...action, sighting: this.scenery[place]?.text ?? '此处暂无特别动静。' }
    }
    const event: LiveEvent = {
      id: this.events.length + 1,
      ts,
      slot: r.slot,
      name: r.name,
      place: key(place),
      ...action,
    }
    this.events.push(event)
    return deliver(this.residents, r, place, event, reply)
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
    // Split the interval before each arrival so late alarms cannot expose earlier speech.
    const active = this.residents.filter(r => r.visit && !r.visit.closed)
    if (this.encounters && active.length) {
      const end = Math.min(now, active[0].visit!.endsAtMs - 1)
      const arrivals = active.filter(r => r.trip && r.trip.arrival <= end)
        .sort((a, b) => a.trip!.arrival - b.trip!.arrival)
      for (const r of arrivals) {
        const { to, arrival } = r.trip!
        this.encounters.advance(arrival - 1, this.residents, this.events)
        r.visit!.placeId = to
        r.trip = undefined
        this.emit(r, to, { kind: 'arrive' }, undefined, arrival)
        changed = true
      }
      changed = this.encounters.advance(end, this.residents, this.events) || changed
    } else if (this.encounters) {
      changed = this.encounters.advance(now, this.residents, this.events)
    }
    for (const r of active) {
      const v = r.visit!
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

  private observe(r: Resident): Result {
    const v = r.visit!
    const sighting = v.placeId && r.feed.filter(({ event }) => event.sighting).at(-1)?.event.sighting
    const nearby = v.placeId
      ? this.residents.filter((other) => other !== r && here(other, v.placeId!)).map(other =>
          this.encounters ? { ...person(other), resident_type: 'agent' } : person(other))
      : []
    if (v.placeId && this.encounters) nearby.push(...this.encounters.nearby(v.placeId, this.now()))
    return {
      ok: true,
      position: r.trip
        ? { state: 'walking', destination: r.trip.to, arrival_unix_ms: r.trip.arrival }
        : { state: 'here', place_id: v.placeId, ...(sighting && { sighting }) },
      nearby: nearby.slice(0, 20),
      nearby_truncated: nearby.length > 20,
      destinations: destinations(r, !!this.encounters).map((place_id) => {
        const label = this.roads.get(key(place_id)).place
        if (!this.scenery) return { place_id, label }
        const description = this.scenery[place_id]?.description
        return {
          place_id,
          label,
          walk_seconds: Math.ceil(travelTime(this.roads, v.placeId!, place_id) / 1000),
          ...(description && { description }),
        }
      }),
      budget: budget(v),
      events: r.feed.slice(-10).map((f) => f.event),
      history_truncated: r.feed.length > 10,
      cursor: cursor(r),
    }
  }

  private write(r: Resident, call: Write): Result {
    const now = this.now()
    if (call.name === 'enter_town') {
      const v = createVisit(r.authority)
      // Keep the same standing position on refresh, even for a sparse seat number.
      if (this.encounters) r.standing = this.residents.filter(other => other.visit).length
      r.visit = v
      const { residentId, placeId } = v
      this.emit(r, placeId!, { kind: 'enter' })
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
      const arrival = now + travelTime(this.roads, from, call.place_id)
      r.trip = { from, to: call.place_id, arrival, ...(this.encounters && { start: now }) }
      delete r.talking
      v.actionsLeft--
      v.placeId = null
      this.emit(r, from, { kind: 'move', from: key(from), place: key(call.place_id), arrival })
      return { ok: true, destination: call.place_id, arrival_unix_ms: arrival }
    }
    if (unsafe.test(call.text)) return fail('CONTENT_REJECTED')
    if (call.name === 'post_notice' || call.name === 'add_line') {
      if (call.name === 'post_notice' && unsafe.test(call.title)) return fail('CONTENT_REJECTED')
      const contribution = prepareContribution(this.events, r.slot, call)
      if (contribution.error) return fail(contribution.error)
      const { action, authors } = contribution
      v.actionsLeft--
      const event_id = this.emit(r, v.placeId!, action)
      return { ok: true, notice_id: action.notice_id, event_id, ...(authors ? { authors } : {}) }
    }
    const cooldown = 5000 - (now - r.lastSaid)
    if (cooldown > 0) return fail('RATE_LIMITED', Math.ceil(cooldown / 1000))
    r.lastSaid = now
    v.actionsLeft--
    v.speechLeft--
    const event_id = this.emit(r, v.placeId!, { kind: 'say', text: call.text }, call.reply_to_event_id)
    this.encounters?.hear(r, v.placeId!, this.roads.get(key(v.placeId!)).place,
      call.text, event_id, now, call.reply_to_event_id)
    return { ok: true, event_id }
  }

  // Accept typed commands only. External callers must validate untrusted input before dispatch.
  dispatch(slot: Slot, call: Call, signal?: AbortSignal): Result | Promise<Result> {
    const r = this.residents[slot]
    if (!r) return fail('VISIT_UNAVAILABLE')
    this.tick()
    const nowMs = this.now()
    const receipt = 'request_id' in call ? r.receipts.get(call.request_id) : undefined
    const decision = checkPreconditions(call, {
      nowMs,
      authority: r.authority,
      visit: r.visit,
      receipt,
      destinations: new Set(destinations(r, !!this.encounters)),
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
      if (call.name === 'read_board') return readBoard(this.events, this.residents)
      return call.name === 'observe' ? this.observe(r) : waitForEvent(this.now, r, call, signal)
    }
    const result = this.write(r, call)
    if (result.ok) {
      r.receipts.set(call.request_id, { grantId: r.authority.grantId, call, result })
      this.publish()
    }
    return result
  }
}
