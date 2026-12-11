# 图片比较模块设计（相似度指标）

> 状态：**已实现**（2026-12-11，`src/worker/similarity.ts`）。本文档是该模块的设计说明：指标定义、算法、数据流集成与查重复用规划。实现记录见 [impl-single-image.md](./impl-single-image.md)「压缩相似度指标」节。

## 1. 目标与范围

量化压缩前后图片的相似程度，作为预览面板的画质参考信息：

- **SSIM**（结构相似性，0–1）：主指标，用户可读（「相似度 98.76%」）
- **PSNR**（峰值信噪比，dB）：辅助指标，趋势参考

明确不做的事：

- 指标**不参与**「是否写回」的自动判定——拦截逻辑仍是 `validateOutput`（格式/尺寸/收益），指标只展示给用户
- 不做 MS-SSIM / Butteraugli / LPIPS（感知更准但 wasm 资产或模型成本不成比例）
- 不对无损路径计算（PNG / GIF 无损 optimize / TIFF Deflate 像素恒等，指标恒满分无信息量）

## 2. 指标定义

### SSIM

按 Wang et al.（2004）标准：对两图逐窗口计算

```
SSIM = ((2·μx·μy + C1) · (2·σxy + C2)) / ((μx² + μy² + C1) · (σx² + σy² + C2))
```

其中 C1 = 6.5025、C2 = 58.5225（动态范围 255 的标准常数）。实现取 **8×8 窗口、RGB 三通道分别计算后平均**（原论文是 11×11 高斯窗 + 亮度通道；8×8 均匀窗在降采样网格上偏差可接受，换取实现简单与速度）。

### PSNR

```
PSNR = 10 · log10(255² / MSE)
```

MSE 为全图逐像素 RGB 三通道平方差均值；MSE = 0（像素级一致）时记 `Infinity`，UI 显示 `∞`。

## 3. 算法实现

`computeSimilarity(a: ImageData, b: ImageData): { ssim: number; psnr: number }`：

1. **降采样**：两图（尺寸经 `validateOutput` 保证一致）按比例 `min(1, 1024 / 长边)` 最近邻重采样到统一网格——大图计算量从百毫秒级降到十毫秒级，且 SSIM 对降采样网格仍有代表性。最近邻映射 `src = floor(dst · ratio)`，两侧使用同一目标尺寸保证像素对齐
2. **窗口遍历**：8×8 窗口，覆盖 `floor(W/8) × floor(H/8)`；窗口内有效像素（**双侧 alpha ≥ 128**）少于 32 则跳过
3. **逐窗口统计**：单次遍历同时累加各通道 `Σa / Σb / Σa² / Σb² / Σab` 与 RGB 平方差和——均值/方差/协方差由和推导，避免多遍扫描
4. **汇总**：窗口 SSIM 平均 + 窗口 MSE 平均 → PSNR；无有效窗口时按像素级一致处理（ssim=1, psnr=∞）

alpha 处理：任一侧 alpha < 128 的像素不参与统计（透明区无画质语义）。

## 4. 数据流集成

```
worker（compress 完成）
  ├─ 有损判定 isLossyActive(format, params)：          ← 仅此路径计算指标
  │    jpeg → 恒有损
  │    webp / avif / gif → !lossless
  │    tiff → allowLossy === true && !lossless（受设置面板门控）
  │    png → 不计算
  ├─ 解码像素（原图与产物各一次）：
  │    jpeg/webp/avif → jsquash decodePixels() 直解
  │    gif/tiff       → magick getPixels().toByteArray("RGBA") 直出
  │                     （未引入 @jsquash/png 解码链，wasm 资产零新增）
  └─ computeSimilarity → result 消息 similarity 字段
        ↓
主线程 compress.ts（CompressOutcome.similarity）
        ↓
single-image.ts（PreviewData.similarity；重新压缩后同步更新）
        ↓
PreviewDialog.vue 信息行：`SSIM 98.76% · PSNR 41.2 dB`
```

- `MagickFormat` 在 worker 侧为 **type-only 导入**，运行时传 `'GIF'/'TIFF'` 字面量——magick glue 保持按需懒加载，主 worker chunk 不膨胀
- `decodeToImageData` 用 magick `getPixels().toByteArray(0, 0, w, h, "RGBA")` 直出原始像素，拷贝为自持 `ArrayBuffer` 的 `Uint8ClampedArray` 后构造 `ImageData`（TS 7 下 `ImageData` 构造要求非 SharedArrayBuffer 视图）
- 计算在 worker 串行队列内同步执行，用户无感知

## 5. 查重复用规划（尚未实现）

压缩的画质度量与查重的图间比对共享同一「比较核心」——`computeSimilarity` 的窗口统计部分。将来查重按三级漏斗设计（详见 design.md 待确认事项，此处记录本模块的复用点）：

| 漏斗层        | 方案                                         | 与本模块的关系                                                                                     |
| ------------- | -------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| 1. 精确重复   | 文件字节哈希（SHA-256）                      | 无关                                                                                               |
| 2. 感知近重复 | pHash 指纹（降采样 → DCT → 64bit）+ 汉明距离 | **降采样逻辑可复用**（`resampleNearest` 语义相同）；指纹本身待新建                                 |
| 3. 确认       | SSIM 复核候选对                              | **直接复用** `computeSimilarity`：候选对缩放到统一尺寸后调用，阈值判定（经验起点 SSIM ≥ 0.9~0.95） |

复用时的差异点：查重两侧尺寸可能不同（缩放对齐由调用方完成）；无 alpha 或 alpha 语义不同（照片类可整图不透明处理）；批量场景阈值需要真实图库标定。

## 6. 已知限制与验证策略

- **指标语义**：SSIM 对几何变换（旋转/裁剪/缩放）敏感——本插件不缩放（校验强制尺寸不变），该限制不构成问题
- **降采样损失**：长边 >1024 的图在降采样网格上比较，细微纹理差异可能被平滑——作为展示性指标可接受；若将来查重确认层需要更高精度，可调 `MAX_SIDE`
- **验证策略**：随实际使用观察各格式有损档的数值分布是否合理（GIF 量化低档的低分段、JPEG 高质量档的高分段）；一次性 Node 脚本冒烟（管线冒烟同套路）可在需要时补充
