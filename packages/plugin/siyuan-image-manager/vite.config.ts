import vue from '@vitejs/plugin-vue';
import fg from 'fast-glob';
import fs from 'node:fs';
import path from 'node:path';
import minimist from 'minimist';
import { defineConfig, type Plugin, type UserConfig } from 'vite';
import { viteStaticCopy } from 'vite-plugin-static-copy';
import zipPack from 'vite-plugin-zip-pack';

import { createPluginViteConfig } from '../../../scripts/vite-plugin-config.ts';

function wasmExternalize(): Plugin {
    return {
        name: 'sim-wasm-externalize',
        transform(code, id) {
            if (!id.includes('@jsquash')) return null;
            const re = /new URL\((["'`])([^"'`]+\.wasm)\1,\s*import\.meta\.url\)/g;
            if (!code.match(re)) return null;
            let i = 0;
            const decls: string[] = [];
            const out = code.replace(re, (_, _q: string, file: string) => {
                const varName = `__simWasmFile${i++}`;
                decls.push(`const ${varName} = ${JSON.stringify(file)};`);
                return `new URL(${varName}, import.meta.url)`;
            });
            return `${decls.join('\n')}\n${out}`;
        },
    };
}

// magick-wasm 的 glue **不能进打包器**：rolldown 的转换会破坏其 universal bundle
// 的行为（浏览器/worker 下先 LinkError 后 IM 读图 ImproperImageHeader，Node 直跑
// 原始文件全绿——见 impl-single-image.md Bug 记录）。glue 原样复制为
// assets/magick-glue.js，worker 运行时副作用 import 外部 URL（不经打包器）。
// 用 **UMD（index.umd.cjs）** 而非 ESM（index.js）：UMD 的 wasm import 契约完整
// 且经 globalThis 分支挂载（globalThis['magick-wasm']）；ESM 入口的 web 分支
// imports 不完整（上游构建缺陷）。UMD 文件无 import/export 语句，可在 module
// worker 中作为 ESM 副作用导入。
function copyMagickGlue(pkgDir: string): Plugin {
    return {
        name: 'sim-copy-magick-glue',
        apply: 'build',
        generateBundle() {
            const source = fs.readFileSync(
                path.join(pkgDir, 'node_modules/@imagemagick/magick-wasm/dist/index.umd.cjs'),
                'utf8',
            );
            this.emitFile({ type: 'asset', fileName: 'assets/magick-glue.js', source });
        },
    };
}

// 公共配置在根 scripts/vite-plugin-config.ts；scripts/ 解析不到包内 devDependencies，
// vite 辅助与插件实例必须由包内传入，本文件只保留 pkgDir 与包级差异

// 图片压缩（src/worker/compress.worker.ts）构建形态（体积优化后）：
// - Worker 以 ?worker 外置为 dist/assets 下真实文件（思源以 <script type="module">
//   加载 index.js，外置 worker 由 vite 生成的 new Worker(new URL(...), {type:'module'})
//   基于 index.js 的 import.meta.url 解析路径，实测可用）；
// - assetsInlineLimit 用普通值：jsquash glue 的 new URL('xxx.wasm', import.meta.url)
//   在外置 worker 中按真实 URL 解析，wasm 独立 emit 为文件（blob worker 模式下
//   vite 强制内联 data URI，index.js 曾因此达 7.85MB）；
// - worker.format 用 es：module worker 内 import.meta 合法
// - 允许 codeSplitting：外置 worker 的 chunk 相对自身 URL 解析，可正常拆分
const factory = createPluginViteConfig({
    pkgDir: import.meta.dirname,
    deps: { defineConfig, vue, fg, minimist, viteStaticCopy, zipPack },
}) as (env: unknown) => Promise<UserConfig> | UserConfig;

export default defineConfig(async (env) => {
    const base = await factory(env);
    return {
        ...base,
        worker: {
            ...(base.worker ?? {}),
            format: 'es' as const,
            // worker 构建默认不跑包级插件，必须显式注入 wasm 外置改写
            plugins: () => [wasmExternalize()],
        },
        plugins: [
            ...(base.plugins ?? []),
            // magick glue 原样复制（不经打包器，理由见 copyMagickGlue 注释）
            copyMagickGlue(import.meta.dirname),
            // wasm 文件平铺复制到 dist/assets（与 glue 运行时解析路径一致）；
            // 仅 ST 变体：pkg-parallel（MT）与未使用的 @jsquash/png 不复制
            viteStaticCopy({
                // rename.stripBase: true → 平铺到 dest（运行时解析要求 wasm 位于
                // assets/ 根，与 worker chunk 同目录）
                targets: [
                    {
                        src: 'node_modules/@jsquash/avif/codec/dec/avif_dec.wasm',
                        dest: 'assets',
                        rename: { stripBase: true },
                    },
                    {
                        src: 'node_modules/@jsquash/avif/codec/enc/avif_enc.wasm',
                        dest: 'assets',
                        rename: { stripBase: true },
                    },
                    {
                        src: 'node_modules/@jsquash/jpeg/codec/dec/mozjpeg_dec.wasm',
                        dest: 'assets',
                        rename: { stripBase: true },
                    },
                    {
                        src: 'node_modules/@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm',
                        dest: 'assets',
                        rename: { stripBase: true },
                    },
                    {
                        src: 'node_modules/@jsquash/oxipng/codec/pkg/squoosh_oxipng_bg.wasm',
                        dest: 'assets',
                        rename: { stripBase: true },
                    },
                    {
                        src: 'node_modules/@jsquash/webp/codec/dec/webp_dec.wasm',
                        dest: 'assets',
                        rename: { stripBase: true },
                    },
                    {
                        src: 'node_modules/@jsquash/webp/codec/enc/webp_enc.wasm',
                        dest: 'assets',
                        rename: { stripBase: true },
                    },
                    {
                        src: 'node_modules/@jsquash/webp/codec/enc/webp_enc_simd.wasm',
                        dest: 'assets',
                        rename: { stripBase: true },
                    },
                    {
                        // magick adapter（ensureMagick）运行时 fetch 的绝对 URL
                        // 指向 assets/magick.wasm。必须用 **x86（memory32）变体**：
                        // 上游 universal glue 的 web 分支只为 x86 变体提供全部
                        // imports（123 项），x64（memory64）变体需要 161 项会在
                        // 浏览器/worker 实例化时报 LinkError（Node 分支全量所以
                        // 本地 Node 测试无法暴露，见 impl-single-image.md Bug 记录）
                        src: 'node_modules/@imagemagick/magick-wasm/dist/x86/magick.wasm',
                        dest: 'assets',
                        rename: { stripBase: true },
                    },
                ],
            }),
        ],
        build: { ...(base.build ?? {}), assetsInlineLimit: 4096 },
    };
});
