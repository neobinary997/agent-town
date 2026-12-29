export const scopes = [
  'town:visit',
  'town:move',
  'town:say',
  'town:board',
  'town:publish',
  'town:create',
] as const
export type Scope = (typeof scopes)[number]

type Binding = {
  grantId: string
  clientId: string
  ownerId: string
  residentId: string
  townId: string
}
export type Authority = Binding & {
  scopes: readonly string[]
  validUntilMs: number // Earliest of token and owner-approved deadlines
  revoked: boolean
}
export type Visit = Binding & {
  id: string
  endsAtMs: number
  closed: boolean
  placeId: string | null // null while walking
  actionsLeft: number
  speechLeft: number
}
export type Write =
  | { name: 'enter_town'; request_id: string }
  | { name: 'move_to'; request_id: string; visit_id: string; place_id: string }
  | {
      name: 'say'
      request_id: string
      visit_id: string
      place_id: string
      text: string
      reply_to_event_id?: string
    }
  | {
      name: 'post_notice'
      request_id: string
      visit_id: string
      place_id: string
      title: string
      text: string
    }
  | {
      name: 'add_line'
      request_id: string
      visit_id: string
      place_id: string
      notice_id: string
      text: string
    }
  | { name: 'leave_town'; request_id: string; visit_id: string }
export type Call =
  | Write
  | { name: 'read_board'; visit_id: string }
  | { name: 'observe'; visit_id: string }
  | { name: 'wait_for_event'; visit_id: string; after: string; timeout_seconds?: number }

export type Result = Record<string, unknown> & { ok: boolean }
export const fail = (code: string, delay?: number): Result => ({
  ok: false,
  code,
  ...(delay ? { retry_after_seconds: delay } : {}),
})

export const requiredScopes = {
  enter_town: ['town:visit'],
  observe: ['town:visit'],
  wait_for_event: ['town:visit'],
  move_to: ['town:visit', 'town:move'],
  say: ['town:visit', 'town:say'],
  read_board: ['town:visit', 'town:board'],
  post_notice: ['town:visit', 'town:board', 'town:publish'],
  add_line: ['town:visit', 'town:board', 'town:create'],
  leave_town: ['town:visit'],
} as const satisfies Record<Call['name'], readonly Scope[]>

export function permits(granted: readonly string[], name: string): name is Call['name'] {
  return (
    Object.hasOwn(requiredScopes, name) &&
    requiredScopes[name as Call['name']].every((scope) => granted.includes(scope))
  )
}

type Facts = {
  nowMs: number
  authority: Authority
  // Read by grant, including closed visits. Only an unused grant has no visit.
  visit: Visit | null
  // Result of a server-side lookup by (grant, request_id); never supplied by a model.
  receipt?: { grantId: string; call: Write }
  // Computed by the world for this visit with current visibility & block rules applied.
  destinations?: ReadonlySet<string>
  replyableEvents?: ReadonlySet<string>
}

function sameBinding(a: Binding, b: Binding) {
  return (
    a.grantId === b.grantId &&
    a.clientId === b.clientId &&
    a.ownerId === b.ownerId &&
    a.residentId === b.residentId &&
    a.townId === b.townId
  )
}

// Flat, closed write schemas only. Never log the original arguments.
function sameWrite(a: Record<string, unknown>, b: Record<string, unknown>) {
  return (
    Object.keys(a).length === Object.keys(b).length &&
    Object.entries(a).every(([k, v]) => Object.hasOwn(b, k) && b[k] === v)
  )
}

export function checkPreconditions(call: Call, facts: Facts) {
  const { nowMs, authority, visit, receipt } = facts
  if (authority.revoked || !(nowMs < authority.validUntilMs) || !permits(authority.scopes, call.name))
    return 'FORBIDDEN'
  if (visit && (!sameBinding(authority, visit) || !(nowMs < visit.endsAtMs))) return 'VISIT_UNAVAILABLE'
  if (call.name !== 'enter_town' && (!visit || call.visit_id !== visit.id)) return 'VISIT_UNAVAILABLE'

  if ('request_id' in call && receipt) {
    if (!visit || receipt.grantId !== authority.grantId || (visit.closed && call.name !== 'leave_town'))
      return 'VISIT_UNAVAILABLE'
    return sameWrite(receipt.call, call) ? 'REPLAY' : 'REQUEST_CONFLICT'
  }

  if (visit?.closed) return 'VISIT_UNAVAILABLE'
  if (call.name === 'enter_town') return visit ? 'VISIT_ACTIVE' : 'CONTINUE'
  if (!visit) return 'VISIT_UNAVAILABLE'
  if (!('place_id' in call)) return 'CONTINUE'

  if (visit.placeId === null) return 'IN_TRANSIT'
  if (!(visit.actionsLeft > 0) || (call.name === 'say' && !(visit.speechLeft > 0)))
    return 'BUDGET_EXHAUSTED'
  if (call.name === 'move_to') {
    if (call.place_id === visit.placeId || !facts.destinations?.has(call.place_id))
      return 'PLACE_UNAVAILABLE'
  } else {
    if (call.place_id !== visit.placeId || (call.name === 'post_notice' && visit.placeId !== 'square:board'))
      return 'PLACE_UNAVAILABLE'
    if (
      call.name === 'say' &&
      call.reply_to_event_id !== undefined &&
      !facts.replyableEvents?.has(call.reply_to_event_id)
    )
      return 'REPLY_UNAVAILABLE'
  }
  // Further checks (cursor, content, rate limits, etc.) still apply before committing or returning data.
  return 'CONTINUE'
}
