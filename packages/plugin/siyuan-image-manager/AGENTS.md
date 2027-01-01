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

基于官方模板 `siyuan-note/plugin-sample-vite-vue` 新建的插件包。构建栈是 **Vite + Vue 3**。当前核心功能是**单张图片压缩**：右键图片菜单 → 压缩 → 预览（调参 / 重新压缩）→ 写回 → 刷新编辑器。

技术选型：jsquash 系列（jpeg/png/webp/avif）+ `@imagemagick/magick-wasm`（gif/tiff；动图 GIF 仅无损 optimize，静图有损 = 调色板量化）。设计见 [docs/design.md](./docs/design.md)；实现现状、API 核对结论、构建 spike 与 Bug 记录见 [docs/impl-single-image.md](./docs/impl-single-image.md)，**实现细节以 impl 文档为准**；相似度比较模块（SSIM/PSNR，为将来查重复用）设计见 [docs/compare.md](./docs/compare.md)；图片管理阶段（整理/查重/转格式压缩，未动工）设计见 [docs/management.md](./docs/management.md)。

### 插件生命周期

`src/index.ts` 导出 `ImageManager extends Plugin`：

- **`onload()`**：用 `getFrontend()` 与 `location.href` 判定平台，写入 `isMobile` / `isBrowser` / `isLocal` / `isElectron` / `isInWindow` / `platform`，随后 `init(this)`
- **`onunload()`**：调用 `destroy()` 卸载 Vue 实例
- **`openSetting()`**：委托给 `window._sy_image_manager.openSetting()`

平台字段在构造函数外赋值，故声明为 `public isMobile!: boolean` 形式的明确赋值断言。

### 模块结构

