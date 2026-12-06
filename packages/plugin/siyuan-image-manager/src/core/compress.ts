// 压缩客户端：外置 Worker（?worker，产物为 dist/assets 下的真实文件）+
// 串行队列（一次只处理一张，对应设计「多图串行」约定）。
// 外置的收益：worker 代码与 8 个 wasm codec 以独立文件存在 dist（约 8MB），
// index.js 仅剩主线程代码（~100KB），思源启动加载大幅减轻；wasm 在对应格式
// 首次压缩时才由 worker fetch（emscripten glue 的 new URL(asset, import.meta.url)
// 在外置 module worker 中基于真实 URL 解析 ✓），且被浏览器缓存。
// 原始字节经 structured clone 传入 Worker（不用 transfer），调用方仍可复用——预览面板的「重新压缩」依赖此语义。

// ?worker&url：产物为 dist/assets 下的真实 worker 文件，import 仅用于触发构建产物生成
// （其导出的 URL 是根绝对路径，不能直接用——思源插件部署在 /plugins/<name>/ 下）；
// 主包输出为 CJS（import.meta 会被替换为 {}），因此用思源固定的插件部署路径约定构造 URL。
import workerUrl from '../worker/compress.worker?worker&url';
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

    constructor(pluginName: string) {
        // 思源内核把工作空间 data/plugins/<插件名>/ 伺服在 /plugins/<插件名>/ 下，
        // worker 与 wasm 都由构建复制到该目录的 assets/ 内；?worker&url 的导出值
        // 形如 /assets/<name>-<hash>.js（根绝对路径），取 basename 拼回插件真实路径
        const workerFile = workerUrl.split('/').pop() ?? '';
        const url = `${location.origin}/plugins/${pluginName}/assets/${workerFile}`;
        this.worker = new Worker(url, { type: 'module', name: 'siyuan-image-manager-compress' });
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
