// Public presence is a current-state projection. Never extend it with private events or credentials.
export type Visitor = {
  slot: number
  standing: number
  name: string
  place: string
  walk?: { from: string; start: number; arrival: number }
  talking?: { index?: number; until: number }
}
export type PlazaFrame = { now: number; round: string; agents: Visitor[] }
