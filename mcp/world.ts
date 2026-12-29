import { Ajv2020 } from 'ajv/dist/2020.js'
import roads from '#town-roads'
import { WorldEngine, type WorldOptions } from '../src/world/engine.ts'
import { travelTime as duration } from '../src/world/movement.ts'
import { fail, type Call, type Result } from '../src/world/policy.ts'
import { townProtocol } from '../src/world/protocol.ts'
import type { Slot } from '../src/world/residents.ts'
import { listTools, scopes, type ToolName } from './contract.ts'

export type { LiveEvent } from '../src/shared/events.ts'
export type { WorldSnapshot } from '../src/world/residents.ts'

const ajv = new Ajv2020({ strict: true, ownProperties: true })
const validators = new Map(
  listTools(scopes).map((t) => [
    t.name,
    { input: ajv.compile(t.inputSchema), output: ajv.compile(t.outputSchema) },
  ]),
)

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
    if (!validate.input(args)) return fail('INVALID_ARGUMENT')
    const outcome = await this.dispatch(slot, { ...args, name } as Call, signal)
    // Include the current guide even on retries from older snapshots, without changing stored receipts.
    const result = name === 'enter_town' && outcome.ok ? { ...outcome, protocol: townProtocol } : outcome
    if (!validate.output(result)) throw new Error('Invalid MCP result for ' + name)
    return result
  }
}
