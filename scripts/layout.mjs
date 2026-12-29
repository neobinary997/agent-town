// Regenerate the original editable Tiled maps. Runtime reads .tmj directly.
import { writeFileSync } from 'node:fs'
function area(key, nodes, roads) {
  const objects = []
  for (const [name, [x, y, place]] of Object.entries(nodes)) {
    objects.push({
      id: objects.length + 1,
      name,
      point: true,
      x,
      y,
      type: 'Waypoint',
      ...(place ? { properties: [{ name: 'place', type: 'string', value: place }] } : {}),
    })
  }
  for (const road of roads) {
    objects.push({
      id: objects.length + 1,
      name: road,
      type: 'Lane',
      x: 0,
      y: 0,
      polyline: road.split(' ').map((n) => ({ x: nodes[n][0], y: nodes[n][1] })),
    })
  }
  const map = {
    type: 'map',
    version: '1.10',
    tiledversion: '1.11.2',
    orientation: 'orthogonal',
    renderorder: 'right-down',
    width: 96,
    height: 64,
    tilewidth: 16,
    tileheight: 16,
    infinite: false,
    tilesets: [],
    nextlayerid: 3,
    nextobjectid: objects.length + 1,
    layers: [
      {
        id: 1,
        name: '场景',
        type: 'imagelayer',
        image: key + '.png',
        x: 0,
        y: 0,
        visible: true,
        opacity: 1,
        locked: true,
      },
      {
        id: 2,
        name: '步行路线',
        type: 'objectgroup',
        objects,
        x: 0,
        y: 0,
        visible: true,
        opacity: 1,
        draworder: 'topdown',
      },
    ],
  }
  writeFileSync(
    new URL('../public/maps/' + key + '.tmj', import.meta.url),
    JSON.stringify(map, null, 2) + '\n',
  )
}
area(
  'square',
  {
    book: [251, 529, '河湾书屋'],
    west: [347, 531],
    orchard: [120, 531, '苹果园'],
    nw: [358, 436],
    cafe: [463, 437, '甜橙咖啡馆'],
    corner: [614, 431, '面包店'],
    clock: [781, 419, '钟楼'],
    elbow: [932, 429],
    flower: [1060, 435, '花店'],
    ne: [1138, 432],
    east: [1170, 528],
    bridge: [1291, 518, '石拱桥'],
    field: [1441, 531, '菜园口'],
    fruit: [1094, 607, '水果摊'],
    se: [924, 623, '东长椅'],
    board: [765, 760, '公告栏'],
    pathE: [873, 760],
    benchE: [870, 711],
    turnE: [868, 637],
    pathW: [662, 760],
    benchW: [665, 715],
    turnW: [665, 636],
    south: [766, 903, '南街'],
    garden: [460, 603, '花坛'],
    sw: [614, 620, '西长椅'],
    fountain: [769, 615, '喷泉边'],
    gw: [606, 531, '西市集'],
    ge: [933, 529, '东市集'],
    gr: [354, 596],
    gl: [1157, 595],
    lane: [359, 358],
    top: [358, 232, '林荫道'],
    rose: [1044, 759, '玫瑰园'],
    bend: [1146, 709],
    almond: [1112, 749],
    inlet: [1000, 756],
    gardenE: [947, 755, '花径'],
  },
  [
    'orchard book west nw cafe corner clock elbow flower ne east bridge field',
    'nw lane top',
    'west gr garden sw fountain se fruit gl east',
    'corner gw sw',
    'elbow ge se',
    'sw turnW benchW pathW board pathE benchE turnE se',
    'board south',
    'gl bend almond rose inlet gardenE pathE',
    'turnW fountain turnE',
  ],
)
area(
  'farm',
  {
    mill: [221, 371, '风车磨坊'],
    hill: [279, 412],
    road: [298, 519, '风车小径'],
    west: [156, 519, '向日葵田'],
    seed: [504, 517, '蔬果店'],
    cross: [767, 525, '田间路口'],
    north: [768, 292, '玉米田'],
    south: [767, 736, '南瓜田边'],
    pond: [767, 880, '鸭池边'],
    apple: [1031, 519, '苹果树下'],
    sheep: [1270, 519, '羊圈'],
    gate: [1374, 519, '牧场门口'],
  },
  ['mill hill road', 'west road seed cross apple sheep gate', 'north cross south pond'],
)
area(
  'harbor',
  {
    light: [206, 558, '灯塔下'],
    west: [271, 506],
    cafe: [373, 506, '海风茶座'],
    fish: [573, 506, '鱼市'],
    cross: [768, 509, '海港大道'],
    bench: [976, 506, '观海长椅'],
    booth: [1080, 507, '渔具铺'],
    ship: [1295, 511, '造船厂'],
    pier: [768, 710, '木栈桥'],
    boat: [770, 872, '帆船码头'],
    north: [769, 306, '灯笼街'],
  },
  ['light west cafe fish cross bench booth ship', 'north cross pier boat'],
)
area(
  'bay',
  {
    north: [763, 82, '海湾小径'],
    west: [86, 448, '沿海步道'],
    post: [388, 446, '海湾邮局'],
    cross: [759, 446, '椰林路口'],
    beach: [759, 586, '贝壳沙滩'],
  },
  ['west post cross', 'north cross beach'],
)
