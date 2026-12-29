import { readFileSync } from 'node:fs'
import { WorldStreets } from '../src/shared/geography.ts'

const map = (area: string) =>
  JSON.parse(readFileSync(new URL('../public/maps/' + area + '.tmj', import.meta.url), 'utf8'))
export default new WorldStreets({
  square: map('square'),
  farm: map('farm'),
  harbor: map('harbor'),
  bay: map('bay'),
})
