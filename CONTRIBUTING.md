# Contributing

## 结构

```
index.js              宿主半：状态、Agent restriction、远程方法（DSH 接线）
client.js             客户端半：标题栏按钮 + 浮层面板（浏览器里直接加载，未编译）
src/attribution.js    纯逻辑：工具 → provider 归组（不碰 Harness，可单测）
test/                  node --test 单元测试
cordis.patch.yml      bundle 补丁
locale/*.json         插件管理器的标题/描述/detail 入口
docs/DETAIL.md        设计文档（改行为前请先读）
```

## 本地开发

```bash
# 以 link 方式装进当前 profile（改文件即改插件）
dsh plugin install link:"$(pwd)"

# 每次改完
npm run check && npm test
```

生效方式：

- 宿主半（`index.js`、`src/`）：插件管理器里把 `dsh-session-plugin-switch` 禁用再启用一次。
- 客户端半（`client.js`）：浏览器 `Ctrl+Shift+R`（普通刷新可能吃缓存）。

## 改动约定

- 新增/修改归属规则时，先在 `test/attribution.test.js` 写一个失败用例，再改 `src/attribution.js`。
- 不在渲染函数里放业务判断；`client.js` 只负责取数与展示，规则留在宿主半。
- 报错要能被用户看见：远端失败必须在面板里显示错误码，不许静默返回空。
- 文案走 `locale/*.json` 与 `client.js` 内置字典（中英各一份），不要只留中文。

问题与想法：<https://github.com/HUANGGUOHHUA/dsh-session-plugin-switch/issues>

## CI

仓库是 **sha256 对象格式**（GitHub 建仓时选定的）。`actions/checkout` 用
`git fetch origin <sha>` 解析提交，这种格式会报 `couldn't find remote ref`，所以
`.github/workflows/ci.yml` 改成自己 `git init` + `git fetch origin "$GITHUB_REF"`。
若以后把仓库迁成 sha1，可以直接换回 `actions/checkout`。

## 提交

- 提交信息用 Conventional Commits（`feat:` / `fix:` / `docs:` / `refactor:` / `test:` / `chore:`）。
- 一个 PR 只做一件事；涉及行为的改动请在 PR 描述里写清"改前/改后"的用户可见差别。
