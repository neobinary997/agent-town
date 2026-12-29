# 河湾镇美术与渲染

四区共用固定的斜俯视镜头。白天以石灰岩、陶瓦、树荫和自然晨光为主，夜里用冷蓝色环境光衬托窗灯和路面的暖色反光。[广场日景](images/square.webp)和[广场夜景](images/square-night.webp)是模拟首页的实际截图。[早期像素版](square-preview.png)仅供回顾。

## 地图与人物

| 区域 | 白天原图 | 夜间原图 | 对齐基准 |
| --- | --- | --- | --- |
| 中央广场 | [square.png](../public/maps/square.png) | [square-night.png](../public/maps/square-night.png) | 喷泉外沿、公告栏两侧、石拱桥桥面 |
| 东郊农园 | [farm.png](../public/maps/farm.png) | [farm-night.png](../public/maps/farm-night.png) | 风车台阶、农田十字路、鸭池出口 |
| 南港码头 | [harbor.png](../public/maps/harbor.png) | [harbor-night.png](../public/maps/harbor-night.png) | 灯塔、海滨大道、木栈桥、造船厂出口 |
| 海湾邮局 | [bay.png](../public/maps/bay.png) | [bay-night.png](../public/maps/bay-night.png) | 邮局前路口、海滩入口、左侧沿海步道 |

