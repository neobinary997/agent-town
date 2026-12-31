import { DurableObject } from 'cloudflare:workers'
import { Administration, adminCookie, bearer, fail, loginValid, matches, privateHeaders, residentToken, roomName } from './admin.ts'
import { plazaFrame } from '../src/world/encounters.ts'
import { makeResident } from '../src/world/residents.ts'
import { scopes } from '../src/world/policy.ts'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { containsCredential, createToolServer, forbiddenTool } from '../mcp/tools.ts'
import { World, type WorldSnapshot } from '../mcp/world.ts'

interface Env {
  SQUARE: DurableObjectNamespace<Square>
  TOWN_ADMIN_HASH?: string
  TOWN_TOKEN_A: string
  TOWN_TOKEN_B: string
  TOWN_TOKEN_C: string
  TOWN_WATCH: string
  TOWN_RUN: string
  TOWN_WATCH_UNTIL: string
}

const cookieName = '__Host-town-view'
const encoder = new TextEncoder()
async function readObject(req: Request, limit: number) {
  if (!req.body || !req.headers.get('content-type')?.startsWith('application/json')) return fail(415)
  const reader = req.body.getReader()
  let bytes = 0
  const chunks: Uint8Array[] = []
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    bytes += value.byteLength
    if (bytes > limit) {
      void reader.cancel()
      return fail(413)
    }
    chunks.push(value)
  }
  let body
  try {
    body = JSON.parse(new TextDecoder().decode(Buffer.concat(chunks)))
  } catch {
    return fail(400)
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return fail(400)
  return body
}

export default {
  async fetch(req: Request, env: Env) {
    const url = new URL(req.url)
    const origin = req.headers.get('Origin')
    if (origin !== null && origin !== url.origin) return fail(403)
    if (url.protocol !== 'https:' && url.hostname !== '127.0.0.1' && url.hostname !== 'localhost')
      return fail(403)
    const path = url.pathname
    if (path === '/api/plaza') {
      if (req.method !== 'GET') return fail(405)
      if (!env.TOWN_ADMIN_HASH) return fail(404)
      return env.SQUARE.getByName(roomName).fetch(new Request(url, { signal: req.signal }))
    }
    const token = bearer(req)
    const admin = path.startsWith('/api/admin/')
    const watchManaged = path === '/api/live' && url.searchParams.get('managed') === '1'
    const managed = path === '/mcp' && !!token && residentToken.test(token)
    // A watch_path has no room identifier. If both sessions exist, try the admin room first.
    if (path.startsWith('/residents/') && adminCookie(req) && env.TOWN_ADMIN_HASH) {
      if (req.method !== 'GET') return fail(405)
      const lookup = await env.SQUARE.getByName(roomName).fetch(url, {
        headers: { Cookie: req.headers.get('Cookie')! }, redirect: 'manual',
      })
      if (lookup.status !== 404 && lookup.status !== 401) return lookup
    }
    if (path === '/mcp' && Number(req.headers.get('Content-Length')) > 32768) return fail(413)
    if (admin || watchManaged || managed) {
      const hash = env.TOWN_ADMIN_HASH
      if (!hash || !/^[a-f0-9]{64}$/.test(hash)) return fail(admin ? 503 : 401)
      if (admin && origin !== url.origin) return fail(403)
      if (req.method !== (watchManaged ? 'GET' : 'POST')) return fail(405)
      if (path === '/api/admin/login') {
        if (!loginValid(req, hash)) return fail(401)
      } else if (!managed && !adminCookie(req)) return fail(401)
      const headers = new Headers(req.headers)
      headers.delete('X-Town-Slot')
      if (managed) headers.delete('Cookie')
      else headers.delete('Authorization')
      return env.SQUARE.getByName(roomName).fetch(new Request(req, { headers }))
    }
    if (!env.TOWN_RUN || !(Date.now() < Number(env.TOWN_WATCH_UNTIL))) return fail(410)
    if (path === '/api/watch') {
      if (req.method !== 'POST') return fail(405)
      if (!matches(token, env.TOWN_WATCH)) return fail(401)
      const ttl = Math.floor((Number(env.TOWN_WATCH_UNTIL) - Date.now()) / 1000)
      return new Response(null, {
        status: 204,
        headers: {
          ...privateHeaders,
          'Set-Cookie':
            cookieName +
            '=' +
            env.TOWN_WATCH +
            '; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=' +
            ttl,
        },
      })
    }
    const headers = new Headers(req.headers)
    headers.delete('X-Town-Slot')
    if (path === '/mcp') {
      const slot = matches(token, env.TOWN_TOKEN_A)
        ? 0
        : matches(token, env.TOWN_TOKEN_B)
          ? 1
          : matches(token, env.TOWN_TOKEN_C)
            ? 2
            : -1
      if (slot === -1) return fail(401)
      if (req.method !== 'POST') return fail(405)
      headers.set('X-Town-Slot', String(slot))
    } else if (path === '/api/live' || path === '/api/state' || path.startsWith('/residents/')) {
      const viewer = req.headers
        .get('cookie')
        ?.split(/;\s*/)
        .find((v) => v.startsWith(cookieName + '='))
        ?.slice(cookieName.length + 1)
      if (!matches(viewer, env.TOWN_WATCH)) return fail(401)
      if (req.method !== 'GET') return fail(405)
    } else return fail(404)
    headers.delete('Cookie')
    headers.delete('Authorization')
    const square = env.SQUARE.getByName(env.TOWN_RUN)
    return square.fetch(new Request(req, { headers }))
  },
}

