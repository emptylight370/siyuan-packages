# 图片管理阶段设计

> 状态：**底座已实现**（2026-12-20：扫描 / 引用重写引擎 / 管理面板骨架与双入口，见 §6 进度），三个功能（整理 / 查重 / 转码）未接入。设计已定稿，内核 API 事实经三轮源码核对并合并为权威契约（§8，后续结论已就地修正先前条目，修正过程以 git 历史为准）。
>
> 本文档是压缩模块之外的第二阶段功能设计：图片整理、图片查重、转格式压缩，以及承载它们的入口与公共底座。压缩模块设计见 [design.md](./design.md)，相似度指标见 [compare.md](./compare.md)，单图片实现现状见 [impl-single-image.md](./impl-single-image.md)。

## 1. 定位与范围

图片管理阶段是压缩模块之后的第二阶段：从「处理单张图片」扩展到「管理工作空间 / 文档中的图片资产」。包含三个功能：

| 功能       | 一句话                                       | 核心依赖                                |
| ---------- | -------------------------------------------- | --------------------------------------- |
| 图片整理   | 按规则重新组织 assets 目录（README 计划 #2） | 引用重写（移动/改名后链接同步）         |
| 图片查重   | 找出精确重复与感知近重复的图片，辅助清理     | 资产扫描 + 像素比对（复用压缩模块能力） |
| 转格式压缩 | 照片型 PNG 转存 JPEG/WebP 并改写引用         | 引用重写（新文件 + 链接改写）           |

**与压缩模块的关系**：压缩模块保持独立（单张、原地写回、不转格式）；图片管理阶段的批量操作、转码、引用改写都在本阶段的架构上实现。复用点见 §5。

## 2. 入口设计（2026-12-20 定稿）

两个入口是**同一功能的不同范围**——共用同一个管理面板与全部实现，仅操作范围不同：

| 入口                         | 挂载方式                                                                                                                       | 操作范围                                                                                               |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| **顶栏按钮**（工作空间全局） | 插件 API **`addTopBar`**（图标 `iconImage`，`title`「图片管理」）→ 打开管理面板，范围 = **工作空间全部 assets**（契约见 §8.3） | 全库资产（含子目录）；**emojis 纳入但落后一步实现，且暂定仅实现图片压缩**（查重/整理/转码不含 emojis） |
| **文档菜单**（当前文档）     | eventBus **`open-menu-doctree`**（文档树节点右键）→ 打开管理面板，范围 = **该文档（节点）引用的图片**                          | 单文档（是否含子文档递归提供开关）                                                                     |

**面板形态**：同一个 Vue 面板组件，`scope` prop 决定枚举范围（`workspace` / `document:<nodeId>`）；两个入口只差 scope 传参。面板内按功能分页签（整理 / 查重 / 转码，当前占位），共享同一份扫描结果。

**与既有入口的关系**：编辑器内图片右键的「压缩图片」子菜单（单张压缩）保持不变。「转换格式压缩」为**双入口并存**：图片右键子菜单提供**单张处理入口**（design.md §7.3 原定稿），管理面板提供批量友好的列表处理——两者发布均绑定引用更新就绪。

## 3. 功能设计

### 3.1 扫描与枚举（公共底座 A1，已实现 `src/management/scan.ts`）

所有功能的输入：

- **资产枚举**：全库或单文档——列出路径、大小、mtime、像素尺寸（按需）、被引用状态。被引用状态复用内核 API（契约见 §8.5/§8.7）：
  - `getUnusedAssets {all: true}`：无引用清单（覆盖关闭笔记本；`all` 绕过 512 截断；Item 双形态：全局 `assets/...`、box 级 `<boxID>/assets/...`）
  - `getMissingAssets`：有引用但文件缺失清单——**不覆盖关闭笔记本**（其引用检测依赖 SQL 索引，盲区见 §8.7），扫描时跳过并单独报告
  - `getDocAssets {id, retainQueryStr: false}`：单文档 dest（`string[]`；**仅打开笔记本可用**）
- **文档枚举**：SQL 分页（`/api/query/sql` 显式 `LIMIT/OFFSET` + `mode:"readonly"`，绕过「SQL 查询结果数」设置上限 64；**仅覆盖已打开笔记本**——关闭笔记本 block 树已从 SQLite 物理删除）
- **引用枚举**：首版不自写 `.sy` DOM 扫描——引用定位用内核 `findAssetReferences`（精确到 notebook/rootID/blockID/avID/valueID 级），改写走 relinkAsset（内核自行定位）。自写扫描仅在内核 API 不覆盖时补充（主形态 = 块级 DOM 的 `.img`/`.a` dest + `data-src`，引用形态清单见 §8.6）
- **引用计数**：每张资产被引用次数——查重的清理判定、整理/转码的旧文件清理共用

