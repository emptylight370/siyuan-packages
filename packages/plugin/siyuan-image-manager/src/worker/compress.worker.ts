// Compress worker: serial dispatch of compress/preview requests.
// Dispatch: jpeg/png/webp/avif -> jsquash adapter; gif/tiff -> magick adapter
// (magick glue + 15MB wasm are lazy-loaded via dynamic import / fetch, only
// paid on first gif/tiff use; wasm sits next to this worker, see adapters/magick.ts).

import { compressWithJsquash, decodePixels, type JsquashFormat } from './adapters/jsquash';
import type { MagickFormat } from '@imagemagick/magick-wasm';
import type { CompressibleFormat } from '../core/settings';
import type { CompressParams, WorkerRequest, WorkerResponse } from './protocol';
import { computeSimilarity, type Similarity } from './similarity';

const MAGICK_WASM_URL = new URL('magick.wasm', self.location.href).href;

/** 有损路径判定（相似度仅对有损压缩有意义；PNG 恒无损不列出）。 */
function isLossyActive(format: CompressibleFormat, params: CompressParams): boolean {
    const p = params as { lossless?: boolean; allowLossy?: boolean };
    switch (format) {
        case 'jpeg':
            return true;
        case 'webp':
        case 'avif':
        case 'gif':
            return p.lossless !== true;
        case 'tiff':
            // 有损档受设置面板「允许有损压缩」门控
            return p.allowLossy === true && p.lossless !== true;
        default:
            return false;
    }
}

/** 解码任意格式字节为 ImageData：jsquash 直解；gif/tiff 经 magick RGBA 直出。 */
async function decodeImageData(format: CompressibleFormat, bytes: Uint8Array): Promise<ImageData> {
    if (format === 'gif' || format === 'tiff') {
        const m = await import('./adapters/magick');
        await m.ensureMagick(MAGICK_WASM_URL);
        // 字面量即 MagickFormat 联合类型的成员（type-only 导入，glue 仍按需加载）
        const fmt: MagickFormat = format === 'gif' ? 'GIF' : 'TIFF';
        return m.decodeToImageData(bytes, fmt);
    }
    return await decodePixels(format as JsquashFormat, bytes.buffer as ArrayBuffer);
}

/** 压缩后相似度（仅有损路径计算）。 */
async function outcomeSimilarity(
    format: CompressibleFormat,
    originalBytes: Uint8Array,
    product: Uint8Array,
    params: CompressParams,
): Promise<Similarity | undefined> {
    if (!isLossyActive(format, params)) return undefined;
    const [originalPixels, productPixels] = await Promise.all([
        decodeImageData(format, originalBytes),
        decodeImageData(format, product),
    ]);
    return computeSimilarity(originalPixels, productPixels);
}

async function dispatch(msg: WorkerRequest): Promise<WorkerResponse> {
    if (msg.type === 'compress') {
        const bytes = new Uint8Array(msg.bytes);
        // 局部常量：收窄结果在嵌套回调里仍然生效（msg.format 的收窄会失效）
        const format = msg.format;
        const out =
            format === 'gif' || format === 'tiff'
                ? await import('./adapters/magick').then(async (m) => {
                      await m.ensureMagick(MAGICK_WASM_URL);
                      return await m.compressWithMagick(format, bytes, msg.params);
                  })
                : await compressWithJsquash(format, bytes, msg.params);
        const similarity = await outcomeSimilarity(format, bytes, out.product, msg.params);
        return {
            type: 'result',
            id: msg.id,
            product: out.product.buffer as ArrayBuffer,
            width: out.width,
            height: out.height,
            preview: out.preview?.buffer as ArrayBuffer | undefined,
            frames: out.frames,
            similarity,
        };
    }
    if (msg.type === 'preview') {
        const m = await import('./adapters/magick');
        await m.ensureMagick(MAGICK_WASM_URL);
        const data = await m.tiffPreviewPng(new Uint8Array(msg.bytes));
        return { type: 'preview', id: msg.id, data: data.buffer as ArrayBuffer };
    }
    return { type: 'error', id: (msg as { id?: number }).id ?? -1, reason: 'unknown request type' };
}
self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
    const msg = event.data;
    try {
        const response = await dispatch(msg);
        const transfer: ArrayBuffer[] = [];
        if ('product' in response && response.product) transfer.push(response.product);
        if ('preview' in response && response.preview) transfer.push(response.preview);
        if ('data' in response && response.data) transfer.push(response.data);
        (self as unknown as Worker).postMessage(response, transfer);
    } catch (err) {
        const response: WorkerResponse = { type: 'error', id: (msg as { id?: number }).id ?? -1, reason: String(err) };
        (self as unknown as Worker).postMessage(response);
    }
};
