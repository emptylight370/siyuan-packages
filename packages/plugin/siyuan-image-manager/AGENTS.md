# siyuan-image-manager

思源插件「图片管理器」（`siyuan-image-manager`）的包级指引。跨包规则以仓库根 `AGENTS.md` 为准。

## 常用命令

| 命令                                                         | 说明                                                                                             |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| `pnpm install`（仓库根）                                     | 安装全部 workspace 依赖                                                                          |
| `pnpm --filter siyuan-image-manager build`                   | 生产构建，产出 `dist/` 与 `package.zip`                                                          |
| `pnpm --filter siyuan-image-manager dev`                     | vite watch，构建到包内 `dist/`（不压缩），无工作空间写入                                         |
| `mise run //packages/plugin/siyuan-image-manager:build`      | 上述 build 的 mise 任务形式（别名 `node:siyuan-image-manager#build`；`dev`/`clean`/`lint` 同理） |
| `mise run deploy -- -package siyuan-image-manager`           | 构建并把 `dist/` 镜像同步到 `data/plugins/siyuan-image-manager`                                  |
| `mise -C packages/plugin/siyuan-image-manager run changelog` | 由 git-cliff 生成 `changelog.md`                                                                 |

## 架构

基于官方模板 `siyuan-note/plugin-sample-vite-vue` 新建的插件包（当前为脚手架）。构建栈是 **Vite + Vue 3**。

图片压缩功能的技术选型与设计见 [docs/design.md](./docs/design.md)（jsquash 系列 + magick-wasm，草案阶段，支持格式清单待确认）。

### 插件生命周期

`src/index.ts` 导出 `ImageManager extends Plugin`：

- **`onload()`**：用 `getFrontend()` 与 `location.href` 判定平台，写入 `isMobile` / `isBrowser` / `isLocal` / `isElectron` / `isInWindow` / `platform`，随后 `init(this)`
- **`onunload()`**：调用 `destroy()` 卸载 Vue 实例
- **`openSetting()`**：委托给 `window._sy_image_manager.openSetting()`

平台字段在构造函数外赋值，故声明为 `public isMobile!: boolean` 形式的明确赋值断言。

### 模块结构

| 路径                       | 职责                                                                                           |
| -------------------------- | ---------------------------------------------------------------------------------------------- |
| `src/index.ts`             | 插件入口，继承 `Plugin`，负责平台标记与生命周期                                                |
| `src/main.ts`              | Vue 初始化：`init(plugin)` 建容器并挂载，`destroy()` 卸载，`usePlugin()` 单例取当前实例        |
| `src/utils/index.ts`       | `getDomByVueComponent(component)`，把 Vue 组件挂成 DOM                                         |
| `src/types/index.d.ts`     | 仅保留本包的 `Window` 扩展（`_sy_image_manager`）；思源基础全局类型由 `sy-api` lib 提供        |
| `src/types/vue.d.ts`       | `*.vue` 模块声明，供 `tsc` 检查                                                                |
| `src/env.d.ts`             | `*.scss` 模块声明                                                                              |
| `src/App.vue`              | 根组件（当前为模板演示：顶栏按钮、状态栏两种挂法、`sy-vite-component` 控件示例），按新功能重写 |
| `sy-vite-component`（lib） | 思源风格基础控件（`SyButton`~`SyTextarea`），共享 lib：`packages/lib/sy-vite-component`        |
| `src/i18n/`                | `en_US.json`、`zh_CN.json`（**下划线**命名，与 `plugin.json` 里的 `zh-CN` 键名不同）           |

模板自带的 `src/api.ts`（思源 API 封装）已删除——需要思源 API 时引入 `sy-api` lib（`packages/lib/sy-api`）。

`plugin.json` **不是源文件**：由根 `bazaar.json` 的 `types.plugin` 与包内 `meta.json` 经根工厂 `scripts/vite-plugin-config.ts` 的 `resolvePluginMeta()` 合成，再由 `emitPluginJson` 插件写入 `dist/`。

### 构建要点

- `package.json` 的 `build` / `dev` 都是 `vite build`（watch 加 `--watch`），构建编排全部在根 `scripts/vite-plugin-config.ts` 工厂；watch 与 production 一律构建到包内 `dist/`
- 工厂负责静态资源复制（`README*.md`、`icon.png`、`preview.png`、`src/i18n/**` 摊平到 `dist/i18n/`）、元数据合成、生产构建注入 LICENSE banner 并由 `vite-plugin-zip-pack` 打包 `dist/` 为 `package.zip`
- `@` 别名由 vite 原生 `resolve.tsconfigPaths` 从包内 `tsconfig.json` 的 `paths` 读取
- `siyuan` 依赖为 `catalog`（与仓库内其他插件包一致）

### 关键约定

1. 界面文案统一走 `this.i18n.*`
2. `Window._sy_image_manager` 命名空间存放插件对外暴露的接口
3. `meta.json` 的 `displayName` / `description` 需带 `default` 文案（`pnpm check` 校验）
