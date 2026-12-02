// 压缩客户端：inline Worker（?worker&inline，blob URL 加载，无产物路径解析问题）+
// 串行队列（一次只处理一张，对应设计「多图串行」约定）。
// 原始字节经 structured clone 传入 Worker（不用 transfer），调用方仍可复用——预览面板的「重新压缩」依赖此语义。

import CompressWorker from '../worker/compress.worker?worker&inline';
import type { CompressParams } from '../worker/protocol';
import type { CompressibleFormat } from './settings';

export interface CompressOutcome {
    product: Uint8Array;
    width: number;
    height: number;
}

export class CompressService {
    private worker: Worker;
    private nextId = 1;
    private readonly pending = new Map<number, { resolve: (v: CompressOutcome) => void; reject: (e: Error) => void }>();
    private queueTail: Promise<unknown> = Promise.resolve();

    constructor() {
        this.worker = new CompressWorker();
        this.worker.onmessage = (event: MessageEvent) => {
            const msg = event.data;
            if (msg.type === 'result' || msg.type === 'error') this.settle(msg);
        };
        this.worker.onerror = (event) => {
            const err = new Error(`compress worker crashed: ${event.message ?? String(event)}`);
            for (const entry of this.pending.values()) entry.reject(err);
            this.pending.clear();
        };
    }

    /** 串行压缩一张图片。 */
    compress(format: CompressibleFormat, bytes: Uint8Array, params: CompressParams): Promise<CompressOutcome> {
        const task = this.queueTail.then(() => this.dispatch(format, bytes, params));
        this.queueTail = task.catch(() => undefined); // 队列不因单次失败中断
        return task;
    }

    terminate(): void {
        this.worker.terminate();
        this.pending.clear();
    }

    private dispatch(format: CompressibleFormat, bytes: Uint8Array, params: CompressParams): Promise<CompressOutcome> {
        const id = this.nextId++;
        return new Promise<CompressOutcome>((resolve, reject) => {
            this.pending.set(id, { resolve, reject });
            // 不使用 transfer：保留调用方原始字节（预览面板的「重新压缩」需要重复使用）
            this.worker.postMessage({ type: 'compress', id, format, bytes: bytes.buffer, params });
        });
    }

    private settle(msg: {
        type: 'result' | 'error';
        id: number;
        product?: ArrayBuffer;
        width?: number;
        height?: number;
        reason?: string;
    }): void {
        const entry = this.pending.get(msg.id);
        if (!entry) return;
        this.pending.delete(msg.id);
        if (msg.type === 'result') {
            entry.resolve({
                product: new Uint8Array(msg.product ?? new ArrayBuffer(0)),
                width: msg.width ?? 0,
                height: msg.height ?? 0,
            });
        } else {
            entry.reject(new Error(msg.reason ?? 'compress failed'));
        }
    }
}
