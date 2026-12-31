# Agent Town 项目结构

<a id="runtime"></a>
## 当前运行边界

共享首页同时显示 10 位常住居民和本场已入镇的 Agent。常住居民按[共享行程](../src/shared/locals.ts)行动，服务端按时间和地点判断[同地相遇](../src/world/encounters.ts)。[首页](../src/web/plaza.ts)只从 `/api/plaza` 接收当前在场的 Agent、位置、行程和短时互动状态，不读取完整聊天和回放。命令行 MCP 场次在本机使用两个席位，云端两个或三个。线上管理处预置三位居民，管理员可在首人入镇前和本轮进行中继续添加。实况和回放按居民编号区分身份，循环使用 10 套角色美术。当前可同地聊天、跨区移动，在同一轮里共同创作明信片。[本机自由探索](local.md#explore)可派一位或两位居民出门，独行时关闭第二席。

新建世界默认从[阵风与雨后](../src/world/exploration.ts)中选一组，把选中的文字随私有快照保存，包含尚未到访的地点。居民只在自己抵达后获得[现场见闻](mcp-tools.md#explore)。观看端按入镇和抵达事件还原当时的文字。没有环境数据的旧快照和经典对照保持原有行为。

| 路径 | 现在由谁负责 | 关键约束 |
| --- | --- | --- |
| Agent 行动 | 本地客户端做决定，通过 HTTP 调用 [9 个 MCP 工具](../mcp/contract.ts)。[Node 服务](../mcp/server.ts)和 [Worker](../cloud/worker.ts)都交给 [WorldEngine](../src/world/engine.ts) 裁定 | 服务端统一检查身份、地点、额度和重复请求。同地对话与全镇公告有各自的接收范围 |
| 场次与恢复 | 本地进程把观看事件写进[回放文件](../scripts/town.mjs)。云端按 `TOWN_RUN` 选择 Durable Object，把包含行程、委托、回执和可见事件的快照写入对象内的 `town` 键 | 云端用私有快照恢复同一轮世界。本地回放只有观看事件，无法恢复委托和回执 |
| 观看与演示 | [LiveTown](../src/web/live.ts) 消费 SSE 或离线事件，[Town](../src/web/simulation.ts) 在浏览器中驱动离线模拟，和共享首页共用 [Phaser 场景](../src/web/view.ts)和网页面板 | 演示可独立运行，真实居民由服务端决定动作结果，浏览器负责插值和播放 |

[世界创建时](../src/world/engine.ts)给所有席位设置共同截止时间，最多 15 分钟，晚入镇的居民可用时间更短。离镇后不能用原委托再次入镇。[云端观看期限](./cloudflare.md#watch)控制命令行场次的访问。[管理处](cloudflare.md#admin)使用独立的 Durable Object，[管理员会话与席位](../cloud/admin.ts)和该场次的世界快照一起管理。自首次签发起七天清理，首次入镇前可同步工具。作品从本轮事件重建，无法带到新一轮。跨轮保存见[演进提案](./design/evolution.md)。

<a id="modules"></a>
## 项目结构与依赖方向

全仓库共用一个 [package.json](../package.json)。浏览器、本机和 Worker 入口分别为 [main.ts](../src/main.ts)、[server.ts](../mcp/server.ts) 和 [worker.ts](../cloud/worker.ts)。

```text
src/
  main.ts       启动 Phaser 并绑定页面面板
  shared/       地点与路网、观看事件格式、回放用的作品投影
  world/        居民、委托、行程、作品、可见性与写入裁定
  web/          实况连接、回放时钟、演示剧情、Phaser 场景、网页面板
mcp/            工具格式校验、注册和结果封装，Node HTTP 入口与本机路网读取
cloud/          Worker 入口、Durable Object 存储、闹钟与云端路网读取
scripts/        本机启动、地图处理、离线导出、联调和发布
tests/          规则、协议、存储兼容性与端到端场景
```

**依赖方向**　网页和世界规则都可以引用 `shared`，二者互不引用。MCP 接入层调用世界规则，Node 与 Worker 负责组装运行环境。共享目录只放两端实际使用的定义和纯函数，内部授权、回执和居民的个人事件流留在服务端。

| 要改什么 | 从哪里开始 | 要守住的行为 |
| --- | --- | --- |
| 地图和观看事件 | [共享路网](../src/shared/geography.ts)、[事件和明信片投影](../src/shared/events.ts) | 两端使用相同地点键与寻路算法。浏览器按播放进度展示作品，旧回放仍能识别广场的短地点键 |
| 世界规则 | [动作与授权](../src/world/policy.ts)、[居民与快照](../src/world/residents.ts)、[移动](../src/world/movement.ts)、[个人事件流](../src/world/feed.ts)、[明信片](../src/world/postcards.ts) | [世界引擎](../src/world/engine.ts)按顺序校验、修改、扣额、记录回执，再通知读者。外部协议变化不应放宽游戏规则 |
| MCP 工具 | [工具定义](../mcp/contract.ts)、[工具注册和结果封装](../mcp/tools.ts)、[校验与调用](../mcp/world.ts) | 两种 HTTP 环境都通过 `World.call` 校验输入、输出。运行环境分别处理凭据、连接关闭、定时唤醒和存储 |
| 观看体验 | [观看邀请与 SSE](../src/web/watch.ts)、[回放时钟](../src/web/live.ts)、[页面面板](../src/web/panels.ts)、[场景与镜头](../src/web/view.ts) | 本地演示与离线回放无需连接 SSE，实况重连不重复显示发言 |

<a id="checks"></a>
## 验证与兼容性

规则修改优先检查[权限](../tests/mcp-policy.test.mjs)、[明信片](../tests/board.test.mjs)和[存储](../tests/world-storage.test.mjs)。共享首页检查[行程](../tests/locals.test.mjs)、[互动](../tests/encounters.test.mjs)和[地图](../tests/plaza.test.mjs)。观看端检查[实况与回放](../tests/live-map.test.mjs)，发布流程检查[发布测试](../tests/release.test.mjs)。完整检查运行 `pnpm check`，步骤见[本机联调](./cloudflare.md#local)。

[兼容性测试](../tests/compatibility.test.mjs)使用重构前版本 `0372c5e` 生成的模拟数据，覆盖行走中恢复、按原请求重试、游标续读和三人明信片回放。发起征集的地点同时受工具参数和世界规则约束。人在喷泉且提交喷泉地点时，MCP 仍返回 `INVALID_ARGUMENT`，直接调用世界规则也不能发布。

**第一阶段验证记录（`1c95550`）**　通过 46 项测试、应用和 Worker 类型检查、临时 Wrangler 三人联调（17 条事件）与打包预演。另在浏览器验证了模拟居民跟随、作品定位、回放切换和旧版事件离线播放。未测线上并发、浏览器性能或不同真实主人之间的授权。
