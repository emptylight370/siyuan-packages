// Compress worker: serial dispatch of compress/preview requests.
// Dispatch: jpeg/png/webp/avif -> jsquash adapter; gif/tiff -> magick adapter
// (magick glue + 15MB wasm are lazy-loaded via dynamic import / fetch, only
// paid on first gif/tiff use; wasm sits next to this worker, see adapters/magick.ts).

import { compressWithJsquash } from './adapters/jsquash';
import type { WorkerRequest, WorkerResponse } from './protocol';

const MAGICK_WASM_URL = new URL('magick.wasm', self.location.href).href;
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
        return {
            type: 'result',
            id: msg.id,
            product: out.product.buffer as ArrayBuffer,
            width: out.width,
            height: out.height,
            preview: out.preview?.buffer as ArrayBuffer | undefined,
            frames: out.frames,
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
