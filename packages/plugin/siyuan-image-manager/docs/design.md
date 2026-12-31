# 图片压缩设计文档（siyuan-image-manager）

> 状态：**草案**。技术选型已定；支持的图片类型清单已依据思源内核代码（`build` 分支 @ `9b052a8`）确认，见 §3.1，遗留问题见文末「待确认事项」。

## 1. 目标

对思源工作空间中的图片文件做体积优化，**保持文件名与路径不变**（块引用与 emoji 引用无需改动）。用户可对每种格式单独决定压缩参数。支持**批量处理**与**单张处理**两种入口；写回前可预览压缩结果与相关信息（见 §5）。

两条硬性约束（来自需求确认）：

1. **不转码格式**：TIFF 用户不接受转码，GIF/TIFF 保留原格式做优化；JPEG/PNG/WebP 重编码时保持原格式
2. **实况照片跳过**：HEIC / HEIF / MOV（含 Live Photo 的成对文件）不做处理，仅标记跳过
3. **加密笔记本跳过**：内核对加密 box 资源一律拒绝 `getFile`/`putFile`（防密文泄漏/明文污染，code -3），现有插件 API 无法覆盖——检测到即跳过并提示（源码核对结论，见 [impl-single-image.md](./impl-single-image.md)）。2026-12-21 复核：读与压缩通路可行、**原位写回不可行**，唯一替代路线（上传新文件+改写引用+手动回收）对压缩场景过重，维持跳过策略；通路与路线记录见 impl 专节
4. **不改名、完整路径为键**（内核依据，2026-12-21 探索确认，命名细节见 [management.md](./management.md#311-资产落盘命名规则内核事实2026-12-21-探索代理确认)）：文档 DOM 引用带 NodeID 的完整文件名，压缩只替换内容、不改名（与内核「历史回滚保持原名」机制兼容）；内核重名策略是同名不同内容 → 生成全新 NodeID，**同名 ≠ 同文件**——路径判定与写回一律以完整路径（含 `?box=`）为键（read/writeback 的候选路径探测 + 实际命中路径写回与此一致）

范围约束：处理对象为**内部 `assets/` 与工作空间 `emojis/` 目录下的本地文件**（emojis 为用户自定义表情图标，在文档中经 `:name:` 引用渲染为图片，处理规则与 assets 完全一致——同一 §3.2 矩阵）。外链图片（`https://…`）无法写回、不在插件管辖内；内核侧 TIFF/HEIC 预览也只对内部 assets 链接生效（外部链接退化为下载），二者一致。

## 2. 技术选型

| 层            | 选型                                                                                     | 说明                                                                                                                                                           |
| ------------- | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 主力编码/解码 | `@jsquash/jpeg` / `@jsquash/png` / `@jsquash/webp` / `@jsquash/oxipng` / `@jsquash/avif` | Squoosh codec wasm，npm 开箱即用；统一 `decode(arrayBuffer) → ImageData`、`encode(ImageData, options) → ArrayBuffer` 契约                                      |
| GIF/TIFF 处理 | `@imagemagick/magick-wasm`                                                               | ImageMagick 官方 wasm（Apache-2.0）。GIF：`-layers optimize` 无损帧优化 + 量化有损重编码；TIFF：LZW/Deflate/ZIP 无损重压缩，有损档可选但默认关闭               |
| 实况照片检测  | 自实现 magic bytes 读取                                                                  | `ftyp` box brand ∈ {`heic`, `heix`, `msf1`, `mif1`} → HEIC；`ftyp qt` → MOV。扩展名（`.heic`/`.heif`/`.mov`）为快速路径，magic bytes 兜底                      |
| 多帧检测      | 自实现格式嗅探                                                                           | jsquash 编解码管线是单帧 `ImageData`，会丢失多帧动画：APNG 按 `acTL` chunk、WebP 按 `ANIM` chunk、GIF 按图像描述符帧数（>1 为动画）检测，命中即跳过（见 §3.2） |

备选方案对比（libcaesium-wasm、pica、browser-image-compression、UTIF.js）见仓库会话结论，不在此展开；关键结论：JPEG/PNG/WebP 上双方编码器同源（mozjpeg / oxipng(zopfli) / libwebp），选 jsquash 是因为 npm 可直接接入、按格式分包按需引入。

## 3. 格式处理矩阵

### 3.1 思源侧格式事实（来源：内核 `build` 分支 @ `9b052a8`，只读代码确认）

- 内核与前端共同的「图片资源」扩展名共 19 项（`SiYuanAssetsImage`）：`.apng` `.ico` `.cur` `.jpg` `.jpe` `.jpeg` `.jfif` `.pjp` `.pjpeg` `.png` `.gif` `.webp` `.bmp` `.svg` `.avif` `.tiff` `.tif` `.heic` `.heif`
- 内核 `assetInlineMediaType` 白名单决定内联显示：JPEG 六变体（`.jpg/.jpe/.jpeg/.jfif/.pjp/.pjpeg` → `image/jpeg`）、png/apng、gif、webp、bmp、ico/cur、avif、heic/heif、tif/tiff；SVG 走独立分支（`serveSVG` sanitize，失败返回 422 不显示）
- **TIFF / HEIC 由内核转码后显示**：`tiffpreview` 与 `kernel/heif` 输出 JPEG 预览，且仅对内部 `assets/` 链接生效（前端 `isBrowserRenderableImagePath` 限制；外部链接退化为下载）。对插件含义：思源里 TIFF/HEIC 的显示不依赖原文件格式，但**写回时必须保持原格式**（约束 #1），否则用户对「文件」的预期被破坏
- `.ico/.cur/.avif` 的渲染依赖 Chromium 解码能力，内核无转码兜底——压缩产物若损坏会直接无法显示，写回前的产物校验（§5）必须覆盖

### 3.2 处理矩阵（按扩展名归一到格式）

扩展名 → 格式归一：六个 JPEG 变体（`.jpg/.jpe/.jpeg/.jfif/.pjp/.pjpeg`）是同一格式（各变体只是元数据/头部差异），统一按 JPEG 处理；`.tif/.tiff` 同理。

| 格式（扩展名）                               | 解码             | 编码/优化                         | 有损                                     | 无损                                | 实现层         | 备注                                                                                                                                 |
| -------------------------------------------- | ---------------- | --------------------------------- | ---------------------------------------- | ----------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| JPEG（.jpg/.jpe/.jpeg/.jfif/.pjp/.pjpeg）    | `@jsquash/jpeg`  | `@jsquash/jpeg` encode（mozjpeg） | ✅ quality / 渐进式 / 色度抽样           | —                                   | jsquash        | 主力路径                                                                                                                             |
| PNG（.png）                                  | `@jsquash/png`   | `@jsquash/oxipng` optimise        | ❌（jsquash 无 imagequant）              | ✅ 优化级别                         | jsquash        | 主力路径                                                                                                                             |
| WebP（.webp，静态）                          | `@jsquash/webp`  | `@jsquash/webp` encode（libwebp） | ✅ quality / method                      | ✅ lossless / near-lossless         | jsquash        | 动画 WebP（`ANIM` chunk）跳过                                                                                                        |
| AVIF（.avif，静态）                          | `@jsquash/avif`  | `@jsquash/avif` encode            | ✅ quality                               | ✅ lossless                         | jsquash        | 动画 AVIF 跳过（检测方式待确认 #4）                                                                                                  |
| GIF（.gif）                                  | magick-wasm 直读 | magick-wasm                       | ✅ 调色板量化（仅静图，颜色数可调）      | ✅ `-layers optimize`（静图与动图） | magick-wasm    | 动画 GIF 放行走无损 optimize（2026-12-08 放行，固定无损）                                                                            |
| TIFF（.tif/.tiff）                           | magick-wasm 直读 | magick-wasm                       | 门控可选：需设置面板启用「允许有损压缩」 | ✅ Deflate/ZIP 重压缩（默认）       | magick-wasm    | 内核靠转码预览显示，写回保持原格式                                                                                                   |
| JXL（.jxl）                                  | 待 spike         | 待 spike                          | 待确认（libjxl 有损/无损双档均强）       | 待确认                              | 待定           | **TODO（2026-12-11）**：思源 3.9.1 起前端原生渲染（Chromium 155+，无内核转码兜底，见 siyuan-note/siyuan#22020）；接入待 spike，见 §6 |
| BMP（.bmp）                                  | —                | —                                 | —                                        | —                                   | 跳过           | 收益有限，不做处理                                                                                                                   |
| APNG（.apng）                                | —                | —                                 | —                                        | —                                   | 跳过           | `acTL` chunk 检测；多帧，单帧管线会丢帧                                                                                              |
| ICO / CUR（.ico/.cur）                       | —                | —                                 | —                                        | —                                   | 跳过           | 多帧 icon + 文件本身极小，无压缩价值                                                                                                 |
| SVG（.svg）                                  | —                | —                                 | —                                        | —                                   | 跳过           | 文本格式，不走像素管线                                                                                                               |
| 加密笔记本资源（src 带 `?box=`、文件名脱敏） | —                | —                                 | —                                        | —                                   | 检测命中即跳过 | 内核拒绝文件 API（code -3）；2026-12-21 复核读/压可行、原位写回不可行（见 impl 专节），维持跳过                                      |
| HEIC / HEIF / MOV                            | —                | —                                 | —                                        | —                                   | 检测命中即跳过 | 含 Live Photo 成对文件                                                                                                               |

> TODO：jsquash 各包 encode 的 options 字段名以对应包 README 为准（如 `@jsquash/jpeg` 的 `quality`/`progressive`、`@jsquash/oxipng` 的 `level`/`interlace`），接入时逐个核对后固化到 §4 参数表。

## 4. 用户参数模型

- 每种格式一个独立参数组，用户在设置界面（思源 `Setting`）中按格式调整；所有参数项带默认值，用户不改则用默认
- 参数持久化走插件 `saveData`/`loadData`，结构带 `schemaVersion` 字段，升级时做兼容迁移
- 参数按「有损 / 无损」分组展示

**设置面板决策（2026-12-10 定稿；载体参照 `siyuan-ignoreeditor` 的 `SettingPage` 先例改进）**：

- **面板载体**：共享 lib `sy-vite-component` 的 **`SySettingPanel`**（b3-dialog 风格 Vue 面板：`v-model:show` / `zIndex` / `width` / `height`，header 插槽、拖拽移动与八方向缩放、scrim 点击关闭全部内置）——**不使用思源 `Setting` 类**（省去 `createActionElement` / `confirmCallback` / destroy 时序问题）
- **挂载与清理**：`openSetting()` 新建容器 div → `createApp(SettingsPanel, { onClose })` → mount → append body；`onClose` 里 `unmount()` + `div.remove()`（ignoreeditor `App.vue` 同款，注册 `window._sy_image_manager.openSetting` 走关键约定 2）；面板内存态随关闭天然丢弃，无「取消还原」问题
- **写入时机**：仅面板内「保存」按钮点击时写入（`saveSettings`），其余时刻一律只读；弹窗内的单次参数永不落盘（既有决策）
- **配置文件生命周期**：首次「保存」前配置文件不存在；单张压缩流程在预览面板弹出时实时 `loadSettings` 读取（不在 onload 缓存复用），读取失败（文件不存在 / 解析失败 / schema 不匹配）回退默认值——`loadSettings` 的字段级合并已实现该语义
- **不采用独立设置窗口**（`settingsWindow` 不做）；`meta.json` 已声明 `disabledInPublish: true`——插件功能本质是对工作空间的写操作，发布只读端整体禁用
- **不做全局预设**（原待确认 #2 关闭）；提供「恢复默认值」按钮——一键把面板参数重置为 `DEFAULT_PARAMS`（仅内存态，仍需「保存」落盘）
- **TIFF 有损档（2026-12-10 门控化）**：设置面板仅提供「允许有损压缩」开关（`allowLossy`，默认关）+ 常驻画质损失文案；启用后压缩弹窗才出现有损选项（无损开关 + quality），未启用时压缩一律无损（适配器按 `allowLossy` 强制，防历史存储漏过）；是否再弹窗二次确认稍后决定
- **GIF 组**：加文案说明「动图固定无损帧优化，参数仅对静图生效」；静图默认开无损
- **控件选型**：布尔开关 `SyCheckbox`（= b3-switch）、下拉 `SySelect`（色度抽样）、文本/数字 `SyInput`、按钮 `SyButton`；滑条 lib 未封装，用原生 `b3-slider`（预览面板已实测）；布局用 `fn__*` 工具类，不写功能级控件样式覆盖（lib 约定）
- **移动端**：`SySettingPanel` 默认 60vw/80vh，移动端按 `isMobile` 传 92vw/92vh（预览面板 mobile 先例）

默认值（实现口径以 `src/core/settings.ts` 的 `DEFAULT_PARAMS` 为准，本表为早期草案）：

| 格式 | 参数                   | 默认值                                                   |
| ---- | ---------------------- | -------------------------------------------------------- |
| JPEG | quality                | 0.80                                                     |
| JPEG | progressive            | true                                                     |
| JPEG | chroma subsampling     | 420                                                      |
| PNG  | oxipng level           | 中（具体档位待核对）                                     |
| WebP | quality                | 0.80                                                     |
| WebP | method                 | 4                                                        |
| AVIF | quality                | 0.60（AVIF 常用档位低于 JPEG）                           |
| AVIF | lossless               | false                                                    |
| GIF  | 模式                   | 无损帧优化（静图默认无损）                               |
| GIF  | 量化颜色数（有损模式） | 实现为 quality 0–100 → colors 2–256 映射（见 impl 文档） |
| TIFF | 压缩算法               | Deflate                                                  |
| TIFF | deflate level          | 6（Balanced）                                            |
| TIFF | 允许有损压缩（门控）   | false（启用后压缩弹窗可选有损）                          |
| TIFF | 有损模式开关           | true（压缩弹窗内选择，仅门控开启时可见）                 |

> 注：gif 默认无损已同步进代码（`DEFAULT_PARAMS.gif.lossless = true`）。

## 5. 架构

```
扫描阶段   收集图片文件（assets 文档引用 + emojis 目录枚举）    ← 方式待确认 #3/#4
   ↓        （emojis 文件不依赖文档引用，直接遍历目录；动画表情同样被多帧检测跳过）
   ↓
检测阶段   扩展名快速路径 + magic bytes 兜底
   ↓        ├─ HEIC/HEIF/MOV → 标记 skipped（实况照片/不支持的宿主格式）
   ↓        ├─ 动画帧：APNG（acTL）/ 动画 WebP（ANIM）→ 标记 skipped（防丢帧）；动画 GIF → magick 集合管线（固定无损 optimize）
   ↓        ├─ BMP / SVG / ICO/CUR → 标记 skipped（无处理价值/不走像素管线）
   ↓        └─ 其余 → 进入处理队列
处理阶段   Worker 内按格式分发：
             ├─ jsquash 路径：decode → ImageData → encode(options)
             └─ magick-wasm 路径：直读 → ImageMagick 操作 → 写出
             产物统一暂存（内存 buffer，即「临时文件」，预览与写回共用同一份数据）
   ↓
预览阶段   单张模式：必经，展示处理结果等待确认（见下）
             批量模式：默认直接写回；可配置「逐张确认」开关
   ↓        ├─ 确认 → 写回阶段
             └─ 放弃 → 丢弃暂存 buffer，原文件不动
写回阶段   原子写回：校验产物可解析 → putFile 替换原文件；失败保留原文件并报告
```

处理模式与预览：

1. **单张处理入口**：针对单个图片触发压缩，强制经过预览确认。已确认挂载 `open-menu-image` 事件：往 `detail.menu` 追加菜单项，经 `detail.element.querySelector("img")` 取 `data-src`（详见 [impl-single-image.md](./impl-single-image.md)）
2. **预览面板内容**（数据全部来自压缩产物与原始文件，无额外计算成本）：
   - 前后对比图：原图与压缩图并排/切换展示（产物 buffer 直接 `URL.createObjectURL` 生成 blob URL，同格式可直接 `<img>` 渲染；TIFF 由内核预览通道兜底）
   - 信息：原/新文件大小、节省比例、尺寸（不变，作校验展示）、格式、本次所用参数、处理耗时
   - 不保存任何修改（产物未写回），放弃后内存即释放
3. **临时文件复用**：预览与原子写回共用同一份产物暂存——确认写回时不再重算，直接进入校验 + `putFile`；这也是预览「零额外开销」的来源

工程约定：

1. **Worker 隔离**：压缩全部在 Web Worker 内执行，主线程只做调度与 UI；多图串行处理（复用单实例，避免 worker 池无序膨胀）
2. **懒加载**：`magick-wasm` 体积大（数 MB），必须动态 `import()`——仅当队列中出现 GIF/TIFF 时加载；jsquash 按格式分包，只打包启用的格式
3. **取消与进度**：处理队列支持取消（对应当前任务），按文件粒度上报进度
4. **Vite 适配**：jsquash 已知需 `optimizeDeps.exclude`（官方文档说明）；接入时验证 `pnpm build` 产物中 wasm 资产正确 emit 且运行时路径可达——这是本次选型的主要构建风险点，最早验证
5. **许可**：jsquash 与 magick-wasm 均 Apache-2.0。对象形式分发需满足 Apache-2.0 §4(a)/(d)：`package.zip` 内提供第三方许可文档（如 `dist/THIRD-PARTY-NOTICES`——组件清单 + Apache-2.0 全文一份，所有 Apache-2.0 组件共用 + 各组件 NOTICE 内容，若上游携带则收入）；根工厂注入的 JS banner 只承载本包 MPL-2.0 声明与一行指路，**不能替代全文副本**。接入依赖时 TODO：核对各 npm 包是否携带 NOTICE / 额外版权声明文件

## 6. 待确认事项

已决策（2026-12-10）：全局预设**不做**（原 #2）；动画格式检测已实现（原 #1）；jsquash/magick-wasm 版本与参数 schema 已锁定（原 #6，见 `package.json` 与 `src/core/settings.ts`）。

**设置面板载体变更（2026-12-10）**：原定思源 `Setting` 类方案，核对完成后改用 `SySettingPanel` 共享 lib 面板（参照 siyuan-ignoreeditor 先例，见 §4）。原核对结论（源码 `app/src/plugin/Setting.ts` + 本地 `plugin-sample-ref` / `plugin-sample-vite-vue-ref`）作废存档：`Setting` 无取消回调、`createActionElement` 每次重建、`destroyCallback` 保存关闭时也触发、`b3-select`/`b3-text-field` 等类名存在——这些不再是本插件的实现约束，但 lib 的 `SySettingPanel` / `SyCheckbox` / `SySelect` / `SyInput` 正是同套 `b3-*` 样式的封装，类名核对结论由 lib 层继承。

剩余：

1. **TIFF 有损是否需要弹窗二次确认**（当前定为面板内文案提醒，稍后决定）
2. **移动端实机确认**：`SySettingPanel` 92vw/92vh 下长表单（6 格式参数组）的滚动表现
3. **assets 扫描方式**：单张模式入口已确认（`open-menu-image` 事件 + 路径解析与落盘三级规则，见 [impl-single-image.md](./impl-single-image.md)）；批量模式的文档图片枚举方式仍 TODO
4. **emojis 处理细节**：目录已确认（`data/emojis/`，文件 API 可用，SVG 跳过，`appearance/emojis/` 勿动）；剩余——遍历范围、独立开关、最小体积阈值
5. **批量模式「逐张确认」开关**：是否提供、默认值，接入时结合预览面板交互定稿
6. **JXL（JPEG XL）接入 spike**（2026-12-11 新增 TODO，背景见 §3.2 矩阵与 [siyuan#22020](https://github.com/siyuan-note/siyuan/issues/22020)）：
   - 思源 3.9.1 起 `.jxl` 前端原生渲染（Electron 45 / Chromium 155+），**无内核转码兜底**——产物损坏即无法显示，回读校验为硬要求
   - **候选路径 A**：`@jsquash/jxl` v1.3.0（npm 已存在，Squoosh 同源，decode/encode 契约与现有 jsquash 家族一致）——需核对 encode options 字段名（确认项 G 流程）、ST/MT 构建形态（参照 avif/oxipng 直连 ST 子路径先例）、wasm 体积
   - **候选路径 B**：magick-wasm（当前 0.0.47）枚举含 `MagickFormat.Jxl`，但 JXL coder 依赖构建时编入 libjxl delegate，**能否解码/编码需 Node 脚本实测**
   - **检测难点**：动画 JXL 无单 chunk 标记（不同于 APNG `acTL` / WebP `ANIM`），帧在码流内——首版建议保守处理（静图处理或动画跳过策略待 spike 定）
   - 其余改动面：`format.ts` 嗅探（裸码流 `FF 0A` 特征弱需扩展名兜底；容器签名 `00 00 00 0C 4A 58 4C 46 ...`）、`JxlParams`、worker 分派、UI 参数组、`viteStaticCopy` wasm 条目、README 支持格式表

## 7. 后续功能规划（图片管理阶段，2026-12-12 记录；2026-12-20 详细设计拆分至 [management.md](./management.md)）

以下功能不在压缩模块范围，统一规划在图片管理阶段。共同依赖是**「图片引用重写」能力**：扫描文档中的图片引用并改写（markdown 链接 / `<img>` 标签 / 嵌入块等多种形态）、跨文档引用覆盖、`.sy` 修改方式核对（内核事务语义）——**转格式压缩与图片整理在该能力上是重合功能，应共用同一套扫描/改写/清理实现**。入口设计（顶栏工作空间全局入口 + 文档菜单当前文档入口，同一功能不同范围）与公共底座、实施顺序见 management.md。

### 7.1 图片整理

按图片放入思源的日期整理归档（README 计划功能 #2）。设计细节待该阶段动工时补充。

### 7.2 图片查重

三级漏斗：字节哈希（精确重复）→ pHash 指纹（感知近重复，降采样逻辑复用）→ SSIM 确认（复用 `computeSimilarity`，见 [compare.md](./compare.md) §5）。指纹持久化与增量索引待设计。

### 7.3 转格式压缩（2026-12-12 记录；入口与交互形态 2026-12-12 定稿）

**定位**：与图片整理相邻的重合功能——两者都依赖引用重写。**独立功能入口**，不复用现有压缩弹窗。

**背景**：浏览器（Chrome/Edge）「复制图片」把剪贴板统一为 `image/png`（Chromium 解码后重编码），网页照片粘贴入库后膨胀 5–10 倍，oxipng 无损优化对照片型 PNG 收益有限（10–30% 封顶）。

**入口与交互形态（2026-12-12 定稿；2026-12-20 增补双入口）**：

- **独立子菜单**「转换格式压缩」：挂在「图片管理」根菜单下，与「压缩图片」并列（`open-menu-image` 内按图片格式条件显示）——**单张处理入口**；另在图片管理面板提供列表化处理入口（批量友好，见 [management.md](./management.md) §3.5），两入口发布均绑定引用更新就绪
- **目标格式白名单**：压缩效果好的组合——**静态 PNG → JPEG / WebP**（照片型收益主战场）；白名单之外的图片（动图、GIF/TIFF/其他格式）**隐藏右键菜单项**；若扩展名与嗅探结果不符（改名图）点击时提示「格式不支持」兜底
- **独立弹窗**：与压缩预览弹窗分离——弹窗内可选目标格式（各带推荐参数），预览对比原 PNG 与转码产物（体积 / 相似度），「应用」写新格式文件
- 菜单显示时的格式判定用**扩展名快速路径**（读文件嗅探有 IO 成本，点击时再做 magic bytes 复核）

**方案**：

- 产物写为**同 basename 新扩展名**的新文件（`assets/x.png` → `assets/x.jpeg`），原文件保留；新文件名**保留原名的 NodeID 尾缀**、仅替换最后一段扩展名，勿重新生成新名（命名规则见 [management.md](./management.md#311-资产落盘命名规则内核事实2026-12-21-探索代理确认)）
- 引用更新（`assets/x.png` → `assets/x.jpeg` 链接改写）由图片整理的引用重写能力完成，压缩与整理共用扫描/改写/旧文件清理逻辑
- **发布时序约束**：转码压缩与引用更新绑定同一版本发布——单独发布会产生孤立文件且文档显示不变，价值低；引用更新未落地前不实现/不发布转码压缩

**约束与要点**：

- 扩展名决定内核 MIME 伺服（`assetInlineMediaType` 白名单）——转码内容装 `.png` 旧文件会破图，**必须换文件名**（硬性约束）
- 触发面：仅**照片型 PNG**（截图/图表转码负收益 + 文字振铃伪影）；照片型检测（唯一颜色数/噪声估计，纯 JS）作为前置建议
- 含 alpha 的 PNG：JPEG 不支持透明——目标格式按图片特征过滤（含 alpha 时仅 WebP 或提示）
- 设置门控：「允许转码」默认关（参照 TIFF 门控模式）
- 改动清单：独立弹窗组件与流程（目标格式选择、跨格式相似度对比、blob MIME 按目标格式）、`validateOutput` 目标格式模式、菜单条件显示逻辑
- 阶段 2 待确认（并入 §6）：引用形态清单、`.sy` 修改方式、旧文件清理的引用计数确认
