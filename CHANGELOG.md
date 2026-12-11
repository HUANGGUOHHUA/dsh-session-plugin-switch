# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and this project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] — 2026-12-11

首个可发布版本。

### Added

- **按对话开关插件**：对话标题栏右侧的滑块按钮打开面板，逐项开关本对话的工具来源；
  所有对话默认全部开启。
- **真实生效**：对目标会话的 Agent 注册 `tools.restrict({ deny })`，模型下一轮就看不到被关掉的工具，
  其它对话不受影响。
- **按会话持久化**：状态写入 `$DSH_HOME/session-plugin-switch/state.json`，重启后保留。
- **工具归属**：MCP 服务器按 `mcp__<server>__*` 精确分组；其余工具按名字片段与插件行的模块名 / entry id /
  标题匹配；无法归属的工具进入「其它工具」兜底项，保证每个能进模型的工具都有开关。
- **自动化检查**：`npm run check`（语法）+ `npm test`（归属规则的单元测试，`node:test`，零依赖）+
  GitHub Actions 三版本矩阵（Node 20/22/24）。

### Fixed（开发中定位的问题，均已覆盖）

- 远端调用 `gateway/binding-invalid`：服务必须在插件根 ctx 上 `provide`，且实例需自带 `typertRemote` 绑定。
- 面板显示为空：远端返回的是 `{ ok, value }` 信封，需拆信封并把 `ok: false` 抛成异常。
- 条件注册的工具（`ops_*` 一族）不出现在清单里：改用 `tools.definitions(agent)` 并做并集。
- 关掉某项后该行消失、无法再打开：加入按会话的工具名记忆集。
