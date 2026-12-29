import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import type { World } from '../mcp/world.ts'
import type { Slot } from '../src/world/residents.ts'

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
type Seat = { hash: string | null; issuedAt: number } | null
type Registry = { revision: string; seats: Seat[]; purgeAt: number | null }
const empty = (): Registry => ({ revision: random(), seats: [null, null, null], purgeAt: null })

// Runs synchronously inside the managed Square. Only the issuing response has the raw token.
export class Administration {
  private readonly kv: SyncKvStorage
  private readonly binding: string
  private registry: Registry
  constructor(kv: SyncKvStorage, adminHash: string) {
    this.kv = kv
    this.binding = digest(adminHash)
    this.registry = kv.get<Registry>('registry') ?? empty()
  }

  get purgeAt() {
    return this.registry.purgeAt
  }

  clear() {
    this.kv.delete('registry')
    this.registry = empty()
  }

  slot(token: string | undefined) {
    if (!token || !this.purgeAt || Date.now() >= this.purgeAt || !residentToken.test(token)) return null
    const hash = digest(token)
    const index = this.registry.seats.findIndex((s) => s?.hash && matches(hash, s.hash))
    return index === -1 ? null : index as Slot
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
        slot, name: ['阿木', '小夏', '墨墨'][slot], state, issuedAt: key?.issuedAt ?? null,
        used: !!visit,
      }
    })
    const round = !endsAt ? 'ready' :
      endsAt <= Date.now() || seats.every(s => s.used && s.state !== 'online') ? 'ended' : 'active'
    const revision = digest(JSON.stringify([this.registry.revision, round, seats.map(s => s.state)]))
    return { revision, round, endsAt, purgeAt: this.purgeAt, seats }
  }

  // The Worker checks the separate login key and same-origin POST before forwarding here.
  handle(req: Request, world: World | undefined, reset: () => void) {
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

    const match = /^(issue|revoke)\/([012])$/.exec(action)
    if (!match) return fail(404)
    const slot = Number(match[2]) as Slot
    const key = this.registry.seats[slot]
    let token: string | undefined
    if (match[1] === 'issue') {
      if (current.round === 'ended' || current.seats[slot].used) return fail(409)
      this.registry.purgeAt ??= Date.now() + retention
      if (this.registry.purgeAt <= Date.now()) return fail(409)
      token = 'town_res_' + random()
      this.registry.seats[slot] = { hash: digest(token), issuedAt: Date.now() }
    } else {
      if (!key?.hash) return fail(409)
      key.hash = null
      if (world?.residents[slot].visit) world.revoke(slot)
    }
    this.registry.revision = random()
    this.kv.put('registry', this.registry)
    return Response.json({ ...this.status(world), token }, { headers })
  }
}
