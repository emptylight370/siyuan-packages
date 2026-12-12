# SiYuan Image Manager

[简体中文](./README.zh-CN.md)
| **English**

A SiYuan plugin for managing images in documents (scaffold, under development).

## Planned Features

1. **Image compression** — per-format lossless / lossy optimization (JPEG / PNG / WebP / AVIF / GIF / TIFF), with result preview before write-back. See [docs/design.md](./docs/design.md) for the design.
2. **Image organizing** — organize images by the date they were added to SiYuan.
3. **Duplicate image detection**.
4. **Transcode compression (planned)** — re-encode photographic PNGs as JPEG / WebP for major size savings; depends on image-reference rewriting (shared with image organizing), planned for the image-management phase.

## Supported Formats

| Format | Extensions                                  | Features                                                         |
| ------ | ------------------------------------------- | ---------------------------------------------------------------- |
| JPEG   | .jpg / .jpe / .jpeg / .jfif / .pjp / .pjpeg | Lossy compression                                                |
| PNG    | .png                                        | Lossless compression                                             |
| WebP   | .webp                                       | Lossy / lossless compression                                     |
| AVIF   | .avif                                       | Lossy / lossless compression                                     |
| GIF    | .gif                                        | Lossy / lossless compression (animated GIF: lossless only)       |
| TIFF   | .tif / .tiff                                | Lossless / lossy compression (lossy must be enabled in settings) |

## About Similarity

The "Similarity" shown in the preview dialog is the structural similarity (SSIM, displayed as a percentage) between the original and the compressed image, along with the peak signal-to-noise ratio (PSNR). Reference ranges (empirical; actual appearance depends on image content):

| SSIM      | PSNR       | Interpretation                                                       |
| --------- | ---------- | -------------------------------------------------------------------- |
| ≥ 99%     | > 40 dB    | Visually lossless: differences are hard to spot next to the original |
| 95% – 99% | 36 – 40 dB | High quality: slight differences when zoomed in, fine for daily use  |
| 90% – 95% | 32 – 36 dB | Balanced zone: visual quality and compression gain both well served  |
| 80% – 90% | 28 – 32 dB | Noticeable: banding, blurring and other artifacts become visible     |
| < 80%     | < 28 dB    | Significant quality loss; not recommended for important images       |

Notes: similarity is shown only for **lossy** compression paths (lossless compression does not alter pixels, so the metric would be meaningless); adjust quality in the preview panel and hit "Re-compress" to watch similarity change in real time.

## Development

This package is part of the [siyuan-packages](https://github.com/emptylight370/siyuan-packages) monorepo. Build stack: **Vite + Vue 3**.

```bash
pnpm install                                        # install all workspace deps (repo root)
pnpm --filter siyuan-image-manager build            # production build, outputs dist/ + package.zip
pnpm --filter siyuan-image-manager dev              # vite watch, builds to in-package dist/
mise run deploy -- -package siyuan-image-manager    # build and deploy dist/ to the SiYuan workspace
```

See the monorepo root [AGENTS.md](../../../AGENTS.md) for conventions.
