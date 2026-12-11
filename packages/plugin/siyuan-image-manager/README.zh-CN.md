# 思源图片管理器

[English](./README.md)

一个用于管理思源笔记文档中图片的插件（脚手架，开发中）。

## 计划功能

1. **图片压缩** —— 按格式进行无损 / 有损优化（JPEG / PNG / WebP / AVIF / GIF / TIFF），写回前可预览处理结果。设计详见 [docs/design.md](./docs/design.md)。
2. **图片整理** —— 根据图片放入思源的日期整理归档。
3. **图片查重**。

## 支持格式

| 格式 | 后缀名                                      | 支持功能                                      |
| ---- | ------------------------------------------- | --------------------------------------------- |
| JPEG | .jpg / .jpe / .jpeg / .jfif / .pjp / .pjpeg | 有损压缩                                      |
| PNG  | .png                                        | 无损压缩                                      |
| WebP | .webp                                       | 有损压缩 / 无损压缩                           |
| AVIF | .avif                                       | 有损压缩 / 无损压缩                           |
| GIF  | .gif                                        | 有损压缩 / 无损压缩（动画 GIF 仅无损优化）    |
| TIFF | .tif / .tiff                                | 无损压缩 / 有损压缩（需在设置中开启允许有损） |

## 相似度说明

压缩预览中的「相似度」为压缩前后图像的结构相似性（SSIM，显示为百分比），并附带峰值信噪比（PSNR）。参考区间（经验值，实际观感因图片内容而异）：

| SSIM      | PSNR       | 说明                                                     |
| --------- | ---------- | -------------------------------------------------------- |
| ≥ 99%     | > 40 dB    | 视觉无损：与原图对比难以分辨差异                         |
| 95% – 99% | 36 – 40 dB | 高质量：放大后可见轻微差异，日常阅读不受影响             |
| 90% – 95% | 32 – 36 dB | 均衡区间：视觉效果与压缩收益兼顾，适合对体积敏感的场景   |
| 80% – 90% | 28 – 32 dB | 差异可感知：颜色带状、细节模糊等压缩痕迹较明显，按需权衡 |
| < 80%     | < 28 dB    | 画质损失明显，不建议用于重要图片                         |

说明：相似度仅在**有损压缩**路径显示（无损压缩不改变像素，指标无意义）；同一图片可在预览面板调低质量后点「重新压缩」实时观察相似度变化。

## 开发

本包属于 [siyuan-packages](https://github.com/emptylight370/siyuan-packages) monorepo，构建栈为 **Vite + Vue 3**。

```bash
pnpm install                                        # 安装全部 workspace 依赖（仓库根）
pnpm --filter siyuan-image-manager build            # 生产构建，产出 dist/ 与 package.zip
pnpm --filter siyuan-image-manager dev              # vite watch，构建到包内 dist/
mise run deploy -- -package siyuan-image-manager    # 构建并把 dist/ 部署到思源工作空间
```

约定详见 monorepo 根 [AGENTS.md](../../../AGENTS.md)。
