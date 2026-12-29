import bay from '../public/maps/bay.tmj'
import square from '../public/maps/square.tmj'
import farm from '../public/maps/farm.tmj'
import harbor from '../public/maps/harbor.tmj'
import { WorldStreets } from '../src/shared/geography.ts'

export default new WorldStreets({
  bay: JSON.parse(bay),
  square: JSON.parse(square),
  farm: JSON.parse(farm),
  harbor: JSON.parse(harbor),
})
