# 会话插件开关 — 设计与实现细节

> 面向维护者。用户向的说明在 [../README.md](../README.md)。

## 1. 定位

在对话标题栏加一个开关面板，让**每个对话**独立地隐藏某些插件贡献的、对模型可见的工具。
默认全部开启；状态按会话持久化；其它对话完全不受影响。

## 2. 组成

| 部分 | 文件 | 职责 |
| --- | --- | --- |
| 宿主半 | `index.js` | 状态读写、工具归属推导、给 Agent 注册 `tools.restrict`、注册远程方法 |
| 客户端半 | `client.js` | 标题栏按钮 + `shell.overlay` 面板、调用远程方法、主题化样式 |
| bundle 补丁 | `cordis.patch.yml` | `insert: session-plugin-switch` 一行 |
| 清单/文案 | `package.json`、`locale/{en,zh}.json`、`icon.svg`、`docs/DETAIL.md` | 插件管理器的条目与详情页 |

## 3. 运行链路

```
[按钮] conversation.session.header.utilities / plugin-switch (order -3, 仅 openState=open 时渲染)
   │ 点击 → 进程内 ui store 置 open
   ▼
[面板] shell.overlay / plugin-switch-panel (order 40, pointer-events:auto 的居中卡片)
   │ 打开 → invoke('snapshot', {sessionId})
   ▼
[宿主] sessionPlugins.snapshot → 推导 providers（见 §5）→ {providers, disabled, hasAgent, liveAgents, …}
   │ 拨动开关 → invoke('setEnabled', {sessionId, providerId, enabled})
   ▼
[宿主] 写 state.json → #refresh(sessionId) → 对每个活动 Agent：dispose 旧 restriction → restrict({deny})
   ▼
[DSH] 该 Agent 下一次推理拿到的工具清单里就没有这些名字了（其它会话不受影响）
```

- 面板打开前先用上一个会话的缓存渲染（`cache`），再刷新，避免闪空。
- 切换对话时，标题栏按钮会对比 store 里的 `sessionId` 并自动关掉面板；离开对话页（按钮卸载）也会关。
- 关闭方式：`✕`、点遮罩、`Esc`。

## 4. 状态文件

`$DSH_HOME/session-plugin-switch/state.json`（`DSH_HOME` 缺省 `~/.dsh`）：

```json
{
  "version": 1,
  "updatedAt": "2026-12-08T12:30:37.000Z",
  "sessions": { "<sessionId>": ["mcp:memory", "row:include:dsh-ops"] }
}
```

- 只存**被关闭**的 provider id；`sessions` 为空对象或文件不存在 = 全部开启。
- 写入用 `临时文件 + rename` 原子替换；失败写进 `diagnostics`，面板底部如实显示，不静默成功。
- provider id 是稳定的：MCP 为 `mcp:<server>`，插件行为 `row:<entryId>`，兜底为 `other`。

## 5. 工具归属

DSH 的工具注册表**不记录**哪个插件注册了哪个工具，所以只能从实时工具清单反推：

1. **MCP**：`/^mcp__([^_]{1,64})__(.+)$/` 按 server 分组，一个服务器一项（精确、稳定）。
2. **插件行**：把工具的 `_` 片段（做单复数归一）与**已启用插件行**的 token 集合（模块名、entry id、
   本地化标题，去掉 `dsh/tool/plugin/client/ui/…` 停用词）比对：
   - `score = 命中片段数 × 100 + 命中片段总长度 + (首片段命中再 +50)`
   - 同分依次比较：token 更少（更聚焦）→ 模块名更小（确定性）
   - 客户端 UI 包（`@deepseek-ai/dsh-client-*`、`include:ui-*`）直接排除，它们只渲染别人的工具。
3. **其它工具**：没命中任何行的合并成一项，保证"能进模型的工具都有开关能管"。

工具清单来源是三者并集：

- `tools.definitions()`（全局，无条件 + MCP，约 234 条）
- `tools.definitions(agent)`（含 `when` 条件发布的工具，如 `ops_*`，约 287 条）
- 本会话**记忆集**（见过就记住，只增不减）

第三条是为了「关掉后还能再打开」：`definitions(agent)` 会被已生效的 restriction 过滤，
不做记忆的话，关掉的那一项会从列表里消失，用户就再也点不回来了。

**已知偏差**：名字与模块名毫无共同片段的工具（例如只叫 `read`/`write` 的核心文件工具）会落到
「其它工具」；个别行会因 token 撞车而标错名字（如把 `list_agents` 归到 `dsh-agent` 而不是
`dsh-tool-agent-team`），但分组与"拨动后确实消失"仍成立。

## 6. restriction 生命周期

