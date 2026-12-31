import { randomBytes } from 'node:crypto'
import type { LiveEvent } from '../shared/events.ts'
import type { EncounterState } from './encounters.ts'
import type { Scenery } from './exploration.ts'
import type { Authority, Result, Scope, Visit, Write } from './policy.ts'

export type Slot = LiveEvent['slot']
export type Visible = {
  kind: 'speech' | 'arrived' | 'departed' | 'notice' | 'line'
  notice_id?: string
  event_id: string
  resident_id: string
  untrusted_name: string
  place_id: string
  sighting?: { text: string; observed_unix_ms: number }
  untrusted_text?: string
  reply_to_event_id?: string
}
type Receipt = { grantId: string; call: Write; result: Result }
export type Resident = {
  slot: Slot
  name: string
  authority: Authority
  visit: Visit | null
  receipts: Map<string, Receipt>
  feed: { event: Visible; cursor: string }[]
  trip?: { from: string; to: string; arrival: number; start?: number }
  standing?: number
  talking?: { until: number; index?: number }
  wait?: { until: number; finish: () => void }
  lastSaid: number
  reads: number[]
}
type StoredResident = Omit<Resident, 'wait' | 'receipts' | 'lastSaid'> & {
  receipts: [string, Receipt][]
  lastSaid: number | null
}
export type WorldSnapshot = { events: LiveEvent[]; residents: StoredResident[]; scenery?: Scenery; shared?: EncounterState }

export function storeResident({ wait: _wait, receipts, lastSaid, ...state }: Resident): StoredResident {
  return { ...state, receipts: [...receipts], lastSaid: Number.isFinite(lastSaid) ? lastSaid : null }
}

export function restoreResident(state: StoredResident): Resident {
  return { ...state, receipts: new Map(state.receipts), lastSaid: state.lastSaid ?? -Infinity }
}

export const id = (prefix: string) => prefix + '_' + randomBytes(18).toString('base64url')

export const starterNames: readonly string[] = ['阿木', '小夏', '墨墨']
export const residentName = (slot: Slot) => starterNames[slot] ?? '居民 ' + (slot + 1)

export function makeResident(slot: Slot, validUntilMs: number, granted: readonly Scope[], name = residentName(slot)): Resident {
  return {
    slot,
    name,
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

export function createVisit(authority: Authority): Visit {
  const { grantId, ownerId, clientId, residentId, townId, validUntilMs } = authority
  const placeId = 'square:fountain'
  return {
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
    speechLeft: authority.scopes.includes('town:say') ? 15 : 0,
  }
}

export const budget = (v: Visit) => ({
  actions_left: v.actionsLeft,
  speech_left: Math.min(v.speechLeft, v.actionsLeft),
})
export const person = (r: Resident) => ({ resident_id: r.authority.residentId, untrusted_name: r.name })
export const here = (r: Resident, place: string) => r.visit && !r.visit.closed && r.visit.placeId === place
export const cursor = (r: Resident) => r.feed.at(-1)!.cursor
