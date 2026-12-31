import { localPlaces } from '../shared/locals.ts'
import { distance, placeKey, type Streets } from '../shared/geography.ts'
import type { Resident } from './residents.ts'

export const openPlaces = [
  'square:fountain',
  'square:cafe',
  'square:book',
  'square:clock',
  'square:bridge',
  'square:board',
  'square:field',
  'square:south',
  'farm:west',
  'farm:mill',
  'farm:pond',
  'farm:apple',
  'farm:sheep',
  'harbor:north',
  'harbor:light',
  'harbor:fish',
  'harbor:pier',
  'harbor:boat',
  'bay:post',
  'bay:beach',
] as const

export function travelTime(roads: Streets, from: string, to: string) {
  const path = roads.path(placeKey(from), placeKey(to))
  const length = path.slice(1).reduce((sum, point, i) => sum + distance(path[i], point), 0)
  return Math.max(2500, Math.ceil((length / 55) * 1000))
}

export const sharedPlaces = [...new Set([...openPlaces, ...localPlaces])]

export function destinations(r: Resident, shared = false) {
  const v = r.visit
  if (!v?.placeId || !v.actionsLeft || !r.authority.scopes.includes('town:move')) return []
  return (shared ? sharedPlaces : openPlaces).filter((p) => p !== v.placeId)
}
