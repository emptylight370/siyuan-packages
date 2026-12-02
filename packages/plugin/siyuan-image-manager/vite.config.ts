import vue from '@vitejs/plugin-vue';
import fg from 'fast-glob';
import minimist from 'minimist';
import { defineConfig, type UserConfig } from 'vite';
import { viteStaticCopy } from 'vite-plugin-static-copy';
import zipPack from 'vite-plugin-zip-pack';

import { createPluginViteConfig } from '../../../scripts/vite-plugin-config.ts';

// 公共配置在根 scripts/vite-plugin-config.ts；scripts/ 解析不到包内 devDependencies，
// vite 辅助与插件实例必须由包内传入，本文件只保留 pkgDir 与包级差异

// 图片压缩（src/worker/compress.worker.ts）构建形态：
// - Worker 以 ?worker&inline 内联为 blob（思源以 <script> 加载插件产物，
//   非内联 worker 的产物路径会解析到错误位置）；
// - jsquash 的 emscripten glue 用 new URL('xxx.wasm', import.meta.url) 引用 wasm，
//   放开 assetsInlineLimit 使 wasm 以 data URI 内联进 worker chunk，
//   彻底消除运行时路径解析（glue 的 isDataURI 分支直接实例化）；
// - worker.format 用 es：blob worker 内 import.meta（data URI base）仅在 module
//   worker 中合法，iife 会成为语法错误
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
            // worker 内所有动态 import（webp simd 回退等）合并进单一 chunk，
            // 使 ?worker&inline 的产物完全自包含（blob worker 无法解析外部 chunk 相对路径）；
            // rolldown-vite 下 inlineDynamicImports 已弃用，改用 codeSplitting: false
            rollupOptions: { output: { codeSplitting: false } },
        },
        build: { ...(base.build ?? {}), assetsInlineLimit: 100 * 1024 * 1024 },
    };
});
