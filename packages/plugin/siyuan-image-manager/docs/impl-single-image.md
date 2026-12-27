# 实现计划：单张图片处理（暂存）

> 状态：**依赖确认已完成**（两个源码探索代理 + 智能体复核，基于本仓库思源源码，2026-11-28）。结论已并入下文，动工前的剩余核对项见文末。总体设计见 [design.md](./design.md)。批量队列 / emojis 目录 / 整理 / 查重不在本期范围。

## 范围裁剪（阶段划分）

- **阶段一（MVP）**：jsquash 四格式（JPEG 变体 / PNG / 静态 WebP / 静态 AVIF）的单张压缩 + 预览 + 写回；参数使用内置默认值（持久化结构就绪但不做设置 UI）
- **阶段二**：magick-wasm 适配器（静态 GIF / TIFF）、设置界面、批量队列
- **范围外（当前 API 无法覆盖）**：加密笔记本资源——内核对加密 box 一律拒绝 `getFile`/`putFile`（file.go:384-386、704-706，防密文泄漏/明文污染），需内核新增加密感知 API 才可行。MVP 做检测并跳过 + 提示
- 理由：magick-wasm 的 wasm 资产与体积是最大构建风险，MVP 先把「读取 → 压缩 → 预览 → 写回」全链路跑通

## 功能模块清单

按依赖顺序（前 → 后）：

| #   | 模块           | 文件（拟定）                                     | 职责                                                                                                                                                                                                                                                                                                                                     | 依据（已确认）      |
| --- | -------------- | ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| 1   | 格式检测       | `src/core/format.ts`                             | 扩展名归一（JPEG 六变体 → JPEG）+ **magic bytes 全量嗅探**（上传/导入不转换格式、用户改名可致扩展名失真，不能只信扩展名；可参考内核 `mimetype.Detect`）；跳过规则：HEIC/MOV、动画 APNG（`acTL`）/动画 WebP（`ANIM`）/动画 GIF（帧数>1）、BMP/SVG/ICO/CUR、SVG、加密笔记本资源                                                            | 源码核对 #C         |
| 2   | 文件读取       | `src/core/read.ts`                               | 路径解析：取 `data-src` → `getDecodedPath` 解码 → 剥 `?style=thumb` → 识别 `?box=` → 排除 `file://`、盘符等非内核路径 → 映射为**工作空间根基准**的 `/data/...` 路径；裸 fetch `/api/file/getFile` 读原始字节（返回即二进制非 JSON 包装；失败 HTTP **202** + `{code,msg}`，sy-api 现封装不适用）                                          | 源码核对 #B/#D      |
| 3   | 参数模型       | `src/core/settings.ts`                           | 每格式默认参数常量 + `saveData`/`loadData` 持久化结构（带 `schemaVersion`；本期只读默认值）                                                                                                                                                                                                                                              | —                   |
| 4   | 压缩 Worker    | `src/worker/compress.worker.ts`                  | Worker 主体、串行队列、进度/取消消息协议；产物暂存 buffer 传出                                                                                                                                                                                                                                                                           | 构建 spike          |
| 5   | jsquash 适配器 | `src/worker/adapters/jsquash.ts`                 | 各格式 `decode(arrayBuffer) → ImageData → encode(imageData, options)`；wasm 初始化方式核对                                                                                                                                                                                                                                               | 各包 README         |
| 6   | magick 适配器  | `src/worker/adapters/magick.ts`                  | （阶段二）静态 GIF `-layers optimize`/量化、TIFF Deflate 重压缩；动态 `import()` 懒加载                                                                                                                                                                                                                                                  | 构建 spike          |
| 7   | 产物校验       | `src/core/validate.ts`                           | 产物可解析性回读（同格式 decode 一次）、尺寸一致性校验（尺寸必须不变）                                                                                                                                                                                                                                                                   | —                   |
| 8   | 预览对话框     | `src/ui/PreviewDialog.vue` + `src/ui/preview.ts` | 思源 `Dialog` 承载 Vue 组件：前后对比图（blob URL）、大小/节省比例/尺寸/格式/参数/耗时；确认 / 放弃                                                                                                                                                                                                                                      | Dialog 构造细节核对 |
| 9   | 写回           | `src/core/writeback.ts`                          | `putFile` **multipart 表单**（`path`/`isDir=false`/`file` 二进制/`modTime`），路径基准**工作空间根**（`/data/assets/...`、`/data/<boxID>/assets/...`、`/data/emojis/...`），覆盖写；失败自校验（putFile 静默失败，写回后重读比对字节数）；成功后调 `reloadProtyle` 重载受影响编辑器刷新图片显示（已定方案，弃用 img cache-busting 参数） | 源码核对 #D/#H      |
| 10  | 入口注册       | `src/index.ts` 增量                              | `eventBus.on("open-menu-image", ...)`：往 `detail.menu` **追加菜单项**（不自己弹菜单）；`detail.element.querySelector("img")` 取 `data-src`；i18n 文案；加密笔记本 / 跳过格式的提示                                                                                                                                                      | 源码核对 #A         |
| 11  | 构建适配       | `vite.config.ts` / 包内配置                      | Worker 打包（`new Worker(new URL(...), { type: "module" })`）在 lib CJS 产物下的正确性；jsquash wasm 资产 emit 与运行时可达；`optimizeDeps.exclude`                                                                                                                                                                                      | 构建 spike          |