存量图片的特征：合规上传的文件带 NodeID 尾缀（内含日期时间），手工放置/复制/历史回滚的文件不带——整理功能的实际收益对象。命名规则详见 §3.1.1。

### 3.1.1 资产落盘命名规则（内核事实，2026-12-21 探索代理确认）

普通明文笔记本统一走 `newAssetFileName` → `util.AssetName`（内核 `kernel/model/upload.go` / `kernel/util/file.go`）：

```
清洗后原名-<14位时间戳>-<7位小写字母数字>.<小写扩展名>
```

- **尾缀即 NodeID**（`20060102150405-7位`，字符集纯小写字母+数字）。前端内置逻辑（`image.ts`）就用它剥尾缀还原原名——§3.3 整理的日期解析取自此尾缀
- 清洗（`FilterUploadFileName`）：`\ / : * ? " ' < > |` → `_`；删除 `~ [ ] ( ) ! & { } = # % $ ;`；`_` 保留；**中文/Unicode 全保留**；NBSP→空格；总长截断 189 字节
- **重名永不覆盖**：同名同内容 → hash 命中直接复用（不落盘）；同名不同内容 → 循环生成全新 NodeID 直到唯一——**同名 ≠ 同文件**

按渠道差异：

| 渠道                                  | 文件名特征                                                               |
| ------------------------------------- | ------------------------------------------------------------------------ |
| 粘贴/上传/插入资源/AV 字段/封面/背景  | `原名-<NodeID>.<ext>`，扩展名强制小写                                    |
| MCP 生图                              | `ai-image-<NodeID>.<ext>`（固定前缀）                                    |
| PDF 图片提取                          | `pdf-image-<sha256 前 16 位>-<NodeID>.<ext>`（内容级去重，一图只存一份） |
| 网络图片转本地                        | `network-asset-<URL basename 清洗+嗅探 ext>-<NodeID>.<ext>`              |
| Markdown 导入                         | `原名-<NodeID>.<ext>`；base64 图用 alt 文本+ext 为名再追加 NodeID        |
| 前端 base64 转换                      | `base64image-<NodeID>.<ext>`                                             |
| PDF 标注截取                          | 前端内容描述名，上传时剥旧 NodeID 换新 NodeID                            |
| 跨笔记复制 / 历史回滚 / Electron 导入 | **完全保留原文件名**（回滚用 `CopyNewtimes` 连 mtime 都不变）            |

**对图片管理的约束**：

