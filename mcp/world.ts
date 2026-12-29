import { Ajv2020, type ErrorObject } from 'ajv/dist/2020.js'
import roads from '#town-roads'
import { WorldEngine, type WorldOptions } from '../src/world/engine.ts'
import { travelTime as duration } from '../src/world/movement.ts'
import { fail, type Call, type Result } from '../src/world/policy.ts'
import { townProtocol } from '../src/world/protocol.ts'
import type { Slot } from '../src/world/residents.ts'
import { argumentIssues, listTools, scopes, type ToolName } from './contract.ts'

export type { LiveEvent } from '../src/shared/events.ts'
export type { WorldSnapshot } from '../src/world/residents.ts'

const ajv = new Ajv2020({ strict: true, ownProperties: true })
const validators = new Map(
  listTools(scopes).map((t) => [
    t.name,
    {
      input: ajv.compile(t.inputSchema),
      output: ajv.compile(t.outputSchema),
      fields: t.inputSchema.properties,
    },
  ]),
)

// Only return schema-owned names and descriptions. Unknown keys may themselves contain private data.
function invalidArgument(fields: Record<string, Record<string, unknown>>, error?: ErrorObject): Result {
  const key = error?.keyword === 'required' ? error.params.missingProperty : error?.instancePath.slice(1)
  const field = typeof key === 'string' && Object.hasOwn(fields, key) ? key : 'arguments'
  return {
    ...fail('INVALID_ARGUMENT'),
    field,
    reason: argumentIssues[error?.keyword ?? ''] ?? argumentIssues.pattern,
    hint: fields[field]?.description ?? '请用对象提交参数，只保留该工具列出的字段。',
  }
}

export const travelTime = (from: string, to: string) => duration(roads, from, to)

// The same validated entry point serves both HTTP transports and scripted runs.
export class World extends WorldEngine {
  constructor(options: WorldOptions = {}) {
    super(roads, options)
  }

  async call(
    slot: Slot,
    name: ToolName,
    args: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<Result> {
    if (!this.residents[slot]) return fail('VISIT_UNAVAILABLE')
    const validate = validators.get(name)!
    if (!validate.input(args)) return invalidArgument(validate.fields, validate.input.errors?.[0])
    const call = { ...args, name } as Call
    let result = await this.dispatch(slot, call, signal)
    // Derive these fields for old receipts too. Replay requires exactly the same input.
    if (result.ok && call.name === 'enter_town') result = { ...result, protocol: townProtocol }
    if (result.ok && call.name === 'say') result = { ...result, is_reply: call.reply_to_event_id !== undefined }
    if (!validate.output(result)) throw new Error('Invalid MCP result for ' + name)
    return result
  }
}