- 每区两张 1536 × 1024 的底图共用同一份 Tiled 路网，按[编辑地图](local.md#map)更新。地图里不画居民，方便实况和回放按事件还原人物位置。
- [场景](../src/web/view.ts)先拼接日景，模拟首页可操作后再加载夜景。[环境效果](../src/web/ambient.ts)随时钟混合两层，并绘制水波、落花和灯光。夜图加载失败时保留日景和夜色遮罩。实况和回放只加载日景。离线文件内嵌两套地图和人物，无需网络。
- 两张透明 WebP 图集[第一组](../public/maps/people-square.webp)和[第二组](../public/maps/people-coast.webp)各有五行，按[居民顺序](../src/web/residents.ts)排列。每行依次为正面站立、正面迈步、侧身站立、侧身跨步和背面行走。用第一列生成名册头像。替换人物时要核对每行头顶、鞋底和五列中心坐标。图集由透明 PNG 用 `cwebp -q 92 -m 5 -sharp_yuv` 编码，保留透明度。
- 镜头和 DOM 标签按 CSS 像素定位，渲染画布按屏幕像素密度最高放大到 2 倍，额外采样限制在约 500 万像素以内。放大地图时仍受底图原始尺寸限制。

## 生成记录

使用内置 imagegen 生成素材。日景以旧版地图（Git 提交 `394877d`）固定道路，以写实广场概念图统一材质和光线。复画时可使用现在的广场日景作风格参考。夜景以各区新版日景作为唯一输入。下方保留生成提示词，共用部分与对应分区或人物分组的描述拼接使用。

### 中央广场日景

Use case: style-transfer. Create one edge-to-edge 1536x1024 landscape 3:2 playable static background for our realistic town simulation. Image 1 is the APPROVED photorealistic scene and the exact architecture, lighting, atmosphere and material reference. Image 2 is the GEOMETRY TEMPLATE for the game, it shows the precise placements of roads, landmarks and doors we must match. Make an unpopulated real architectural photograph version of image 2 using exactly the buildings and natural cinematic sun of image 1. REMOVE ALL PEOPLE without exception; human characters are added separately in the game. No UI or words. NO cartoon, NO pixel art, NO toy or painting.
Lock the overhead orthographic oblique camera and outlines from image 2 as if tracing them, including the scale and exact position of the central fountain, clock hall, cafe, florist, orchard, river, small windmill, board and bridges. Very important: keep the streets OPEN. The central walking street runs at exactly half the image height across the full width, including across the stone bridge on the right at 50% height, clear deck, leading all the way out at BOTH left and right edges. The main clock hall door is 37% down the picture. Open east-west walking corridor immediately in front at y=42%. Fountain basin center at x50% y51%, spanning x44% to 56%, bottom at y57%. Paired fruit stands flank fountain, open paving just south of them from 58-63% image height. The little noticeboard between flowerbeds centered at x50% y67%, wide walkable gaps at both sides and in front, with clear paved street leading dead center out of bottom edge. Stone stairs, four market stalls with striped awnings, flower baskets and benches from image 1; correct realistic scale. Natural fine detail on slate, stone, copper, flowers, tree leaves and calm blue water. Sunny spring morning, warm light, clear crisp texture, realistic shadows, no vignette, no depth of field blur, no film grain. The whole frame is one coherent playable world. No captions, no frame, no people, no animals, no bicycles.

### 其他三区日景

Use case: style-transfer. Produce one 1536x1024 landscape 3:2 full bleed realistic game environment for our town. Image 1 is the EXACT game level layout to remaster: retain ALL original shapes, geometry, building footprints, sizes, features and streets, perfectly aligned as if tracing Image 1. Image 2 only shows the photorealistic lighting, camera angle and art direction to use, it depicts another area. Do not include its clock tower, central square or fountain. Render Image 1 as a natural cinematic photograph of a lived-in European town, elevated oblique orthographic long-lens view, real architecture with proper proportions, authentic weathered stone and wood, bright warm spring morning sun, cool dappled shadows, lush green trees, natural restrained colors, atmospheric depth, razor sharp focus everywhere. No sky, no horizon. Abandon the cartoon style completely, no pixel art, no painted brushwork, no toy look or tilt shift blur. NO PEOPLE, no pedestrians, no characters, no text, no letters, no signs, no game UI, no border. Empty walking surfaces are critical.

**东郊农园**　THIS LEVEL is a rural farming valley. Exactly preserve the clean unobstructed full width pale earthen road left to right at 51% height with straight pale lane down center x=50% from top to bottom, no obstacles or raised center at intersection. Small historic stone windmill left top and a clear meandering path from its front door to road. Apple orchard, lovely flower gardens and farm shop with terracotta tiles, a few sheep and red timber barn on right. Realistic textured neat rows of vegetables, corn, sunflowers and pumpkins with a scarecrow, garden cottage bottom left, tranquil dark blue green duck pond and short wooden deck at lower right.

**南港码头**　THIS LEVEL is the town's coastal fishing harbor. Preserve the road coming down from TOP at exact middle x=50%, SEAWALL promenade clear from left to right at y=50% with WALKABLE EXIT at right edge, broad boardwalk pier runs to BOTTOM CENTER. Upper half with real red-striped lighthouse on rock on left, stone cafe, fish market and chandlery under sun-bleached cream apricot striped awnings, cottages with slate roofs and teal shutters, wood boatbuilder's workshop right. Small side docks with fishing boats. Dark azure sea with scattering of warm sparkling morning sun reflections and real moored small wooden sailing vessels, foam at seawall, natural pale sails.

**海湾邮局**　THIS LEVEL is the small coastal bay below the town. Preserve path entering vertically down exact center from top edge x50% to beach, and coming from left edge horizontally at 44% height. Upper left small post office with terracotta tiles, striped canvas awning and a distinctive red post box, hydrangea gardens, benches, lamps, white wooden fence. A handful of palms and two modest striped parasols on pale sand, subtle lacy surf, coastal rocks, dinghy and tiny rock arch to the lower right. Deep realistic azure sea with sun glints turns turquoise in shallows. Unobstructed paths. No people.

### 四区夜景

Use case: lighting-weather. Relight this exact same game level for NIGHT. Input is the daytime layer. Create the perfectly aligned NIGHT layer for the same game. 1536 x 1024 landscape 3:2. Change ONLY the lighting and materials' wetness. Every individual roof, street, plant, market stand, lamppost, cobble and tree must remain in the EXACT same pixel location and proportions as in the reference for an in-game crossfade. No zoom or crop, no new buildings. Keep an identical orthographic camera.
This is an exquisite realistic 3D town simulation at cinematic blue hour, early night just after rain. Moody dark cool ultramarine and blue slate moonlit shadows. The windows of inhabited houses glow with warm, amber incandescent light from inside. Street lanterns are lit gold and cast soft pools and tiny glints of golden reflected light on the wet cobbled paths. Blue reflected sky and rippled tiny moonlit highlights on water. Very atmospheric, inviting and quiet, with rich natural material detail, deep indigo trees, balanced exposure. Keep all streets legible and stones and roofs visible with realistic bounce light even at night. Clear sky light, no fog, no rain streaks, no daytime sunlight. Sharp photographic texture throughout. No new props. NO PEOPLE, no characters, no words, no UI, no border. One single seamless fullbleed scene.

### 居民图集

Use case: stylized-concept. Production sprite atlas of exactly 25 small photorealistic adult figures as realistic cutout assets for an overhead town management game. Portrait 1024 x 1536, TRANSPARENT background. Strict 5 ROWS, 5 COLUMNS, clean perfectly even invisible grid, 5 distinct adult people, each row is 5 directional poses of the SAME person. Absolutely no touching. Each full-length figure from head to toe, centered inside its cell with empty transparent padding all around, height equal 80% of the cell, all scaled identically. No cast shadows, no ground, no text, no numbers, no grid lines, no props outside silhouettes, no circles. Highly detailed realistic 3D rendered human scans, anatomically accurate seven-head proportions with normal legs and small heads, slightly elevated camera like in a strategy game, natural colors and textures. Grounded elegant provincial European workwear circa 1930, matte fabric, leather shoes. Bright warm directional daylight, realistic soft shading. No cartoons, no illustration, not chibi.
Every row has these same poses, arranged LEFT TO RIGHT: 1. facing camera standing still. 2. facing camera walking with one foot forward. 3. facing to the RIGHT in profile standing still. 4. facing to the RIGHT in perfect side profile walking with legs apart taking a long stride. 5. back to camera walking away. Maintain outfit, face, hat, hair and colors across a row.
The five rows TOP TO BOTTOM are:

**第一组**

- Row 1: slim young male mechanic in mustard ochre rolled-sleeve work shirt, dark brown trousers, leather tool belt and brown newsboy cap.
- Row 2: young woman florist with auburn hair tied up, cream blouse with an evergreen pinafore dress, straw sunhat with green ribbon.
- Row 3: slim young woman writer with dark bob hairstyle, aubergine plum tailored jacket and long dark skirt, glasses.
- Row 4: woman baker with chestnut bun, ivory apron over rose-red dress, white kerchief.
- Row 5: male postman in dark blue uniform with navy peaked cap and brown leather crossbody satchel.

**第二组**

- Row 1: young woman artist with burgundy beret, plum red cardigan, ivory blouse, teal skirt.
- Row 2: middle-aged male sea captain with grey beard, navy double breasted blazer and white captain cap.
- Row 3: stocky fisherman with brown beard, yellow oilskin coat, teal wool beanie, dark boots.
- Row 4: sturdy adult male farmer in faded blue denim overalls, rust shirt, straw hat.
- Row 5: young apple grower woman with long auburn braid, red headscarf, sage-green dress and apron.
