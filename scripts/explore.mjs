import { World } from '../mcp/world.ts'
import { fail, scopes } from '../src/world/policy.ts'
import { callLimit } from './resident.mjs'

export function localEnvironment(value) {
  if (value !== undefined && !['wind', 'rain', 'classic'].includes(value))
    throw Error('TOWN_ENVIRONMENT 仅支持 wind、rain、classic。')
  return value
}

export function exploration(args, env) {
  if (args.length && !(args.length === 1 && args[0] === '--solo'))
    throw Error('town:explore 仅支持 --solo。')
  const solo = args.length === 1
  const defaults = ['找一种不会把浅眠的人吓醒的闹钟声', '构思一幅画，画里看不见风却能感觉到风']
  const goals = [env.TOWN_GOAL_A, env.TOWN_GOAL_B]
  if (solo) {
    defaults[0] = '挑一个适合安静待会儿的地方'
    goals.length = 1
  }
  return goals.map((goal, slot) => ({ solo, goal: goal?.trim() || defaults[slot] }))
}

export class ExploreWorld extends World {
  calls = [0, 0]

  constructor({ solo, environment }) {
    const grants = solo ? [['town:visit', 'town:move'], []] : [scopes, scopes]
    super({ grants, environment, shared: true })
    if (solo) this.revoke(1)
  }

  async call(slot, name, ...args) {
    // Always let the engine validate a leave or replay its receipt.
    if (name === 'leave_town' || this.residents[slot]?.visit?.closed) return super.call(slot, name, ...args)
    if (this.calls[slot] >= callLimit - 1) return fail('BUDGET_EXHAUSTED')
    this.calls[slot]++
    return super.call(slot, name, ...args)
  }
}
