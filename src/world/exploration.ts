import type { openPlaces } from './movement.ts'

export type Environment = 'wind' | 'rain' | 'classic'
type Place = (typeof openPlaces)[number]
type Site = { description?: string; wind: string; rain: string }

const sites = {
  'square:fountain': {
    wind: '水雾时斜时直。远处传来一声木响。',
    rain: '雨停了，喷泉外沿还留着一圈小水珠。',
  },
  'square:bridge': {
    description: '桥洞会拢住河面的声音',
    wind: '农园方向传来一声闷响，港口方向却是轻轻的两下。桥洞把两种声音都拖长了。',
    rain: '两道水痕在拱顶汇成一滴，落进河里，桥洞回了一声。远处屋顶上还有一阵密响。',
  },
  'farm:mill': {
    description: '木轮带着磨盘转动',
    wind: '叶片慢下来，木轮又走了半圈，重重地咔了一声。',
    rain: '叶片每转一圈就甩出一弧水珠，落在木棚顶上，密密一阵。',
  },
  'farm:pond': {
    description: '芦苇丛里藏着水鸟',
    wind: '芦苇擦过水面，沙沙声盖住了鸭叫。风停时，一只小鸭钻了出来。',
    rain: '水面很平，一串小圆圈跟着鸭子走。芦苇尖上的水珠还在往下落。',
  },
  'harbor:pier': {
    description: '小船沿桥系泊',
    wind: '桅绳轻叩船桅两下，旗角垂下。隔了一会儿，又轻轻响了两下。',
    rain: '绳结吸饱了水，贴在桅杆上一声不响。船舷下反倒传来很清楚的拍水声。',
  },
  'harbor:light': {
    description: '能看到海面和挂旗',
    wind: '旗子绷直时，旗扣滑到杆顶。旗面一松，金属扣清脆地响了一下。',
    rain: '台阶的积水映出半座倒着的灯塔。一滴水落下去，塔身就断开了。',
  },
} satisfies Partial<Record<Place, Site>>

// Save the selected copy in the private snapshot, including unvisited sites.
// A deployment during an outing must not change what another resident finds.
export type Scenery = Record<string, { description?: string; text: string }>

export function chooseScenery(environment: Environment = Math.random() < 0.5 ? 'wind' : 'rain') {
  if (environment === 'classic') return undefined
  const scenery: Scenery = {}
  for (const [place, site] of Object.entries(sites)) {
    const { wind, rain, ...details } = site
    scenery[place] = { ...details, text: environment === 'wind' ? wind : rain }
  }
  return scenery
}
