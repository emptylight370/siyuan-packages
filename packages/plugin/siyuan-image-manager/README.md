# SiYuan Image Manager

[简体中文](./README.zh-CN.md)

A SiYuan plugin for managing images in documents (scaffold, under development).

## Planned Features

1. **Image compression** — per-format lossless / lossy optimization (JPEG / PNG / WebP / AVIF / GIF / TIFF), with result preview before write-back. See [docs/design.md](./docs/design.md) for the design.
2. **Image organizing** — organize images by the date they were added to SiYuan.
3. **Duplicate image detection**.

## Supported Formats

| Format | Extensions                                  | Features                                                         |
| ------ | ------------------------------------------- | ---------------------------------------------------------------- |
| JPEG   | .jpg / .jpe / .jpeg / .jfif / .pjp / .pjpeg | Lossy compression                                                |
| PNG    | .png                                        | Lossless compression                                             |
| WebP   | .webp                                       | Lossy / lossless compression                                     |
| AVIF   | .avif                                       | Lossy / lossless compression                                     |
| GIF    | .gif                                        | Lossy / lossless compression (animated GIF: lossless only)       |
| TIFF   | .tif / .tiff                                | Lossless / lossy compression (lossy must be enabled in settings) |

## Development

This package is part of the [siyuan-packages](https://github.com/emptylight370/siyuan-packages) monorepo. Build stack: **Vite + Vue 3**.

```bash
pnpm install                                        # install all workspace deps (repo root)
pnpm --filter siyuan-image-manager build            # production build, outputs dist/ + package.zip
pnpm --filter siyuan-image-manager dev              # vite watch, builds to in-package dist/
mise run deploy -- -package siyuan-image-manager    # build and deploy dist/ to the SiYuan workspace
```

See the monorepo root [AGENTS.md](../../../AGENTS.md) for conventions.
