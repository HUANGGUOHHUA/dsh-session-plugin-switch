# dsh-session-plugin-switch

[![ci](https://github.com/HUANGGUOHHUA/dsh-session-plugin-switch/actions/workflows/ci.yml/badge.svg)](https://github.com/HUANGGUOHHUA/dsh-session-plugin-switch/actions/workflows/ci.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![node](https://img.shields.io/badge/node-%E2%89%A520-43853d.svg)](package.json)

按对话开关插件。

**按对话开关插件** —— 给 [DeepSeek Harness](https://github.com/deepseek-ai) 的 Web GUI 加一个开关面板：
每个对话默认全部开启，关掉某一项只会让**当前对话**的模型看不到它的工具，其它对话完全不受影响。

- 对话标题栏右侧的滑块按钮 → 面板列出本对话的工具来源（MCP 服务器、各插件行、「其它工具」兜底）
- 关掉即生效：模型下一轮就拿不到这些工具（按 Agent scope 的 `tools.restrict`），不是只改个标记
- 按 `sessionId` 持久化，重启 / 重开对话后仍然有效
- 所有对话默认全开；一个对话的设置不会外溢到别的对话

> 只控制**模型可见的工具**。插件的前端 UI（装饰、面板、通知）是按进程挂载的，没有"按会话卸载"的接口，
> 详见 [docs/DETAIL.md](docs/DETAIL.md#9-边界)。

## 安装

要求：DeepSeek Harness（`dsh web`）已在运行，Node.js ≥ 20。

```bash
# 直接从 GitHub 仓库安装
dsh plugin install https://github.com/HUANGGUOHHUA/dsh-session-plugin-switch

# 或者本地目录 / 开发中的链接安装
dsh plugin install link:/path/to/dsh-session-plugin-switch
```

也可以在 Web GUI 的 **Plugins → Add plugin** 里填仓库地址或本地路径。
装完 **硬刷新页面**（`Ctrl+Shift+R`），按钮出现在对话标题栏右侧、定时任务按钮的右边。

## 使用

1. 打开任意对话 → 点标题栏右侧的滑块图标。
2. 面板每行是一个工具来源：名称、模块名、工具数量、开关。全部默认开启。
3. 关掉一项 → 这个对话的模型下一轮就没有这些工具了；别的对话照旧。
4. 底部「全部开启」一键恢复。

面板底部若显示「本对话还没有活动中的代理」，说明设置已保存、但 restriction 要等该会话的 Agent
创建后才注册（通常是刚打开对话还没说话的情况）。

## 排错

| 现象 | 原因 / 处理 |
| --- | --- |
| 按钮不出现 | 客户端包没加载。硬刷新；仍不行则在插件管理器确认本插件是 `active`。 |
| 面板打开是空的 | 宿主调用失败。面板会直接显示错误码（如 `gateway/binding-invalid`）。 |
| 某行拨了没反应 | 该行没有提供模型工具，或本对话的 Agent 尚未创建。 |
| 改了代码不生效 | 宿主半：插件管理器禁用→启用一次。客户端半：`Ctrl+Shift+R`。 |

## 项目结构

```
dsh-session-plugin-switch/
├─ index.js                 宿主半：状态读写、Agent restriction、远程方法（DSH 接线）
├─ client.js                客户端半：标题栏按钮 + 浮层面板（浏览器直接加载，未编译）
├─ src/
│  └─ attribution.js        纯逻辑：工具 → provider 归组（无 I/O，可单测）
├─ test/
│  └─ attribution.test.js   归属规则单测（node:test，零依赖）
├─ cordis.patch.yml         bundle 补丁：向 profile 插入一行
├─ package.json             清单：dsh.bundle.patch / dsh.client / scripts
├─ locale/{en,zh}.json      插件管理器的标题、描述、detail 入口
├─ icon.svg                 插件图标
├─ docs/DETAIL.md           设计：运行链路、归属算法、restriction 生命周期、DSH 运行时约束
├─ CHANGELOG.md
├─ CONTRIBUTING.md
└─ LICENSE                  MIT
```

## 开发

```bash
npm run check    # node --check 三个入口文件
npm test         # 归属规则单测（11 个用例）
```

两半通过运行时 Typert 贡献通信：命名空间 `sessionPlugins`，方法 `snapshot` / `setEnabled` / `setAll`，
返回值是 `{ ok, value }` 信封。宿主半在插件根 ctx 上 `provide` 服务并带 `typertRemote` 绑定，
客户端半 `remote.$mount()` 后按命名空间取用——细节和踩过的坑都写在
[docs/DETAIL.md](docs/DETAIL.md#8-dsh-运行时约束踩过才写下来的)。

## 已验证的行为

在真实 profile 上测得（数字随安装内容变化）：

- 关闭「MCP · memory」：本对话工具数 **79 → 65**，`mcp__memory__*` 从 14 个变 0，
  而 `ops_*`（18 个）与 `team_task_*`（4 个）不受影响；
- 恢复全开后工具定义被重新下发，`state.json` 回到 `{"sessions":{}}`；
- 关闭状态写入磁盘后重载插件仍然生效。

## 许可

[MIT](LICENSE) © 2026 Huang Guohua
