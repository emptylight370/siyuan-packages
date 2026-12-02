// 压缩 Worker：串行处理主线程发来的单条压缩请求。
// 消息协议见 protocol.ts；主线程侧封装见 core/compress.ts（串行队列 + Promise）。

import { compressWithJsquash } from './adapters/jsquash';
import type { CompressRequest, WorkerResponse } from './protocol';

self.onmessage = async (event: MessageEvent<CompressRequest>) => {
    const msg = event.data;
    if (msg.type !== 'compress') return;
    try {
        const { product, width, height } = await compressWithJsquash(msg.format, new Uint8Array(msg.bytes), msg.params);
        const response: WorkerResponse = {
            type: 'result',
            id: msg.id,
            product: product.buffer as ArrayBuffer,
            width,
            height,
        };
        (self as unknown as Worker).postMessage(response, [response.product]);
    } catch (err) {
        const response: WorkerResponse = { type: 'error', id: msg.id, reason: String(err) };
        (self as unknown as Worker).postMessage(response);
    }
};
