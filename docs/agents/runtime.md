# 运行时验证与测试纪律

本仓库无测试框架，`pnpm lint` / `pnpm check` / `pnpm -r build` 只能保证**静态契约**；插件是否真的按预期运行，必须按下文纪律人工验证。内容提炼自官方模板 `siyuan-note/plugin-sample` 的 AGENTS.md（2026-12 快照），API 用法本身见 [plugin-sample.md](../plugin-sample.md)。

## 用 API 前先验证，不凭类型推断

- 依赖某个插件 API 前，核对**已安装的 `siyuan` 类型声明**（包内 devDep，monorepo 统一 `1.3.0`）、[Petal](https://github.com/siyuan-note/petal)、[内核 API 文档](https://github.com/siyuan-note/siyuan/blob/master/docs/API.md) 与[目标思源 release](https://github.com/siyuan-note/siyuan/releases)。
- **不要发明方法，也不要仅凭类型声明存在就推断运行时支持**——类型快照可能领先/落后宿主实现；跨版本可用性按 [metadata.md](./metadata.md#特性版本门槛记录) 的门槛表核对 `minAppVersion`。
- 目标思源版本与 frontends（桌面/移动/发布端）未定夺时先问，再实现；第一版尽量小并给出可测试的路径。

## 数据与内核边界

- UI 交互走公开插件 API；笔记与工作区数据走 kernel API（经 HTTP `/api/*`）。**绝不用 Node.js / Electron 直接读写思源工作区文件**。
- 调用后检查响应码、处理目标不存在的情况、防止重复写入；一次写入超时，**先查结果再重试**（重复写入会产生重复块/重复数据）。

## 生命周期与 UI 约定

- 布局相关的 UI 注册放在 `onLayoutReady`；`onunload` 中释放监听器、定时器、observer 等资源——**即使初始化中途失败也要释放已注册的部分**；卸载后到达的迟到响应要忽略。
- 禁用再启用之间保留用户数据（storage/settings 不因插件状态丢失）。
- UI 字符串一律进 `src/i18n/`、经 `this.i18n` 取用，各语言键与占位符保持对齐；样式限定在插件作用域内，用思源主题变量（`b3-*`，参见 lib `sy-vite-component` 的控件写法），不硬编码颜色。

## 产物验收

构建成功只是底线，交付前核对 `dist/` 与 `package.zip`：

- `dist/` 根有 `index.js` / `index.css` / `plugin.json` / `icon` / `preview` / `i18n/` 及 `publish.resources` 声明的资源；`plugin.json` 为构建合成产物，`name` / `url` / `version` 是派生值。
- 压缩包内不混入：Git 元数据、凭据、node_modules、测试数据、模板遗留文件（如字体包不带 `src/`，webpack 仓不带 `kernel.js`——含内核的包反而是 `kernel.js` 必须在）。

## 部署与测试工作空间

- 调试统一走根 `mise run deploy -- -package <pkg>`（见 [release.md](./release.md#本地发布任务)），`-target` 指向**独立、不同步的测试工作空间**；不要向用户日常工作空间部署、不要请求其 API token、不要把本仓库链接进用户工作空间。
- 手动安装 zip（集市「从文件安装」）是默认交付方式；安装与激活即执行代码，需用户明确确认。
- 主题/无构建包部署路径的特殊处理见 [new-package.md](./new-package.md#theme-sample主题包零构建)。

## 运行时测试清单

在声明的 frontends 上逐项验证：

| 项       | 检查点                               |
| -------- | ------------------------------------ |
| 主功能   | 请求的操作实际生效                   |
| 异常路径 | 错误处理：目标缺失、API 失败、空数据 |
| 重复使用 | 反复触发不产生重复副作用             |
| 生命周期 | 禁用再启用后功能正常、用户数据保留   |
| 主题     | UI 改动在明暗主题下都正常            |

**报告纪律**：只声称实际跑过的检查；未测项、产物路径（`dist/` / `package.zip`）一并如实报告。构建通过不等于插件运行正常。

## 撤销与恢复

- 撤销已提交改动：`git log --oneline` 定位 → `git show` 审查 → **经用户批准**后 `git revert`，然后重新构建、重新部署到测试工作空间验证。
- Git 无法撤销对笔记或插件数据的修改——任何可能改用户数据的操作前先确认。