type Listener = { publicView: boolean; request: Request; controller: ReadableStreamDefaultController<Uint8Array>; close: () => void }
type Stored = { data: WorldSnapshot; purgeAt: number }

export class Square extends DurableObject<Env> {
  private world?: World
  private readonly admin?: Administration
  private purgeAt: number
  private viewers = new Set<Listener>()
  private plazaViewers = new Set<Listener>()
  private requests: number[][] = []

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    const saved = ctx.storage.kv.get<Stored>('town')
    if (ctx.id.equals(env.SQUARE.idFromName(roomName))) {
      this.admin = new Administration(ctx.storage.kv, env.TOWN_ADMIN_HASH ?? '')
    }
    this.purgeAt = this.admin ? this.admin.purgeAt ?? Infinity :
      saved?.purgeAt ?? Number(env.TOWN_WATCH_UNTIL)
    if (saved) this.connectWorld(new World({ snapshot: saved.data }))
  }

  private connectWorld(world: World) {
    this.world = world
    world.onChange = () => {
      this.save()
      this.broadcast()
    }
  }

  private save() {
    if (!this.world) return
    this.ctx.storage.kv.put('town', { data: this.world.snapshot(), purgeAt: this.purgeAt })
    this.schedule()
  }

  private schedule() {
    if (!Number.isFinite(this.purgeAt)) return
    const next = this.world?.nextWake() ?? this.purgeAt
    this.ctx.waitUntil(this.ctx.storage.setAlarm(Math.min(next, this.purgeAt)))
  }

  private clearRound() {
    if (this.admin && this.world) {
      // Finish pending waits at retention expiry without publishing another frame.
      this.world.onChange = () => {}
      this.world.tick()
    }
    this.world = undefined
    this.requests = []
    this.ctx.storage.kv.delete('town')
    for (const listener of this.viewers) listener.close()
    if (this.admin) {
      this.admin.clear()
      this.purgeAt = Infinity
      this.broadcast()
    }
  }

  async alarm() {
    if (Date.now() >= this.purgeAt) return this.clearRound()
    this.world?.tick()
    if (this.world) this.schedule()
  }

  private state() {
    const world = this.world
    // More managed residents may join even if everyone currently here has left.
    const done = !!world && world.residents.every((r) =>
      (!this.admin && r.visit?.closed) || r.authority.validUntilMs <= Date.now())
    return { now: Date.now(), events: world?.events ?? [], done }
  }

  private notify(listener: Listener) {
    const { publicView } = listener
    if (!publicView && this.admin && !this.admin.authenticated(listener.request)) return listener.close()
    const data = publicView ? this.world?.plaza() ?? plazaFrame(Date.now()) : this.state()
    try {
      listener.controller.enqueue(encoder.encode('data: ' + JSON.stringify(data) + '\n\n'))
      if ('done' in data && data.done) listener.close()
    } catch {
      listener.close()
    }
  }
  private broadcast() {
    for (const listener of this.viewers) this.notify(listener)
    for (const listener of this.plazaViewers) this.notify(listener)
  }

  private stream(req: Request, publicView = false) {
    const viewers = publicView ? this.plazaViewers : this.viewers
    if (publicView && viewers.size >= 32) {
      // EventSource retries a completed 200 stream, but permanently closes on HTTP 429.
      return new Response('retry: 10000\nevent: busy\ndata: {}\n\n', {
        headers: { ...privateHeaders, 'Content-Type': 'text/event-stream' },
      })
    }
    if (!publicView && viewers.size >= 12) return fail(429)
    let stop: () => void
    const body = new ReadableStream<Uint8Array>({
      start: (controller) => {
        const listener: Listener = { publicView, request: req, controller, close: () => stop() }
        const heartbeat = setInterval(() => {
          if (Date.now() >= this.purgeAt || (controller.desiredSize ?? 0) < -3) return stop()
          this.world?.tick()
          this.notify(listener)
        }, 12000)
        stop = () => {
          if (!viewers.delete(listener)) return
          clearInterval(heartbeat)
          req.signal.removeEventListener('abort', stop)
          try {
            controller.close()
          } catch {
            /* reader already gone */
          }
        }
        viewers.add(listener)
        req.signal.addEventListener('abort', stop, { once: true })
        this.notify(listener)
      },
      cancel: () => stop(),
    })
    return new Response(body, {
      headers: {
        ...privateHeaders,
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-store, no-transform',
      },
    })
  }

  async fetch(req: Request) {
    const url = new URL(req.url)
    const path = url.pathname
    const admin = this.admin
    let requestedName: unknown
    if (admin && path === '/api/admin/add') {
      if (!admin.authenticated(req)) return fail(401)
      const body = await readObject(req, 512)
      if (body instanceof Response) return body
      requestedName = body.name
    }
    if (admin && Date.now() >= this.purgeAt) this.clearRound()
    if (Date.now() >= this.purgeAt) return fail(410)
    this.world?.tick()
    if (admin && path === '/api/plaza' && req.method === 'GET') return this.stream(req, true)
    if (admin && path.startsWith('/api/admin/')) {
      const result = admin.handle(req, this.world, () => this.clearRound(), requestedName)
      if (this.purgeAt !== admin.purgeAt && admin.purgeAt !== null) {
        this.purgeAt = admin.purgeAt
        this.schedule()
      }
      if (result.ok && (path === '/api/admin/logout' || path === '/api/admin/login')) {
        for (const listener of this.viewers) listener.close()
      }
      return result
    }
    if (admin && path !== '/mcp' && !admin.authenticated(req)) return fail(401)
    if (path === '/api/live') return this.stream(req)
    if (path === '/api/state') return Response.json(this.state(), { headers: privateHeaders })
    if (path.startsWith('/residents/')) {
      const resident = this.world?.residents.find((r) => path === '/residents/' + r.authority.residentId)
      if (!resident) return fail(404)
      return Response.redirect(url.origin + '/?live=1' + (admin ? '&managed=1' : '') + '&follow=' + resident.slot, 302)
    }
    const token = admin ? bearer(req) : undefined
    const slot = admin ? admin.slot(token) :
      req.headers.get('X-Town-Slot') === '0'
        ? 0
        : req.headers.get('X-Town-Slot') === '1'
          ? 1
          : req.headers.get('X-Town-Slot') === '2'
            ? 2
            : null
    if (path !== '/mcp' || slot === null) return fail(401)
    const body = await readObject(req, 32768)
    if (body instanceof Response) return body
    const tool = body.method === 'tools/call' ? body.params?.name : undefined
    // Managed clients may sync their tool catalog well before the first visit.
    if (admin && admin.slot(token) !== slot) return fail(401)
    if (!admin && !this.world) {
      this.connectWorld(new World({ size: this.env.TOWN_TOKEN_C ? 3 : 2 }))
      this.save()
    }
    if (this.world && !this.world.residents[slot]) return fail(401)
    const grant = this.world?.residents[slot].authority ?? makeResident(slot, this.purgeAt, scopes).authority
    if (grant.revoked || grant.validUntilMs <= Date.now()) return fail(401)
    if (forbiddenTool(grant, tool)) return fail(403)
    const recent = (this.requests[slot] ?? []).filter((t) => Date.now() - t < 60_000)
    if (recent.length >= 120 && tool !== 'leave_town') return fail(429)
    this.requests[slot] = [...recent.slice(-120), Date.now()]
    const { TOWN_WATCH, TOWN_TOKEN_A, TOWN_TOKEN_B, TOWN_TOKEN_C, TOWN_RUN } = this.env
    const secrets = [TOWN_WATCH, TOWN_TOKEN_A, TOWN_TOKEN_B, TOWN_TOKEN_C, TOWN_RUN]
    if (containsCredential(tool, body.params?.arguments, secrets) ||
      /town_(?:res|session|admin)_[A-Za-z0-9_-]{43}/.test(JSON.stringify(body.params?.arguments ?? {})))
      return fail(403)
    const server = createToolServer({
      version: '0.3.0',
      grant,
      signal: req.signal,
      call: async (name, args, signal) => {
        // Body reads and SDK dispatch can yield to revocation or a new round.
        if (admin && admin.slot(token) !== slot) return { ok: false, code: 'VISIT_UNAVAILABLE' }
        if (!this.world && (!admin || name !== 'enter_town')) return { ok: false, code: 'VISIT_UNAVAILABLE' }
        const world = this.world ?? new World({ names: admin!.names, expiresAt: this.purgeAt, shared: admin!.shared })
        const result = world.call(slot, name, args, signal)
        // World dispatch commits writes synchronously. Invalid arguments leave no visit.
        if (!this.world && world.residents[slot].visit) {
          this.connectWorld(world)
          this.save()
          this.broadcast()
        }
        // Save rate accounting before awaiting a long poll. Writes commit via world.onChange.
        if (name === 'observe' || name === 'wait_for_event' || name === 'read_board') this.save()
        const wait = world.residents[slot].wait
        const timer = wait
          ? setTimeout(() => world.tick(), Math.max(1, wait.until - Date.now() + 1))
          : undefined
        try {
          return await result
        } finally {
          clearTimeout(timer)
        }
      },
    })
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    })
    await server.connect(transport)
    try {
      const response = await transport.handleRequest(req, { parsedBody: body })
      return new Response(response.body, {
        status: response.status,
        headers: { ...Object.fromEntries(response.headers), ...privateHeaders },
      })
    } finally {
      await server.close()
    }
  }
}