模块间依赖：1 → 2 → (3, 4, 5) → 7 → 8 → 9；10 串起全链路；11 是 4/5/6 的前置构建验证。

## 已确认结论（源码核对，2026-11-28）

- **A 入口**：触发点唯一（`protyle.ts` 图片菜单组装处）；`detail = { protyle, element, menu }`；`element` 是 `.img` 容器，`querySelector("img")` 取 `data-src`；菜单实例即 `detail.menu`（EventBus 注入）；只读右键路径无条件触发、移动端共享同一入口；另有 AV 单元格富文本图片入口（tableCellRichEditor.ts）——本期不接
- **B 路径**：规范存储形式是 `data-src`（相对工作空间 `data/`）；渲染时 src 被锚到内核 origin，`assets/x.png` 与 `/assets/x.png` 等价；路径部分已 URL 编码（`getDecodedPath` 解码）；`?style=thumb` 是内核缩略图参数（写回前剥掉）；`?box=<笔记本ID>` 表示资源在该笔记本本地；`file://`/盘符/`\\` 属内核读不到的本地路径，排除
- **C 格式一致性**：上传只取扩展名原样写盘、无转换；拖拽导入保留原扩展名；**存在扩展名失真路径** → 检测层必须 magic bytes 全量嗅探
- **D 文件 API**：`getFile` 返回原始字节（Content-Type 按扩展名 + mimetype 兜底），失败 HTTP 202 + `{code,msg}`（含 404）；`putFile` 为 **multipart**（`path`/`isDir`/`file` FileHeader/`modTime` 毫秒/`app`），覆盖写，新建文件名须过 `IsValidUploadFileName`，**路径基准是工作空间根而非 data/**（写资源必须 `/data/assets/x.png`），无请求大小硬限制（emoji 专用接口 10MB）
- **E Dialog**：待接入时对照 format-helper 先例核对构造参数（唯一未完成的 API 细节核对）
- **F 构建**：待构建 spike 实测（最阻塞项）
- **G jsquash 契约**：待逐包核对 README（init 方式 / encode options 字段名）
- **H 显示刷新**：内核资源响应带 `Last-Modified`、靠 mtime 重验证（覆盖后 304→200 重取）；但普通资源无 `Cache-Control`，浏览器启发式缓存可能先命中旧图；无现成 `reloadAsset` API。**已定方案**：写回成功后调 `reloadProtyle`（`app/src/protyle/util/reload.ts:18`）重载受影响的编辑器实例——刷新彻底，代价是编辑器重渲染（`detail.protyle` 已在入口事件中拿到，直接传给写回模块）

### 补充结论（全局/笔记本级 assets、加密笔记本、emojis）

- **assets 落盘三级规则**（`getAssetsDir`）：文档级 → 笔记本级 → 全局 `data/assets`；加密 box 强制笔记本级、禁用全局回退。**不能假设 `assets/x.png` 在全局**：带 `?box=` 的引用解析 box 后写 `/data/<boxID>/assets/...`；不带 `?box=` 的按 `GetAssetAbsPath` 语义（data 下搜索命中）确认落点
- **加密笔记本**：资源是 AES-256-GCM 单文件加密容器；磁盘名 `encryptedAssetName` = `<16位随机>-<blockID>.<原ext>`（2026-12-21 探索修正：早先记录的 `uuid-blockID.ext` 格式不准确），与原始文件名完全无关，原名+内容加密进容器元数据，可经内核 `LookupAssetOriginalName` 反查；**扩展名在脱敏名中保留**（可借此过滤图片）。渲染 src 带 `?box=`；锁定时伺服 403 fail-closed。`getFile`/`putFile` 读写全拒绝（code -3）→ **插件侧检测后跳过并提示**（2026-12-21 可行性复核：读与压缩可行、原位写回不可行，方法与路线已记录见下方专节，维持跳过策略）
- **emojis**：用户自定义图标在 `<workspace>/data/emojis/`（`appearance/emojis/` 是内置表情勿动）；引用 src 为 `/emojis/<文件名>`；可直接 `getFile`/`putFile`（`/data/emojis/x.png`）；SVG 跳过

## 剩余待办（动工时核对）

1. **构建 spike**（F，最阻塞）：✅ 已完成（2026-11-30，见下方「构建 spike 结论」）
2. **Dialog 构造参数**（E）：✅ 已按 plugin-sample.md §12 用法实现（`new Dialog({title, content, width, height})` + `dialog.element` 挂载 Vue），运行时行为待思源环境验证
3. **jsquash 各包 README**（G）：✅ 已按 node_modules 实测版本的类型声明核对（结论写入 `src/worker/adapters/jsquash.ts` 头注释）
4. 加密笔记本检测的落地方式：`?box=` 解析 box 加密状态，或首次 `getFile` 收到 202 后降级为跳过（后者更简单，MVP 采此——`readWorkspaceFile` 已按此实现）

## 构建 spike 结论（2026-11-30）

产物形态：完全自包含——`dist/index.js`（8.2 MB，gzip 2.8 MB）内含 inline worker（blob URL）与全部 wasm（data URI ×8），无外部 worker/wasm/chunk 文件。

关键决策：

1. jsquash 顶层入口不可用：`@jsquash/avif` index → encode.js 引用 MT 构建，即使运行时走 ST，rolldown 也会 emit 4.6 MB 的 pthread worker 文件——avif/oxipng 直连 ST 子路径，avif 包装语义在适配器内复刻
2. blob worker 无法解析外部 chunk 相对路径——worker 内动态 import 全部合并（rolldown 用 `codeSplitting: false`）
3. worker.format 用 `es`（blob worker 中 `import.meta` 仅 module worker 合法）
4. MT / pthread 全部排除：思源无 COOP/COEP，SharedArrayBuffer 不可用
5. 体积大头是 avif enc wasm（base64 ~4.7 MB）

## 管线冒烟验证（2026-11-30，Node 26 临时脚本，用后即删）

oxipng L2：1200×800 合成图 1.5 MB → 23 KB，输出有效；mozjpeg q80/progressive/420 返回 `ArrayBuffer`（不是 Uint8Array，适配器已按此处理），78 KB。`no-gain` 判定为预期行为（源图已是较优压缩时产物不缩小），UX 改为 info 提示「图片已接近最优压缩，本次未修改文件」而非错误。部署后如仍提示 no-gain，说明测试图确实已接近最优（已优化过的 PNG 截图、低质量 JPEG），可换大尺寸照片类源图验证；优化后续做（更小构建或 wasm 外置，需先解决插件 base URL 可靠解析）。

## Bug 记录：transfer 后 detached buffer 导致恒 no-gain（2026-12-01 修复）

compress() 以 transferable 方式把 read.data.buffer 移交给 Worker，之后主线程的 read.data 即 detached（byteLength = 0）。而 validateOutput 的 originalSize 与预览面板的 originalSize 都在 await compress 之后才取 read.data.length，恒为 0，导致所有图片误判 no-gain。修复：transfer 前用局部常量保存 originalSize（src/index.ts）。管线本身经 Node 冒烟验证无问题：网页典型 JPEG（q90/444/baseline）→ q80/progressive/420 收益 75.7%；webp q85 → q80/m4 收益 21.3%（转 JPEG 可达 45.5%）。

## 进度更新（2026-12-01）

- 用户实测：写入与 reloadProtyle 刷新成功，未出现失败场景
- 确认项补充：文档级 assets 引用含 ?box 参数（用户确认）
- read.ts 改为候选路径探测：无 ?box= 走全局 /data/assets；有 ?box= 依次探测笔记本级 /data/<box>/assets 与文档级 /data/<box>/<docDir>/assets（docDir 取自 protyle.path），写回用实际命中路径
- 已知边界：跨文档引用其他文档 assets 目录的图片会探测失败并提示跳过，不误写
- 新增：压缩中 showMessage 提示；预览对话框移动端 92vw/92vh
- 预览面板布局定稿：上下排列、宽度 99%（预留纵向滚动条）、高度自适应、__body 滚动、底栏固定（container 显式 flex 化 + 固定 80vh/92vh）

## 参数面板与重新压缩（2026-12-01 新增）

- 预览面板新增「压缩参数」区（按格式渲染：jpeg 质量/渐进式/色度抽样、png 优化级别、webp 质量/编码力度、avif 质量/无损）与「重新压缩」按钮
- 数据流：index.ts 构造 reactive PreviewData（含 params 副本）传入 preview.ts；重新压缩以保留的原始字节副本重跑 Worker，校验通过后就地更新预览（失败/无收益保留当前产物并提示）
- 应用时把面板调好的参数写回 settings.params[format] 并 saveSettings 持久化为该格式默认值
- 压缩客户端不再 transfer 字节（structured clone），原始字节可复用；jpeg quality 口径统一为 0-100

## 决策记录（2026-12-01）

- 弹窗内参数为**单次值**：不写回 settings（「应用」只写文件），全局默认值由后续设置面板调整
- 用例模块拆分：单张压缩全流程从 index.ts 抽出为 `src/core/single-image.ts`（compressSingleImage + recompress/applyResult 辅助），入口类只保留生命周期、菜单注册与 ctx 组装；批量模式（阶段二）复用读取/检测/压缩/校验/写回各步骤
- compress 客户端不再 transfer 字节（structured clone），原始字节可重复用于重新压缩

## Bug 记录：根组件 props 快照导致弹窗数值不刷新（2026-12-01 修复）

Vue 根组件的 rootProps 在挂载时被拷贝进组件 props（不追踪后续修改），把 reactive 的 PreviewData 直接传给 createApp 后，重新压缩对字段的更新不会反映到弹窗——表现为「重新压缩无表现、大小比较不刷新」。修复：preview.ts 改用渲染函数挂载（setup 返回 `() => h(PreviewDialog, { ...data })`），每次渲染从 reactive 数据展开，重新压缩的字段更新即时生效。连带确认：重新压缩的进度提示（开始/完成 showMessage）与滑条数值指示器已就位。

## 有损/无损模式开关（2026-12-02 新增）

按 codec 实际能力（node_modules 类型声明核对）：jpeg 仅无损不可能（mozjpeg 有损重编码器）、png 仅无损（oxipng）、webp/avif 双模式。WebpParams 新增 lossless 开关（libwebp lossless=1，quality 不参与编码，适配器传 lossless: 1/0）；avif 的 lossless 已有。预览面板：webp/avif 增加无损开关，无损时隐藏质量滑条（lossless 下 quality 无意义）；png/jpeg 参数区保持单一模式不变。默认 webp lossless=false。schemaVersion 保持 1（loadSettings 按字段合并，旧存储缺字段自动回落默认）。

## 自适应布局与参数面板迁移（2026-12-02 新增）

- 图片区布局自适应初值按宽高比选择：横图（宽/高 > 1.2）上下堆叠（每张图更大），竖图/方图左右对比（两图完整可见且同高对齐，object-fit: contain）；工具栏提供「上下排列 / 左右对比」手动切换
- 参数面板从滚动区迁入固定底栏（与按钮常驻）：「调参 → 重新压缩 → 看图」迭代不再需要滚动
- 结构：__body（工具栏 + 图片区，唯一滚动区）→ __footer（params + actions，flex none）

## 构建产物体积优化（2026-12-06，方案 B 落地）

背景：index.js 曾达 7.85MB——rolldown 的 worker 构建对 glue 内 new URL(x.wasm, import.meta.url) 静态资产引用一律内联为 data URI（assetsInlineLimit 在 worker 构建不生效），且 blob worker 模式下这是正确性必需（blob base 无法解析相对路径）。

落地形态（全链实测验证）：

1. Worker 外置：?worker&inline 改 ?worker&url（真实文件 dist/assets/compress.worker-*.js）；主包输出为 CJS，import.meta 不可用，worker URL 按思源部署约定构造：{origin}/plugins/{pluginName}/assets/<basename>（pluginName 由 index.ts 传入 CompressService）
2. wasmExternalize() vite 插件：把 @jsquash glue 的 wasm 引用改写为非字面量（const __simWasmFileN = "..." + new URL(ident, import.meta.url)），脱离 rolldown 静态资产分析；需通过 worker.plugins 注入（worker 构建默认不跑包级插件）；正则需兼容双/单引号（oxipng glue 是单引号）

3. wasm 文件由 viteStaticCopy 平铺复制到 dist/assets/（rename: { stripBase: true }——该版本无 structured 选项；仅 ST 变体 8 个，pkg-parallel 与 @jsquash/png 排除）
4. 允许 worker codeSplitting：webp 的 simd/非 simd 动态 chunk 拆分（各约 20KB），运行时相对 worker URL 解析

结果：index.js 7.85MB 改为 89KB（-98.9%）；启动仅加载 index.js；worker（98KB）与 wasm（按格式 135KB~3.4MB）在首次压缩时加载并被浏览器缓存；package.zip 含全部 assets。

运行时 URL 约定（隐性依赖）：内核把 data/plugins/<name>/ 伺服在 /plugins/<name>/，wasm 必须与 worker chunk 同目录（assets/ 平铺）。

## GIF/TIFF 接入（2026-12-08）

阶段二 magick 适配器接入完成（`@imagemagick/magick-wasm`，0.0.47 起用，见下方 Bug 记录）。

**magick API 核对结论**（按包内 node_modules `index.d.ts` 实测，修正一轮早先的错误结论）：

- 加载：`initializeImageMagick(bytes)` 自控加载——wasm 是独立文件（`dist/x64/magick.wasm`，15.13MB），由适配器 `ensureMagick` fetch 绝对 URL（`/plugins/<name>/assets/magick.wasm`）后传字节，不走 glue 的自动 fetch
- **GIF 必须走集合**：`optimize()`（`-layers optimize`）与 `quantize()` 都定义在 `IMagickImageCollection`/`MagickImageCollection` 上，`IMagickImage` 上没有 optimize——GIF 压缩经 `MagickImageCollection.create(bytes)` + `images.write(Gif)`
- **修正**：早先「0.0.46 颜色数不可直调、以 quality 表达量化强度」的结论**不成立**——`QuantizeSettings.colors` 存在且单图/集合均可 `quantize(settings)`；且 GIF 编码器忽略 `quality` setter，调色板颜色数才是真正的有损强度旋钮。实现取 `quality 0–100 → colors 2–256` 映射（100 档 = 原始 256 色上限），集合级 quantize 让全部帧共享一套调色板（动图逐帧 quantize 会导致调色板闪烁）
- TIFF：无损 `img.setCompression(Zip)`，有损 `img.quality = q` + `setCompression(JPEG)`（注意 `compression` 是只读属性，写入口是 `setCompression` 方法）
- TIFF 产物 `<img>` 不渲染：压缩时同步产出 PNG 位图随 `AdapterOutput.preview` 返回，预览弹窗展示位图、写回仍为 TIFF；原图 TIFF 预览走 `preview()` 消息通道由 magick 解码

**构建 spike（2026-12-08，一次通过）**：magick-wasm 的 universal glue 在 worker 内动态 `import()` 可正常打包运行——`dist/assets/magick-*.js`（201KB）独立 chunk、无 `node:fs` 等 node 内置解析报错、wasm 经 viteStaticCopy 平铺到 `assets/magick.wasm`（15,867,133 字节）按需 fetch、index.js 无膨胀（92KB）。wasmExternalize 只匹配 `@jsquash` id，magick glue 无 wasm 静态资产引用（`initializeImageMagick` 传字节模式），无需改写。

**验证策略（2026-12-10 定稿）**：压缩功能**不安排单独的部署实测轮次**，随实际使用中对涉及图片观察验证。使用中遇到异常时对照以下清单排查：

- GIF/TIFF 压缩写回后格式与尺寸不变、可正常显示
- 动图 GIF optimize 后播放正常（disposal 优化帧在思源图片渲染下）
- magick.wasm 按需加载（15MB 应只在首次 gif/tiff 操作时 fetch；网络面板确认）
- 内核对 `.wasm` 的 Content-Type（`application/wasm` 最好；`ensureMagick` 用 fetch+字节传入，非流式编译可兜底）
- 四老格式（jpeg/png/webp/avif）行为无回归

## 动图 GIF 压缩（2026-12-08 新增，优先无损）

放行动画 GIF 进入压缩管线，动图**固定走无损** `-layers optimize`：

- 检测层 `detectImage` 放行 `gif + animated`（其余格式的动图——APNG / 动画 WebP / AVIF 序列——仍跳过，jsquash 不支持）
- 适配器 `compressGif` 按 `images.length > 1` 判定动图，**无视 lossless 参数强制 `optimize()`**；有损 quantize 仅对静图生效——集合量化共享全局调色板会污染内容差异大的帧（颜色偏差比逐帧量化更大），未实测前不放开
- 校验层 `validateOutput` 仅对 `expected.format === 'gif'` 放行动画产物（其余格式产物变多帧仍拒绝，防解码/编码错乱）
- 帧数经 `AdapterOutput.frames` → worker result 消息 → `CompressOutcome.frames` 一路回传，`PreviewData.animated` 驱动参数面板：动图隐藏无损开关与量化滑条，显示固定无损提示（新 i18n 键 `paramGifAnimated`）
- 动图预览：blob URL 在 `<img>` 中直接播放动画，无需 TIFF 式位图
- 待使用中验证：动图 optimize 后播放正常、写回格式不变（并入上方验证清单）

## Bug 记录：GIF 压缩 LinkError / ImproperImageHeader（2026-12-11 定位修复）

部署实测 GIF 报 `LinkError: WebAssembly.instantiate(): Import #123 "a" "pb": function import requires a callable`（升级 0.0.47 后变为 #124 "qb"）。定位过程多层反转，最终根因有二：

**根因 1：多轮调试期间依赖状态漂移**。`package.json`（0.0.47）与 `node_modules`（实际 0.0.45）错位——多轮 `pnpm add` 来回切换后部分操作未同步成功，导致每次 build 的 wasm/glue 组合不可预测。教训：**build 前必须校验 `node_modules` 实际版本与 package.json 一致**。

**根因 2（上游构建缺陷，已绕过）**：magick-wasm 0.0.45–0.0.47 的 universal glue 在 **web/worker 分支**的 wasm import 契约不完整——伪浏览器实证：web 分支只提供 123/124 个导入，x64（memory64）变体需要 159/161 个 → 实例化 LinkError；**x86（memory32）变体恰好 123/124 个 → 完全匹配**。Node 分支提供全量 imports，因此 **Node 测试无法暴露此问题**。包 exports 的默认子路径 `./magick.wasm` 即指向 x86（官方语义：web 用 x86）。

**复测新错误（已修复）**：`ImagesAreNotTheSameSize @ error/layer.c/OptimizeLayerFrames`——wasm 实例化与 GIF 读取已成功（前两层修复生效），错误推进到 `optimize()`：动画 GIF 常见**逐帧局部尺寸**（每帧只是变化区域的小块），`-layers optimize` 要求帧序列同画布。修复：`images.optimize()` 前先 `images.coalesce()`（IM 惯例 `-coalesce -layers optimize`，对单帧/已同画布序列无害）。

**复测新错误 2（已修复）**：`TypeError: Failed to execute 'postMessage' ... ArrayBuffer at index 0 is not detachable`——GIF 量化/优化已成功，错误推进到产物回传：magick `write` 回调返回的 Uint8Array 是 **wasm 堆内存的视图**，其 buffer 不可 transfer（jsquash 编码器返回独立 ArrayBuffer，四老格式不受影响）。修复：magick 适配器所有输出（product/preview/位图）统一拷贝为自持 ArrayBuffer（`new Uint8Array(data)`）。

**修复方案（全部落地）**：

1. 依赖锁定 0.0.47（上游最新），`node_modules` 实际版本强制同步
2. 部署 wasm 变体 x64 → **x86**（`vite.config.ts` viteStaticCopy 条目）
3. **magick glue 不经打包器**：伪浏览器 harness 实证 rolldown 打包后的 glue 在实例化成功后 IM 读图仍报 `ImproperImageHeader`（glue 原样直跑全绿）——glue（改用 **UMD 构建** `index.umd.cjs`，其 import 契约完整且经 `globalThis['magick-wasm']` 挂载）由包内 vite 插件 `copyMagickGlue` 原样复制为 `assets/magick-glue.js`，worker 运行时副作用 `import()` 外部 URL 并从 globalThis 取模块对象；adapter 的 magick chunk 因此缩至 ~2KB（仅调用层）
4. 伪浏览器 harness（Node + window/fetch/WebAssembly 拦截 shim）支撑了以上全部实证——但 Node 伪环境对 IM 内部行为的模拟有限，最终以真实浏览器为准

**待复测**：部署后 GIF 压缩（x86 变体行为与 x64 可能有差异，量化效果需观察）。

## 预览图放大查看（2026-12-12，复用内核 viewerjs）

预览弹窗点击「压缩前/后」任一图 → 内核 viewerjs 全屏查看器（缩放/旋转/移动/键盘导航，两张图可左右切换对比压缩损失）。

**内核事实核对**（分析手记归档于包根 `answer.md`）：

- 内置查看器就是 **viewerjs 1.14.0**：脚本懒加载 `/stage/protyle/js/viewerjs/viewer.js`（内核 `addScript` 按 id `protyleViewerScript` 缓存），**样式已编译进宿主全局样式**（base.scss / mobile.scss）——插件复用零 CSS 工作
- viewerjs 是 UMD：脚本加载后挂 `window.Viewer`；内核把自身实例存 `window.siyuan.viewer`，但绑定其隐藏容器，**不可直接复用**——插件构造自己的隐藏 `<ul>` 容器后 `new Viewer(ul, options).show()`
- 编辑器内触发是 **dblclick**（`protyle/wysiwyg/index.ts` → `previewDocImage`，先拉 `/api/asset/getDocPreviewImages` 全文档图片做画廊）；插件**只做单击自己的预览图**，不碰编辑器（避免与内核双击行为冲突）；文档级画廊不做
- 层级：`ready` 回调抬高 `window.siyuan.zIndex`（内置 image.ts 同款）并赋给查看器容器，防被思源 Dialog 压住
- 移动端：`className: 'viewer-container--mobile'` + `navigation: false`（image.ts 同款）
- 清理：`hidden` 回调 `viewer.destroy()` + 移除容器，无实例残留
- **版本号 query 无版本语义**：`?v=1.14.0` 只是缓存指纹（静态伺服忽略 query，内核升级 vendor 文件后参数依旧无害）——硬编码与内置一致纯为共享 HTTP 缓存（内置加载过则插件零下载）；不带参数也可行。硬性要求：走内核本地路径 `/stage/...`，不引外部 CDN
- **Electron UMD 兜底**：桌面主窗口 `nodeIntegration: true, contextIsolation: false`，UMD 的 CommonJS 检测可能把构造器挂 `module.exports` 而非 `window`——构造器获取同时兜底两处（`window.Viewer ?? window.module?.exports?.Viewer`），构造器已存在时跳过脚本注入

**实现**：`src/ui/image-viewer.ts`（`openImageViewer(srcList, initialIndex)`：脚本 promise 缓存懒加载 → 隐藏 ul 容器 → Viewer 实例；移动端判定用 `getFrontend`）；`PreviewDialog.vue` 两张预览图 `@click` 接入（光标 zoom-in）。零新 npm 依赖。

**待使用中验证**：`/stage/` 脚本路径在桌面与浏览器端可达、查看器层级在思源 Dialog 之上、blob URL 渲染正常。

## 设置面板（2026-12-10 落地）

思源 `Setting` 类方案核对后改为共享 lib `SySettingPanel`（siyuan-ignoreeditor 先例，决策与核对结论见 design.md §4/§6）。实现：`ui/settings.ts`（编排：每次 openSetting 新建容器挂载、关闭即卸载、仅「保存」落盘）+ `ui/SettingsPanel.vue`（6 格式参数分组，TIFF 仅「允许有损压缩」门控开关，恢复默认值）。配套：`DEFAULT_PARAMS.gif.lossless = true`（静图默认无损）、压缩入口实时 `loadSettings`（配置文件 `config.json` 首次保存前不存在，读取失败回退默认）、存储槽名 `SETTINGS_STORAGE_KEY = 'config.json'`、菜单图标（iconImage / iconContract）、只读编辑器（`protyle.disabled`）不加菜单入口。

## 压缩相似度指标（2026-12-11 新增）

> 模块设计说明（指标定义/算法/查重复用规划）见 [compare.md](./compare.md)，本节仅记录落地情况。

预览面板新增「相似度」信息（仅有损路径计算；无损档像素恒等无信息量）：

- 指标：SSIM（0–1，主）+ PSNR（dB，辅），`src/worker/similarity.ts` 纯 JS 自实现零依赖——两张 ImageData 降采样（长边 ≤1024，最近邻）后 8×8 窗口逐通道计算平均；alpha < 128 像素不参与；Wang 标准常数 C1/C2
- 像素来源：jsquash 格式 `decodePixels` 直解；gif/tiff 经 magick `getPixels toByteArray("RGBA")` 直出（未引入 `@jsquash/png` 解码链，`@jsquash/png` 仍为 devDependencies 未使用）
- 数据流：worker 压缩后 `outcomeSimilarity`（有损判定：jpeg 恒有损；webp/avif/gif 看 lossless；tiff 需 allowLossy 门控且非无损）→ result 消息 `similarity` → `CompressOutcome` → `PreviewData` → 信息行展示（SSIM 百分比 + PSNR，像素级一致记 ∞），重新压缩同步更新
- SSIM 比较核心按 design.md 查重漏斗设计，将来作为「候选对确认层」复用
- 待使用中验证：各格式有损档的 SSIM/PSNR 数值分布是否合理（量化 GIF 的低分段尤其值得观察）

## 加密笔记本单图片压缩：可行性核对（2026-12-21 探索确认，暂不实现）

> **结论：可以读、可以压，但「原位写回」现有 API 面做不到**。单图片压缩维持「检测即跳过 + 提示解锁」策略不变；本节记录已核对的通路、障碍与可行路线，内核 API 面扩展或需求变化后再评估实现。

### 可用通路（box 解锁状态）

| 需求           | 通路                                                                                                 | 证据                                                         |
| -------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| 读图片字节     | `GET /assets/<脱敏名>.ext?box=<boxID>` → `serveEncryptedAsset` 解密返回，同源 fetch 即可；锁定时 403 | `kernel/server/serve.go:1536-1560`                           |
| 枚举某文档图片 | `POST /api/asset/getDocImageAssets` / `getBlockKramdown`（加密 box 显式路由，无拦截）                | `kernel/api/asset.go:162-180`、`kernel/api/block.go:892-925` |
| 枚举整个 box   | **没有通用端点**；仅未引用资源专用接口 `getUnusedEncryptedBoxAssets`                                 | `router.go:632`                                              |

### 写回障碍（原位写回不可行的三条证据）

1. **所有写入路径都生成全新文件名**：`storeAssetForBox` 加密分支永远新生成 `encryptedAssetName`（`upload.go:491-496, 753-757`）；且加密 box **跳过 hash 去重、强制新写**（`assets.go:147-150`，防跨边界复用明文资源）——连「上传同名内容复用已有文件」都拿不到
2. 唯一能原位覆盖既有加密磁盘文件的路径是历史回滚（`RollbackAssetsHistory`，`history.go:630-693`），但它只能把历史快照原样写回，不能写入插件压好的新内容
3. `putFile`/`getFile` 对加密 box 一律拒绝

### 路线 A：纯插件端（不改内核，评估后暂不采用）

上传压缩图 → 重写引用 → 旧文件孤儿化：

1. `/api/asset/upload`，`assetsDirPath` 传 `<boxID>/assets/` 形式（内核已支持，前端 PDF 标注即此用法，`app/src/asset/pdfRectCapture.ts:72-77`；需 box 已解锁）
2. `/api/block/updateBlock` 把 img 块 src 改为返回的 `assets/...?box=...`（事务加密落盘，`filesys/tree.go:630-677`）
3. 旧文件**没有自动回收**（普通清理明确跳过加密 box，`assets.go:2123-2127`），需手动调 `removeUnusedEncryptedBoxAssets`

**代价/风险**（压缩场景判定为过重）：同一图片多处引用时每处引用都要改；块事务会进同步与历史（压缩大量图片 = 大量无意义事务）；alt 文本、`?box=` 参数、AV 资源字段更新路径都要分别处理；中途失败产生「新文件已写、引用未改」的孤儿。

### 插件侧判定建议（实现时取用）

- 处理加密 box 前，先探测解锁状态：对资源 URL 发 HEAD/GET，403 即锁定 → 跳过并提示用户解锁（比首字节读失败的 202 降级路径更早、更明确）
- 压缩临时文件放 `temp/`：`putFile` 可写 temp，加密限制只针对 box 路径
- 加密 box 的批量枚举用 `getDocImageAssets` 按文档进行（现成、语义正确），不要试图从磁盘目录猜