- `agent/created` 时 `attach(agent)`；插件加载时对 `agents.list()` 里已存在的 Agent 也 `attach`
  （`attachExisting`），这样 HMR/重装后老会话也能立刻生效。
- 每个 Agent 一份 entry：`{ agent, epoch, dispose, error }`。切换时先 `dispose()`，`epoch += 1`，
  再按当前状态重新装；异步回调里比对 `epoch`，避免旧结果覆盖新状态。
- `deny` 在安装前用「全局名字 ∪ 当前 agent 可解析名字」过滤一遍：记忆集里的名字可能已经不存在
  （插件被卸载、MCP 断开），而 `restrict()` 对未知名字会抛错。
- `tools/change`（150ms 去抖）触发 `refreshAll()`，新连上的 MCP 工具也能被正确归类/限制。
- 插件卸载时 `detachAll()` 逐个 dispose，不会把 restriction 留在 Agent 上。

## 7. 远程协议（客户端 ↔ 宿主）

宿主注册（`apply` 内）：

```js
ctx.provide('sessionPlugins', service)          // 必须在插件根 ctx 上
ctx.inject(['typert'], scope => scope.typert.register({
  package: 'dsh-session-plugin-switch',
  face: 'host',
  schemas: [],
  model: { services: [], events: [], objects: [] },
  invocations: DESCRIPTORS,                      // id: <package>#sessionPlugins/<method>
}))
```

服务实例带 `typertRemote = Object.freeze({ service: this, serviceKey: 'sessionPlugins', namespace: 'sessionPlugins' })`。

客户端：`await ctx.get('remote').$mount({ package, descriptors })`，再 `ctx.get('remote.sessionPlugins')`。
每次调用返回**信封**：`{ ok: true, value }` 或 `{ ok: false, error: { code, message } }`。
客户端 `invoke()` 负责拆信封，并把 `ok: false` 重新抛成异常，让面板显示真实失败原因。

方法签名（单参数 JSON）：

| 方法 | 参数 | 返回 |
| --- | --- | --- |
| `snapshot` | `{ sessionId }` | `{ sessionId, providers[], disabled[], hasAgent, liveAgents, restrictionErrors[], diagnostics[], stateFile }` |
| `setEnabled` | `{ sessionId, providerId, enabled }` | 同 `snapshot` |
| `setAll` | `{ sessionId, enabled }` | 同 `snapshot` |

## 8. DSH 运行时约束（踩过才写下来的）

1. **`provide` 必须在插件根 ctx**。写在 `ctx.inject([...], scope => ...)` 的回调里会把服务挂到注入子作用域，
   网关按 `descriptor.service` 在根上下文找不到它，远端调用一律 `gateway/binding-invalid`。
2. **手写服务要自带 `typertRemote`**。生成式 `@Remote` 服务由 Typert 基类注入，plain JS 没有就同样的错。
3. **远端调用不 reject**，只返回信封；不拆信封的界面只会"空着"。
4. **工具清单按 agent 取**：无参 `definitions()` 缺失条件注册的工具（`ops_*` 一族）。
5. **`link:` 安装的 bundle 不会自动重载**：宿主改完要在插件管理器里禁用→启用一次；客户端要硬刷新。

## 9. 边界

- 只影响**模型可见的工具**。插件的前端 UI（装饰、面板、通知）按进程挂载，没有"按会话卸载"的接口。
- 工具被隐藏 ≠ 插件停止：插件进程还在跑，可能仍在做后台工作。
- 只作用于该对话自己的 Agent；它派生的 subagent / agent team 有各自 scope，不继承这个 restriction。
- 本对话还没有活动 Agent 时，状态照存，restriction 等 Agent 创建后才注册（面板会提示）。
- 不提供模型工具的插件不出现在列表里——关它没有意义，也不假装能关。

## 10. 如何验证

1. `node --check index.js && node --check client.js`
2. 面板能列出约 20–25 项（数量随安装内容变化）。空列表或报错说明远端链路断了，看面板上的错误码。
3. 真实生效验证（不依赖 UI）：
   - 在 `state.json` 里给当前 session 写上 `["mcp:memory"]`，重载插件；
   - 用宿主的工具清单读取器（Cordis inspect 的 `Tool.listTools`）确认 `mcp__memory__*` 归零、
     `ops_*` 仍在；
   - 清空 `sessions` 再重载，确认工具定义被重新下发。
   - 实测记录：79 → 65（memory 的 14 个消失），恢复后回到 79；`ops_*` / `team_task_*` 始终在。

## 11. 待办（想做但没做的）

- 面板增加搜索/分组（现在按 MCP → 插件行 → 其它 排序）。
- 提供"复制为另一个对话的配置"。
- 归属偏差可用 `dsh-plugin.json` 的 `contributes`（DSH-std 约定）做精确覆盖，目前只用了名字启发式。