| 路径                             | 职责                                                                                                                                                                     |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/index.ts`                   | 插件入口，继承 `Plugin`：平台标记、生命周期、`open-menu-image` 菜单注册（压缩入口）、`addTopBar` 顶栏入口与 `open-menu-doctree` 文档菜单（管理面板双入口）、设置面板委托 |
| `src/core/format.ts`             | 格式检测：magic bytes 全量嗅探（不信扩展名）+ 动图判定；`detectImage` 动图仅 GIF 放行                                                                                    |
| `src/core/read.ts`               | 文件读取：`data-src` 解析候选路径（全局 / 笔记本级 / 文档级 assets）→ `/api/file/getFile`                                                                                |
| `src/core/settings.ts`           | 参数模型：每格式默认参数 + `saveData`/`loadData` 持久化（带 schemaVersion）                                                                                              |
| `src/core/single-image.ts`       | 单张压缩用例编排：读取 → 检测 → 压缩 → 校验 → 预览 → 写回 → 刷新                                                                                                         |
| `src/core/compress.ts`           | 压缩客户端 `CompressService`：外置 module Worker + 串行队列 + TIFF 预览通道                                                                                              |
| `src/core/validate.ts`           | 写回前字节级校验：格式一致、尺寸不变、确有收益（no-gain 不写回）                                                                                                         |
| `src/core/writeback.ts`          | `putFile` multipart 写回（工作空间根基准路径）+ 写后自校验                                                                                                               |
| `src/worker/compress.worker.ts`  | Worker：按格式分派 jsquash / magick 适配器（magick 动态 import 懒加载）                                                                                                  |
| `src/worker/adapters/jsquash.ts` | jpeg/png/webp/avif 压缩（直连 ST 子路径，避开 MT/pthread 构建）                                                                                                          |
| `src/worker/adapters/magick.ts`  | gif/tiff 压缩（magick-wasm；动图 GIF 固定无损 optimize，静图有损 = 调色板量化）                                                                                          |
| `src/worker/similarity.ts`       | 压缩前后相似度：SSIM + PSNR（纯 JS 自实现，降采样后 8×8 窗口；仅无损外的有损路径计算；SSIM 比较核心为将来查重确认层复用）                                                |
| `src/worker/protocol.ts`         | 主线程 / Worker 消息协议（compress / preview / result / error）                                                                                                          |
| `src/ui/PreviewDialog.vue`       | 预览弹窗：前后对比、按格式渲染的参数面板、重新压缩                                                                                                                       |
| `src/ui/preview.ts`              | 弹窗承载：思源 `Dialog` + 渲染函数挂载（保证 reactive 字段刷新）                                                                                                         |
| `src/ui/SettingsPanel.vue`       | 设置面板：`SySettingPanel`（共享 lib）承载，按格式分组的全局默认参数，保存 / 恢复默认                                                                                    |
| `src/ui/settings.ts`             | 面板编排：每次 `openSetting()` 新建容器挂载、关闭即卸载；仅「保存」按钮落盘，压缩入口实时读取设置                                                                        |
| `src/ui/image-viewer.ts`         | 图片放大查看：懒加载内核伺服的 viewerjs 脚本（复用内核查看器，零 npm 依赖），预览弹窗点击图片接入                                                                        |
| `src/management/`                | 图片管理底座：`scan.ts` 资产扫描与引用枚举、`api.ts` 内核 API 请求封装、`rewrite.ts` 引用重写引擎（relinkAsset mappings 定式，见 docs/management.md）                    |
| `src/ui/ManagementPanel.vue`     | 管理面板：`SySettingPanel` 壳（双入口共用，scope 区分工作空间 / 单文档），资产列表（引用状态徽标 / 缺失标记）+ 单张压缩入口；整理/查重/转码页签占位                      |
| `src/ui/management.ts`           | 面板编排：每次打开新建容器挂载、关闭即卸载；扫描注入（workspace → scanWorkspaceAssets / document → scanDocAssets）；单张压缩复用 compressSingleImage                     |
| `src/utils/index.ts`             | `getDomByVueComponent(component)`，把 Vue 组件挂成 DOM                                                                                                                   |
| `src/types/index.d.ts`           | 本插件无自定义 `Window` 扩展（模板遗留已清理）；思源基础全局类型由 `sy-api` lib 提供                                                                                     |
| `src/types/vue.d.ts`             | `*.vue` 模块声明，供 `tsc` 检查                                                                                                                                          |
| `src/env.d.ts`                   | `*.scss` 模块声明                                                                                                                                                        |
| `sy-vite-component`（lib）       | 思源风格基础控件（`Sy` 前缀）+ 自定义组合控件（`Custom` 前缀，如 `CustomNumberSlider`），共享 lib：`packages/lib/sy-vite-component`                                      |
| `src/i18n/`                      | `en_US.json`、`zh_CN.json`（**下划线**命名，与 `plugin.json` 里的 `zh-CN` 键名不同）                                                                                     |

模板自带的 `src/api.ts`（思源 API 封装）已删除——需要思源 API 时引入 `sy-api` lib（`packages/lib/sy-api`）。

`plugin.json` **不是源文件**：由根 `bazaar.json` 的 `types.plugin` 与包内 `meta.json` 经根工厂 `scripts/vite-plugin-config.ts` 的 `resolvePluginMeta()` 合成，再由 `emitPluginJson` 插件写入 `dist/`。

### 构建要点

- `package.json` 的 `build` / `dev` 都是 `vite build`（watch 加 `--watch`），构建编排全部在根 `scripts/vite-plugin-config.ts` 工厂；watch 与 production 一律构建到包内 `dist/`
- 工厂负责静态资源复制（`README*.md`、`icon.png`、`preview.png`、`src/i18n/**` 摊平到 `dist/i18n/`）、元数据合成、生产构建注入 LICENSE banner 并由 `vite-plugin-zip-pack` 打包 `dist/` 为 `package.zip`
- **压缩功能产物形态**（体积关键，勿回退为内联）：Worker 经 `?worker&url` 外置为 `dist/assets/` 真实文件；wasm 全部为独立文件——jsquash 8 个 + `magick.wasm`（15.13MB，`@imagemagick/magick-wasm/dist/x64/`）由包内 `viteStaticCopy` 平铺复制到 `dist/assets/`；包级 `wasmExternalize()` vite 插件把 jsquash glue 的 wasm 静态资产引用改写为运行时解析（必须注入 `worker.plugins`）。wasm 在对应格式首次压缩时由 worker fetch，URL 约定 `{origin}/plugins/<name>/assets/`（依赖内核把 `data/plugins/<name>/` 伺服在 `/plugins/<name>/`）
- 依赖分层：`@imagemagick/magick-wasm` 在 `dependencies`（wasm 运行时按字节加载）；jsquash 全系在 `devDependencies`
- `@` 别名由 vite 原生 `resolve.tsconfigPaths` 从包内 `tsconfig.json` 的 `paths` 读取
- `siyuan` 依赖为 `catalog`（与仓库内其他插件包一致）

### 关键约定

1. 界面文案统一走 `this.i18n.*`
2. `Window._sy_image_manager` 命名空间存放插件对外暴露的接口
3. `meta.json` 的 `displayName` / `description` 需带 `default` 文案（`pnpm check` 校验）
4. 压缩管线：写回格式与尺寸不变（校验强制）；弹窗内参数为单次值、不写回设置；动图 GIF 仅无损 optimize；压缩效果验证随实际使用进行，不设单独实测轮次
