import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import type { World } from '../mcp/world.ts'
import { residentName, starterNames, type Slot } from '../src/world/residents.ts'

export const roomName = 'managed:residents'
export const residentToken = /^town_res_[A-Za-z0-9_-]{43}$/
const sessionName = '__Host-town-admin'
const lifetime = 30 * 60
const retention = 7 * 86400_000
const random = () => randomBytes(32).toString('base64url')
const digest = (s: string) => createHash('sha256').update(s).digest('hex')

export const privateHeaders = {
  'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
}
export const fail = (status: number) =>
  new Response(null, {
    status,
    headers: { ...privateHeaders, ...(status === 401 ? { 'WWW-Authenticate': 'Bearer' } : {}) },
  })

export function matches(value: string | undefined, secret: string) {
  if (!value || !secret || secret.length < 24 || value.length !== secret.length ||
      !/^[A-Za-z0-9_-]+$/.test(value) || !/^[A-Za-z0-9_-]+$/.test(secret)) return false
  return timingSafeEqual(Buffer.from(value), Buffer.from(secret))
}

export function bearer(req: Request) {
  return req.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+)$/i)?.[1]
}

export function adminCookie(req: Request) {
  return req.headers.get('Cookie')?.split(/;\s*/).find(c =>
    c.startsWith(sessionName + '='))?.slice(sessionName.length + 1)
}

export function loginValid(req: Request, hash: string) {
  const key = bearer(req)
  return !!key && /^town_admin_[A-Za-z0-9_-]{43}$/.test(key) && matches(digest(key), hash)
}

type Session = { hash: string; until: number; binding: string }
type Seat = { name?: string; hash: string | null; issuedAt: number } | null
type Registry = { shared?: boolean; revision: string; seats: Seat[]; purgeAt: number | null }
const empty = (): Registry => ({ shared: true, revision: random(), seats: starterNames.map(() => null), purgeAt: null })
// Older registries only stored hashes for the starter residents.
const seatName = (seat: Seat, slot: Slot) => seat?.name ?? residentName(slot)

// Runs synchronously inside the managed Square. Only the issuing response has the raw token.
export class Administration {
  private readonly kv: SyncKvStorage
  private readonly binding: string
  private readonly slots = new Map<string, Slot>()
  private registry: Registry
  constructor(kv: SyncKvStorage, adminHash: string) {
    this.kv = kv
    this.binding = digest(adminHash)
    this.registry = kv.get<Registry>('registry') ?? empty()
    this.registry.seats.forEach((key, slot) => {
      if (key?.hash) this.slots.set(key.hash, slot)
    })
  }

  // A registry issued before the public homepage stays private for its entire round.
  get shared() {
    return this.registry.shared === true || this.registry.purgeAt === null
  }

  get names() {
    return this.registry.seats.map(seatName)
  }

  get purgeAt() {
    return this.registry.purgeAt
  }

  clear() {
    this.kv.delete('registry')
    this.slots.clear()
    this.registry = empty()
  }

  slot(token: string | undefined) {
    if (!token || !this.purgeAt || Date.now() >= this.purgeAt || !residentToken.test(token)) return null
    return this.slots.get(digest(token)) ?? null
  }

  authenticated(req: Request) {
    const cookie = adminCookie(req)
    const session = this.kv.get<Session>('session')
    return !!cookie && !!session && session.binding === this.binding &&
      Date.now() < session.until && matches(digest(cookie), session.hash)
  }

  private status(world?: World) {
    const endsAt = world?.residents[0].authority.validUntilMs ?? null
    const seats = this.registry.seats.map((key, slot) => {
      const visit = world?.residents[slot]?.visit
      const state = !key ? 'free' : !key.hash ? 'revoked' :
        visit?.closed ? 'left' : visit ? 'online' : 'issued'
      return {
        slot, name: seatName(key, slot), state, issuedAt: key?.issuedAt ?? null,
        used: !!visit,
      }
    })
    const round = !endsAt ? 'ready' : endsAt <= Date.now() ? 'ended' : 'active'
    const revision = digest(JSON.stringify([this.registry.revision, round, seats.map(s => s.state)]))
    return { revision, round, shared: this.shared, endsAt, purgeAt: this.purgeAt, seats }
  }

  // The Worker checks the separate login key and same-origin POST before forwarding here.
  handle(req: Request, world: World | undefined, reset: () => void, requestedName: unknown = '') {
    const action = new URL(req.url).pathname.slice('/api/admin/'.length)
    const headers = new Headers(privateHeaders)
    const sessionCookie = (value: string, ttl: number) => {
      headers.set('Set-Cookie', sessionName + '=' + value +
        '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=' + ttl)
    }
    if (action === 'login') {
      const session = 'town_session_' + random()
      this.kv.put<Session>('session', {
        hash: digest(session), until: Date.now() + lifetime * 1000, binding: this.binding,
      })
      sessionCookie(session, lifetime)
      if (!this.purgeAt) this.kv.put('registry', this.registry)
    } else if (!this.authenticated(req)) return fail(401)
    if (action === 'logout') {
      this.kv.delete('session')
      sessionCookie('', 0)
      return new Response(null, { status: 204, headers })
    }
    const current = this.status(world)
    if (action === 'status' || action === 'login') return Response.json(current, { headers })
    if (req.headers.get('If-Match') !== current.revision) return fail(409)
    if (action === 'round') {
      if (current.seats.some(s => s.state === 'online')) return fail(409)
      reset()
      this.kv.put('registry', this.registry)
      return Response.json(this.status(), { headers })
    }

    const add = action === 'add'
    // Old tabs call issue/N and label receipts using only the last digit of N.
    // Keep those requests away from the new credential mutations.
    const match = /^residents\/(0|[1-9]\d*)\/(issue|revoke)$/.exec(action)
    const slot = add ? current.seats.length : Number(match?.[1])
    if (!add && (!Number.isSafeInteger(slot) || slot >= current.seats.length)) return fail(404)
    const key = this.registry.seats[slot]
    let token: string | undefined
    if (add || match?.[2] === 'issue') {
      if (current.round === 'ended' || current.seats[slot]?.used) return fail(409)
      let name = seatName(key, slot)
      if (add) {
        if (typeof requestedName !== 'string') return fail(400)
        name = requestedName.trim().normalize('NFC')
        const taken = new Set(current.seats.map(s => s.name))
        if (!name) {
          let next = slot
          name = residentName(next)
          while (taken.has(name)) name = residentName(++next)
        }
        if ([...name].length > 24 || !/^[\p{L}\p{N}][\p{L}\p{M}\p{N} _·-]*$/u.test(name))
          return fail(400)
        if (taken.has(name)) return fail(422)
      }
      if (this.shared) this.registry.shared = true
      this.registry.purgeAt ??= Date.now() + retention
      if (this.registry.purgeAt <= Date.now()) return fail(409)
      token = 'town_res_' + random()
      const hash = digest(token)
      if (key?.hash) this.slots.delete(key.hash)
      this.registry.seats[slot] = { name, hash, issuedAt: Date.now() }
      this.slots.set(hash, slot)
      if (add) world?.addResident(name)
    } else {
      if (!key?.hash) return fail(409)
      this.slots.delete(key.hash)
      key.hash = null
      if (world?.residents[slot].visit) world.revoke(slot)
    }
    this.registry.revision = random()
    this.kv.put('registry', this.registry)
    return Response.json({ ...this.status(world), token, issuedSlot: token ? slot : undefined }, { headers })
  }
}
