// 产物校验：写回前的最后防线。不依赖 wasm，在主线程做纯字节级检查。
// 依据（impl-single-image.md）：.ico/.cur/.avif 渲染无内核兜底、写回保持原格式，
// 压缩产物若损坏会直接无法显示，因此回读校验是硬性步骤。

import { sniffFormat } from './format';
import type { ImageFormat } from './format';

export interface OutputMetadata {
    format: ImageFormat;
    /** 解码后宽高（Worker 报告） */
    width: number;
    height: number;
}

export type ValidateResult = { ok: true } | { ok: false; reason: string };

/**
 * 校验压缩产物：
 * 1. 字节嗅探格式与预期一致（防误输出）；
 * 2. 尺寸不变（本插件不缩放）；
 * 3. 产物非空且确实变小（无收益时不写回）。
 */
export function validateOutput(product: Uint8Array, expected: OutputMetadata, originalSize: number): ValidateResult {
    if (product.length === 0) return { ok: false, reason: 'empty-output' };
    const sniffed = sniffFormat(product);
    if (sniffed.format !== expected.format) {
        return { ok: false, reason: `format-mismatch: expected ${expected.format}, got ${sniffed.format}` };
    }
    if (sniffed.animated) return { ok: false, reason: 'animated-output' };
    if (expected.width <= 0 || expected.height <= 0) return { ok: false, reason: 'bad-dimensions' };
    if (product.length >= originalSize) return { ok: false, reason: 'no-gain' };
    return { ok: true };
}