1. `-\d{14}-[a-z0-9]{7}$` 尾缀是明文 assets 的普遍特征但**非充要**——历史回滚、跨笔记复制、Electron 导入、手动放入的文件不带尾缀；尾缀只作整理解析/排序/展示辅助，不作图片识别的充要条件
2. 文件操作（压缩写回/整理移动/查重清理）**保持文件名不变**：文档 DOM 引用的是带 NodeID 的完整文件名，与内核「历史回滚保持原名」机制兼容
3. 加密笔记本磁盘名 `<16位随机>-<blockID>.<原ext>`（`encryptedAssetName`），与原始文件名完全无关；原名可经内核 `LookupAssetOriginalName` 反查——任何按文件名/扩展名的批量策略在加密 box 下都需先走加密感知 API 拿原名（扩展名在脱敏名中保留，可借此过滤图片）。枚举通路：按文档用 `getDocImageAssets`（无全 box 通用端点）；原位写回不可行，详见 [impl-single-image.md](./impl-single-image.md#加密笔记本单图片压缩可行性核对2026-12-21-探索确认暂不实现) 专节

### 3.2 引用重写引擎（本阶段最核心的公共底座 A2，已实现 `src/management/rewrite.ts`）

图片整理（移动/改名）、转格式压缩（换扩展名）、查重清理（删引用）最终都落到同一件事：**改写文档中的图片引用并同步文件系统**。

**输入**：变更映射 `{ 旧资产路径 → 新路径 }`
**决策（2026-12-20）**：修改文档走内核 API，**不直接 `putFile` 改写 `.sy`**：

- **主实现：`/api/asset/relinkAsset`**——官方批量引用改写 API（契约见 §8.1）：跨目录路径映射、处理 `.sy`（字面量+百分号编码双形式）/AV JSON/PDF `.sya`/OCR 文本迁移、`dryRun` 预检、改写后内核自动 `ReloadProtyle` 受影响文档。**只改引用不移动文件、要求目标文件已存在**（文件就位由调用方负责，见 §3.3 流程）
- **自写 transaction 重写降级为兜底**（契约见 §8.1）：仅 relinkAsset 不覆盖的场景（如需 DOM 级结构变更）才动用——首版未用到
- 已知边界：拒绝带查询参数的路径（`assets/x.png?box=`）、拒绝链式/环映射、**不支持加密笔记本**（跳过并计入 `SkippedNotebooks`）——整理/查重写回限全局资产

### 3.3 图片整理

- **目标策略（定稿）**：从图片文件名后半部分的「日期时间-随机码」（即 NodeID 尾缀，命名规则见 §3.1.1）拆解日期，归档到 `assets/<year>/<month>/` 目录（如 `assets/2026/01/20260101120000-x.png`）
- **范围与跳过规则（定稿）**：
  - 不符合思源命名规范（无法解析日期）的文件**跳过**，保留原位（不做 mtime 兜底归档）
  - 默认仅整理 **assets 根目录**的文件到子文件夹；已在子目录中的文件跳过（幂等防重整）
  - **手动整理操作**：对选定图片文件手动触发整理（不受默认批量范围限制，用于补整理个别文件）
- **快照保护（契约见 §8.3）**：执行整理前 `POST /api/repo/createSnapshot`（工作空间级快照，同步调用，免费版可用，需已初始化数据仓库密钥；无变化 `created=false` 零开销）——出问题可恢复；细粒度回滚用 `/api/repo/rollbackRepoSnapshotFile` 按仓库文件 ID 单文件恢复（同样先自动建快照）
- **流程**：扫描 → 按文件名解析目标目录 → 变更映射预览（移动表 + 引用改写数）→ 用户确认 → 执行（见下）
- **执行定稿（模拟内核 `renameAsset` 的实现顺序）**：
  1. `copyFile(src, <data 绝对路径>/assets/新路径)`——文件先就位（relink 前置条件：目标文件必须已存在）
  2. `relinkAsset {mappings, dryRun: true}`——预检改写范围
  3. `relinkAsset {mappings, dryRun: false}`——改写引用（内核顺序：「保持两条路径都可读，直到引用全部改完」）
  4. 旧路径 `createAssetHistory`（全局资产可建恢复点）→ `removeFile(旧路径)` 收尾
- **已知边界**：box 级资产引用 dest 带 `?box=` 被 relinkAsset 拒绝——整理限全局资产；加密笔记本的资产移动在已确认 API 面内无解（renameAsset/relinkAsset/通用移动全部拒绝），首版跳过

### 3.4 图片查重

三级漏斗（复用 [compare.md](./compare.md) 已实现的 SSIM 比较核心与像素解码管线）：

1. **精确重复**：文件字节哈希（SHA-256）分组——零解码成本
2. **感知近重复**：pHash 指纹（降采样 → DCT → 64bit），汉明距离筛候选——`resampleNearest` 降采样逻辑复用
3. **确认**：候选对 SSIM 复核（阈值经验起点 ≥0.9，需真实图库标定）

**键规则（内核事实，见 §3.1.1）**：同名不同内容的冲突文件真实存在（内核重名时生成全新 NodeID），所有分组/去重以**完整路径（含 `?box=`）为键**，勿以文件名为键。AV 引用判定是字节包含匹配（同名子串误判保守）——查重「宁可误判已引用」方向正确。

**操作范围差异**：工作空间入口 = 全库查重；文档入口 = 当前文档引用的图片内查重。

**清理策略（技术事实见 §8.8）**：

- `removeUnusedAsset {path}` **只允许删「未引用清单内」的路径**（内核校验）——**没有任何官方 API 能删已引用资源**
- **去重流程定式**：确定保留文件 → `relinkAsset {mappings: 旧重复路径 → 保留文件路径, dryRun 预检}` 改写全部引用 → 旧文件变为未引用 → `removeUnusedAsset`（或留给用户手动清理）
- **剩余产品决策（动工查重前拍板，见 §7）**：重复组内保留规则；未引用孤儿文件的处理

**UI**：重复组列表（缩略图 + 尺寸/大小/引用数）→ 用户逐组或批量选择保留项 → 执行清理。

### 3.5 转格式压缩

设计已在 design.md §7.3 定稿（独立子菜单 + 独立弹窗、白名单、发布时序约束），本阶段**双入口**：

- **图片右键子菜单（单张处理）**：右键子菜单「转换格式压缩」→ 独立弹窗（目标格式选择 → 转码 → 预览对比 → 应用 = 写新扩展名文件 + 引用改写该图引用）
- **管理面板（列表处理）**：面板内选中照片型 PNG（照片型检测：唯一颜色数/噪声估计）→ 选目标格式（JPEG/WebP，含 alpha 时仅 WebP）→ 转码（复用压缩 worker 的编码器）→ 预览对比（体积 + 相似度）→ 应用 = 写新扩展名文件 + 批量引用重写
- 两个入口发布均绑定引用更新就绪（design.md §7.3 时序约束不变）

## 4. UI 形态

- **管理面板**：独立 Vue 面板（`SySettingPanel` 壳——拖拽/缩放，页签套思源 `layout-tab-bar` 类名），内容为本阶段专属布局：功能页签 + 资产列表 + 扫描进度
- **首期无批量压缩（定稿）**：全量列表中采取**单张图片处理方式**——列表选中图片 → 打开现有单张压缩预览流程（复用 PreviewDialog 全链路），逐张处理；验证功能正常后再推进批量压缩，届时进度/取消/失败清单的后台任务框架随批量一起实现
- **写操作确认**：整理移动、查重清理、转码写入都有**变更映射预览 + 显式确认**步骤，无静默写回

## 5. 复用点与实现原则

**实现原则（定稿）**：各环节操作尽量调用思源内部 API——**即便非公开发布**。内核前端已有的面板能力（未引用资源管理、丢失资源列出、文档预览图片等）都有对应的 `/api/*` 端点可复用，插件走同源请求即可实现同等功能；自写扫描/解析仅作为 API 不覆盖时的兜底。非公开 API 的权衡：内核升级可能变更（读 API 风险远低于写操作），核对时记录版本依赖并接受该维护成本。**资产类内部 API 已全部核对（三轮，契约归档 §8）**。

| 能力                             | 来源                                                                                     | 复用方式                                                           |
| -------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| 被引用判定 / 缺失检测 / 引用定位 | 内核 `/api/asset/*`（getUnusedAssets / getMissingAssets / findAssetReferences，见 §8.5） | 资产枚举的被引用状态与引用定位直接复用（按实现原则优先于自写扫描） |
| 像素解码（全格式）               | 压缩 worker 适配器                                                                       | 查重 pHash/SSIM、转码的解码直接复用 worker 消息（扩展协议）        |
| SSIM 比较                        | `worker/similarity.ts`                                                                   | 查重确认层直接调用                                                 |
| 转码编码器                       | jsquash encode（JPEG/WebP）                                                              | 转码复用同一编码路径                                               |
| 文件读取（三级路径）             | `core/read.ts`                                                                           | 资产读取复用                                                       |
| 文件写入（putFile multipart）    | `core/writeback.ts`                                                                      | 新文件写入复用                                                     |
| Worker 串行队列                  | `core/compress.ts`                                                                       | 长任务队列形态复用（或抽公共基类）                                 |
| 格式嗅探/动图判定                | `core/format.ts`                                                                         | 扫描枚举复用                                                       |
| 相似度展示口径                   | compare.md                                                                               | 查重/转码的数值展示统一                                            |

## 6. 实施进度与顺序

| #   | 步骤                                                                                                                                                                    | 状态    |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| 1   | 技术核对（三轮源码核对，契约归档 §8）                                                                                                                                   | ✅ 完成 |
| 2   | 扫描与引用枚举（A1，`src/management/scan.ts`：工作空间/单文档两口径；SQL 分页枚举；被引用状态 = 未引用清单 ∪ 文档级资源枚举）                                           | ✅ 完成 |
| 3   | 引用重写引擎（A2，`src/management/rewrite.ts`：`applyRewrite` = 快照 → copyFile 就位 → dryRun 预检 → 改写 → 历史+删除收尾；主实现 relinkAsset，transaction 兜底未用到） | ✅ 完成 |
| 4   | 管理面板骨架 + 双入口 + 全量列表单张处理（`src/ui/ManagementPanel.vue` + `src/ui/management.ts` + `index.ts` 双入口；`single-image.ts` protyle 可选）                   | ✅ 完成 |
| 5   | 查重（依赖 2；漏斗复用现成；清理走 §3.4 定式）                                                                                                                          | 待接入  |
| 6   | 转格式压缩（依赖 3；双入口，引用重写就绪后上线）                                                                                                                        | 待接入  |
| 7   | 图片整理（依赖 3；策略与范围已定稿：根目录合规文件批量整理 + 手动整理 + 快照保护）                                                                                      | 待接入  |
| 8   | 批量压缩（延后）：单张验证后再推进，随批实现进度/取消/失败清单任务框架                                                                                                  | 远期    |
| 9   | emojis（落后一步）：仅图片压缩接入                                                                                                                                      | 远期    |

**全部技术阻塞已消除**。压缩模块在此期间保持独立演进，互不阻塞。

## 7. 待确认与后续事项

**技术核对全部完成**（三轮源码核对，契约归档 §8），无技术阻塞项。剩余：

**产品决策（动工对应功能前拍板）**：

1. **查重保留规则**：重复组内保留哪份（最新 mtime / 分辨率最高 / 被引用最多 / 路径最规范）
2. **孤儿文件处理**：未引用的重复文件建议默认不自动删，展示为待确认清单（用户逐个处理）

**后续接入项（对应功能动工时实现，非阻塞）**：

1. **关闭笔记本缺失检测补扫**：`getMissingAssets` 不覆盖关闭笔记本（§8.7）——读 `<boxID>/**/*.sy`（getFile）自解析 dest + statAsset 验存在，补入缺失清单
2. **关闭笔记本按文档引用枚举**：`getDocAssets` 对关闭 box 报错——自读 .sy 解析（复用同一补扫管线）
3. **关闭笔记本整理**：box 级资产引用 dest 带 `?box=` 被 relinkAsset 拒绝——若需求成立需新增内核 API 或自写改写（当前限全局资产）

**部署实测项**（随实际使用验证）：面板扫描/列表/徽标（含 box 级资产）、SQL 分页效果（文档数 > 64 时）、单张压缩链路（非编辑器上下文写回）、relinkAsset mappings 实调用、快照创建与密钥提示。

## 8. 内核 API 契约与核对结论（权威档案，三轮源码核对合并）

> 三轮核对（2026-12-20）：第一轮 = 设计前置核对（事务/快照/顶栏/引用形态/资产 API/清理策略）；第二轮 = 部署实测驱动（SQL 分页/文档树/资产契约/文件操作）；第三轮 = 关闭笔记本覆盖矛盾解决。后续结论已就地修正先前条目，本节为合并后的权威口径；修正过程以 git 历史为准。

### 8.1 引用改写通路（relinkAsset 主 / transaction 兜底）

**relinkAsset（主实现）**：`POST /api/asset/relinkAsset {oldPath, newPath | mappings[], dryRun}`（二选一互斥）

- mappings 元素即 `{oldPath, newPath}`，**数量无上限**（仅 ≥1、重复 oldPath 拒、链/环映射拒）
- 处理范围：普通笔记本全量 `.sy`（字面量 + 百分号编码双形式 Replacer）→ AV JSON → OCR 文本迁移 → PDF `.sya` 标注随迁（目标须同为 .pdf）
- **部分失败不整批回滚**：逐项 `items[].ok/reason` 记录、已应用保留；仅全失败才 `code!==0`（`"all asset mappings failed"`）；dryRun 返回 `AssetReferencesData{Items, References, SkippedNotebooks, DryRun, ...}`（逐条带 `Relinkable/Reason`，如 `annotation_requires_pdf`）
- **只改引用不移动文件，要求目标文件已存在**；拒绝带查询参数的路径（错误文本 `"request paths must not contain query parameters or fragments; encrypted assets are not supported"`，batch 模式落入 `items[i].reason`）
- 改写后内核异步 `ReloadProtyle` 受影响文档；`SkippedNotebooks` 仅含加密 box（**关闭的非加密 box 正常改写**）
- 证据：`kernel/apicontract/asset_relink.go:12-66`、`api/asset_relink.go:35-38`、`model/asset_relink.go:74-77`、`asset_relink_batch.go:68-99,231-245,381-414,504-523`

**transaction（兜底，relinkAsset 不覆盖时）**：`POST /api/transactions`，请求体 `{transactions: [{doOperations, undoOperations, ...}], reqId, app?, session?}`

- 单次请求可跨文档（`tx.trees map` 多树同事务）；原子：任一操作失败整笔回滚；特例 `setDocTitle`/`convertList`/collection removal 单独成笔
- 更新图片引用 = `update` action，`data` 必须是**块级 DOM（HTML）字符串**（图片是所在段落块 DOM 的 `.img[data-type="img"]` 节点，提交整块 outerHTML）；markdown 便捷通道 `/api/block/updateBlock {dataType: "markdown"}`
- 未打开文档可用（`tx.loadTree` 按块索引从磁盘加载）；加密 box 锁定时报「请先解锁加密笔记本」；异步队列 50ms flush、≥32 操作批量快路径、单笔超 2s 警告、响应含内核补全 `undoOperations` + WebSocket 广播
- 实现粒度建议：按文档分组、每文档一笔、每笔几十到几百个 update
- 证据：`kernel/api/router.go:748`、`kernel/model/transaction.go:395-630,2203-2224,3032,3679-3691`

### 8.2 文件操作 API

| API                               | 签名                                                                          | 关键行为                                                                                                                                                                                                                |
| --------------------------------- | ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/api/file/renameFile`            | `{path, newPath}`（工作空间相对路径）                                         | **承担移动语义**（`moveFile` 不存在）；支持目录移动；dest 已存在返回 409 不覆盖；dest 父目录自动创建；原子 rename；**不进资源历史、不改写引用、不广播刷新**；加密 box src/dest 一律拒绝                                 |
| `/api/file/copyFile`              | `{src, dest}`——**dest 必须绝对路径**                                          | 目录拒绝；**目标已存在静默覆盖**（无检查）；Windows 正斜杠绝对路径安全（`filepath.IsAbs` + Join/Clean）；src 解析顺序 `data/assets → 各普通笔记本 → 延迟同步`；加密资产 src 必须带 `?box=` 且仅允许解密导出到工作空间外 |
| `/api/file/removeFile`            | `{app?, path}`                                                                | 加密 box 拒绝；**不产生资源历史副本**；影响同步则 IncSync                                                                                                                                                               |
| `/api/asset/statAsset`            | `{path}` → `{size, hSize, created, hCreated, updated, hUpdated, downloaded?}` | **不存在 = `code:1` + 空 msg + HTTP 200**（可作存在性探测；顺带拿 size；无 hash 字段）；更轻量 oracle：`/api/file/getUniqueFilename`（返回值==输入即不存在）                                                            |
| `/api/history/createAssetHistory` | `{path}`                                                                      | 对资产文件建 update 型历史（可被 `getHistoryItems` 浏览、`rollbackAssetsHistory` 回滚）；**仅支持全局 `data/assets` 下文件**（box 级不支持）；失败 `code:-1` + err 文本；设计意图即「外部覆盖替换资产前主动建历史快照」 |

通用文件 API 均**不改写引用、无自动补偿**（内核无 fixAsset 类机制）；自行移动已引用资产 → 引用悬空 → 体现在 getMissingAssets。证据：`kernel/api/file.go:292-353,555-685`、`kernel/apicontract/file.go:17-45`、`kernel/api/asset.go:35-63`、`kernel/util/file.go:57-73`、`kernel/model/history.go:1249-1296`。

**`renameAsset {oldPath, newName}`（同目录改名专用）**：仅限同目录，但**同步改写全部引用**并生成文档历史——其实现顺序（先复制新文件 → 改全部引用 → 最后删旧文件，「保持两条路径都可读，直到引用全部改完」）即插件 `applyRewrite` 定式的依据（§3.3）。

### 8.3 快照

- 创建：`POST /api/repo/createSnapshot {memo?, fullCheck?}` → `{id, created}`——**工作空间级**（无单文档参数）；同步阻塞；无变化 `created=false` 零开销；`fullCheck:true` 全量核对大库显著耗时；**密钥未初始化 = `code:-1` + `msg="创建数据快照失败：请先在 [...] 中初始化数据仓库密钥"`**（面板按「请先」+「数据仓库密钥」关键词匹配）；create/check 内部自 `FlushTxQueue`（快照必然包含已提交编辑）
- 轻量预查：`/api/repo/checkSnapshot` → `{changed: bool}`
- 回滚：`/api/repo/checkoutRepo {id}`（整个工作空间异步回滚，恢复前自动建快照）；单文件 `/api/repo/rollbackRepoSnapshotFile`（按仓库文件 ID 回滚单个 `.sy` 或 asset，同样先自动建快照）
- 查询：`getRepoSnapshots`（`includeFiles:true`）、`getRepoDocHistory`、`getRepoFile`/`diffRepoSnapshots`；资产历史另有 `/api/history/*`
- **免费版**：本地快照创建/恢复无付费门槛（守卫只查仓库密钥）；付费墙仅在云端/第三方同步
- 证据：`kernel/api/repo.go:299-313`、`repository.go:1443-1448,1851-1923`、`apicontract/repo.go:15-62`

### 8.4 资产枚举与状态 API

- **未引用**：`POST /api/asset/getUnusedAssets {keyword?, all?}` → `[{item, name, path?, blockIDs?}]`；响应条数默认截断 512（`all:true` 全量）；`keyword` 仅匹配 Name 子串
  - **Item 双形态**（工作区相对规范路径）：全局 `assets/...`；box 级 `<boxID>/assets/...`
  - **覆盖关闭笔记本**（文件系统遍历，见 §8.7）；加密 box 排除（专用端点 `getUnusedEncryptedBoxAssets {notebook}`）
- **缺失**：`POST /api/asset/getMissingAssets` → 同结构（`item` = 缺失 dest、`blockIDs` = 引用块 ID 或最近父块）；**不覆盖关闭笔记本**（主循环跳过 Closed）
- **文档资源**：`getDocAssets {id, retainQueryStr?}` → **data = `string[]`**（dest 原文含 `?box=`；`retainQueryStr:false` 剥 `?` 后全部内容）；`getDocImageAssets {id}`（图片 dest）；`getDocPreviewImages {id}`（含 Live Photo）；**仅打开笔记本可用**（关闭 box 报 `Failure(-1)`，block 树已 Unindex）
- **引用明细**：`findAssetReferences`（定位到 notebook/rootID/blockID/avID/valueID 级）
- **`LookupAssetOriginalName`** 仅内核函数（无 HTTP API）；插件替代：GET 加密资产 URL 读 `Content-Disposition` 头（内核下发原始名）
- 证据：`kernel/api/asset.go:364-413,185-199`、`kernel/model/assets.go:2067-2097,2119-2309,2379-2461`、`apicontract/asset.go:38-41,119-127`、`apicontract/contracts.go:1601`

### 8.5 SQL 查询与文档枚举

- 设置「SQL 查询结果数」（`conf.Search.Limit`，默认 64，范围 32-10240）**仅在语句无 LIMIT 时由内核追加**（`kernel/sql/block_query.go:406-408`）；显式 LIMIT 存在时不追加且取消限额标记
- `mode:"readonly"` 才走白名单 + `sqlite3_stmt_readonly` 校验（默认 mode 只拒多语句、不禁写）——**插件枚举一律显式 LIMIT/OFFSET + readonly**（已实现于 scan.ts）
- `COUNT(*)` 聚合单行不受 LIMIT 影响；响应 data 直接是行数组（无 rows 包装）
- **关闭笔记本**：关闭即 Unindex，block 树从 SQLite **物理删除**——SQL 只覆盖打开笔记本
- 证据：`kernel/sql/block_query.go:403-408`、`kernel/sql/query_limit.go:67-136`、`kernel/api/sql.go:27-46`、`stmt_validate.go:237-268`、`kernel/model/index.go:112-117`

### 8.6 引用形态清单（权威 = 内核 UnusedAssets 扫描实现，`kernel/model/assets.go`）

| 形态                                                  | 扫描位置 / 结论                                                                                           |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| md 图片 / img 块                                      | `NodeLinkDest`；HTML img `data-src`（tokenizer 逐属性）                                                   |
| 超链接目标 `[t](assets/x)`                            | 块 dest + 行级 `a` TextMark                                                                               |
| HTML 块 / 行内 HTML / iframe / widget / audio / video | `htmlAssetLinkDestsWithOptions`                                                                           |
| 嵌入块 `!((id))`                                      | **不解析**（仅云端上传扫描解析）；间接引用天然安全（资源归属被嵌入块所在文档）                            |
| IAL 自定义属性                                        | 仅 `custom-data-assets`（旧名 `data-assets`）算引用，**其余 `custom-*` 不算**                             |
| 题头图 / 背景                                         | 文档 IAL `title-img` 的 `background-image: url(...)`                                                      |
| AV 资源字段                                           | `value.URL` + `value.MAsset` + 富文本子树（`storage/av` JSON 全局目录遍历，**字节包含匹配**非结构化解析） |
| PDF 标注                                              | `file-annotation-ref` → assets/x.pdf（联动豁免 `.sya`）                                                   |
| AI 会话 / 模板                                        | `storage/ai/agent/sessions/*` 用户消息图片；`data/templates/*.md`                                         |

附加事实：**加密 box 资源整体排除**在未引用扫描外；引用剥离 `?#` 后缀并百分号解码；`assetPathMap` key 统一 `assets/x.png`（**box 参数不参与匹配**）。对实现的意义：自写改写扫描以「块级 DOM 的 `.img`/`.a` dest + `data-src`」为主形态；AV / PDF 标注 / AI 会话等形态首版**只读标记不改写**。

### 8.7 已关闭笔记本与资产的联系

**UnusedAssets = 纯文件系统遍历 + 内存解析，完全不经 SQLite，天然覆盖关闭笔记本**：

- 调用链：`api/asset.go:364 → assets.go:2119 UnusedAssets → ListNotebooks()（os.ReadDir(DataDir)，含关闭 box——Closed 只是 conf.json 标记）→ pagedPathsWithError(data/<boxID>)（filelock.Walk 收集 .sy）→ loadTreeByData（filelock.ReadFile + lute 解析）→ getAssetsLinkDests(tree.Root)`
- 唯一跳过条件：**加密 box**；`.Closed` 判断全 assets.go 仅一处，位于 **`missingAssets` 主循环**（2423）——即缺失扫描跳过关闭笔记本，未引用扫描不跳过

**两端形态与打开笔记本一致**：未引用 `Item` = `<boxID>/assets/...`（`unusedAssetRelativePath` 纯路径推导）；`?box=` 引用与 `<boxID>/assets/` 文件经「剥查询串 + 路径相等」对上。

**各 API 对关闭笔记本的行为**：

| API                                  | 行为                                                                                                        |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `getUnusedAssets`                    | **覆盖**关闭笔记本（文件系统遍历）                                                                          |
| `getMissingAssets`                   | **不覆盖**——仅被关闭笔记本引用的资产不会出现在缺失清单                                                      |
| `getDocAssets` / `getDocImageAssets` | **报错**（`Failure(-1)`，LoadTreeByBlockID 查 SQLite 无行）——按文档枚举对关闭笔记本无官方端点               |
| `relinkAsset` / `renameAsset`        | **可改写，不跳过**（relink 走 os.ReadDir + WalkDir 直读 .sy；SkippedNotebooks 仅含加密 box）——无需先 open   |
| `openNotebook→closeNotebook`         | 安全可逆但有损耗：open 触发全量重索引（异步）、close 触发 Unindex 物理删行；开关周期内 SQL 通路不可用——避免 |

**插件复用结论**：扫描/查重/未引用判定与引用改写均直接复用内核 API、无需 openNotebook；两个盲区（后续接入项见 §7）：① 关闭笔记本的完整缺失检测需自读 `.sy` 补扫；② 关闭笔记本的按文档引用枚举同需自读解析。

### 8.8 查重清理技术事实

- `removeUnusedAssets`（批量）/ `removeUnusedAsset {path}`（单个）都**只允许删「未引用清单内」路径**（`ResolveUnusedDataAssetPath` 校验，不在清单报 `asset is not unused`）——**没有任何官方 API 能删已引用资源**
- 所有删除先复制进资源历史（HistoryOpClean）+ `IncSync`，**不改写任何文档引用**
- 加密 box 清理走专用端点（重新扫描校验 + 引用源 digest 前后一致校验 + 原始密文备份补偿），需解锁；均无付费墙
- `/upload` 已不解析 `skipIfDuplicated`，上传去重无条件按 hash

### 8.9 顶栏与文档菜单入口

- **`addTopBar`**（注意：`addTopBarToolbar` 不存在）：签名 `{id?, icon?, title, position?: "right"|"left", element?, contextMenu?, callback?}`（`app/src/plugin/index.ts:284-297`）；`title`≈label、`callback`≈click；`icon` 为 `icon*` id 或 `<svg>`；更新 = 同 `id` 重复调用（replaceWith）
- 桌面：`right` 插在 `#barPlugins` 前、`left` 插在 `#drag` 前；受 `applyTopBarEntryVisibility` 可见性/排序体系管理
- **移动端：生效但形态不同**——主菜单插件分组内的 `b3-menu__item`（`#menuPluginTopBar` 占位后），受 `LOCAL_PLUGINTOPUNPIN` 控制
- 设置窗口 no-op；**独立文档窗口不注入 DOM**（自定义 element 亦不可用）——文档窗口需插件自行注入入口（首版可不管）
- `open-menu-doctree`：已确认存在于 plugin-sample §9（文档树节点右键）
- **`open-menu-doctree` 的 detail 结构**（内核 `app/src/menus/navigation.ts` + `plugin/EventBus.ts emitOpenMenu`）：`{elements: 选中节点元素数组（li 带 data-node-id）, type: 'notebooks'|'items'|..., menu: 插件子菜单}`——**无 id/ids 字段**，文档 ID 取 `elements[0].getAttribute('data-node-id')`；插件项统一呈现在右键菜单底部「插件」子菜单下（`emitOpenMenu` 把插件 addItem 收进 pluginSubMenu）
- **块级菜单分两类**（内核 `protyle/wysiwyg/index.ts` / `protyle/gutter/index.ts`）：右键**块身/块标（无文本选区）**走 `protyle.gutter.renderMenu` → 插件事件 **`click-blockicon`**（detail = `{protyle, blockElements}`）；右键**文本选区**走 `contentMenu` → `open-menu-content`（detail = `{protyle, range, element}`）。图片元素右键不弹块菜单（直接内置预览）。两者 menu 均由 `emitOpenMenu` 注入；文档 ID 一律取 `protyle.options.rootId`。**插件未接入 click-blockicon**（入口收敛：文档级入口由 `click-editortitleicon` 覆盖，避免同类入口重复）
- **文档标题块（文档块标）菜单有插件事件 `click-editortitleicon`**：链路 Title.ts:224/227（点击/右键）→ `openTitleMenu` → `openDocumentMenu`（`protyle/header/documentMenu.ts`）→ 362 行 `emitOpenMenu({type: "click-editortitleicon", detail: {protyle, data: docInfo}, separatorPosition: "bottom"})`——插件项呈现在菜单底部（时间只读项之前）；docId 取 `data.id`（兜底 `protyle.options.rootId`）。菜单由内核私有组装（openTitleMenu.ts 无直接 emit），但委托 documentMenu 组装时**有插件事件**（更正先前「文档标题右键无插件通路」的结论）
