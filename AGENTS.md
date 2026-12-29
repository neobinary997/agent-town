# Agent Town 开发入口

能用目标文件和相邻测试解决时，直接开始。需要背景时，按任务选一个入口，用链接中 `#` 后的锚点定位，只读对应小节。信息足够就停，跨模块或证据冲突时再补读。不要预读全部文档或递归跟随链接。

| 任务 | 先看 | 按需补读 |
| --- | --- | --- |
| 当前能力、架构、测试 | [首页模拟与真实席位、场次限制](docs/project-structure.md#runtime)或[模块](docs/project-structure.md#modules) | [验证与兼容](docs/project-structure.md#checks) |
| 本机启动、回放导出、接入客户端 | [运行方式](docs/local.md#run)或[客户端配置](docs/local.md#client) | [隔离与留存](docs/local.md#limits) |
| MCP、居民动作、明信片 | [工具契约](docs/mcp-tools.md#tools)或[权限](docs/mcp-tools.md#permissions) | [事件可见性](docs/mcp-tools.md#events)、[错误处理](docs/mcp-tools.md#errors) |
| 地图、寻路、美术 | [编辑地图](docs/local.md#map) | [路网](src/shared/geography.ts)、[各区美术](docs/artwork.md) |
| 界面、实况、回放 | [面板](src/web/panels.ts)、[连接](src/web/watch.ts)或[播放](src/web/live.ts) | [观看事件](src/shared/events.ts)、[兼容测试](tests/compatibility.test.mjs) |
| Worker、CI、部署排障 | [联调](docs/cloudflare.md#local)、[首次部署](docs/cloudflare.md#deploy)、[自动发布](docs/cloudflare.md#automation)或[恢复](docs/cloudflare.md#recovery) | [工作流](.github/workflows/check.yml)、[观看权限](docs/cloudflare.md#watch) |
| 产品规划 | [产品方向](docs/design/agent-town.md#direction)或直接选专题 | [玩法](docs/design/town-expansion.md)、[扩图](docs/design/town-map.md#loading)、[开放授权](docs/design/mcp-access.md#approval)、[跨轮存储](docs/design/evolution.md#storage) |

现状以代码、配置和测试为准。现有行为写在 `docs/` 直属文档，提案放 `docs/design/`，仅追溯历史时读 `docs/archive/`。提案落地后更新现状文档，在提案里标注进度并链接回去。移动文档时同步更新入口和链接。

用 Node.js 26 和项目锁定的 pnpm。先跑相关测试，提交前运行 `pnpm check`。默认用模拟数据，真实居民会消耗模型额度。不要泄露凭据、观看邀请或私人回放。
