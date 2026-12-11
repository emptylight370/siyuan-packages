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
import type { CompressParams, WorkerResponse } from '../worker/protocol';
import type { CompressibleFormat } from './settings';

export interface CompressOutcome {
    product: Uint8Array;
    width: number;
    height: number;
    /** TIFF 预览位图（PNG 字节，浏览器 <img> 不渲染 TIFF，仅展示用） */
    preview?: Uint8Array;
    /** 帧数（magick GIF 管线报告；>1 即动图） */
    frames?: number;
    /** 压缩前后相似度（仅有损路径计算） */
    similarity?: { ssim: number; psnr: number };
}

export class CompressService {
    private worker: Worker;
    private nextId = 1;
    private readonly pending = new Map<
        number,
        { resolve: (v: CompressOutcome | Uint8Array) => void; reject: (e: Error) => void }
    >();
    private queueTail: Promise<unknown> = Promise.resolve();

    constructor(pluginName: string) {
        // 思源内核把工作空间 data/plugins/<插件名>/ 伺服在 /plugins/<插件名>/ 下，
        // worker 与 wasm 都由构建复制到该目录的 assets/ 内；?worker&url 的导出值
        // 形如 /assets/<name>-<hash>.js（根绝对路径），取 basename 拼回插件真实路径
        const workerFile = workerUrl.split('/').pop() ?? '';
        const url = `${location.origin}/plugins/${pluginName}/assets/${workerFile}`;
        this.worker = new Worker(url, { type: 'module', name: 'siyuan-image-manager-compress' });
        this.worker.onmessage = (event: MessageEvent) => {
            this.settle(event.data as WorkerResponse);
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

    /** 串行生成 TIFF 的 PNG 预览位图（原图展示用；浏览器 <img> 不渲染 TIFF）。 */
    preview(format: 'tiff', bytes: Uint8Array): Promise<Uint8Array> {
        const task = this.queueTail.then(() => this.sendPreview(format, bytes));
        this.queueTail = task.catch(() => undefined);
        return task;
    }

    terminate(): void {
        this.worker.terminate();
        this.pending.clear();
    }

    private dispatch(format: CompressibleFormat, bytes: Uint8Array, params: CompressParams): Promise<CompressOutcome> {
        const id = this.nextId++;
        return new Promise<CompressOutcome>((resolve, reject) => {
            // pending.resolve 为联合签名：compress 消息只会回落 Outcome（preview 消息
            // 才回落 Uint8Array），sendPreview 侧同样用包装按各自 Promise 类型收窄
            this.pending.set(id, { resolve: (v) => resolve(v as CompressOutcome), reject });
            // 不使用 transfer：保留调用方原始字节（预览面板的「重新压缩」需要重复使用）
            this.worker.postMessage({ type: 'compress', id, format, bytes: bytes.buffer, params });
        });
    }

    private sendPreview(format: 'tiff', bytes: Uint8Array): Promise<Uint8Array> {
        const id = this.nextId++;
        return new Promise<Uint8Array>((resolve, reject) => {
            this.pending.set(id, { resolve: (v) => resolve(v as Uint8Array), reject });
            // 不使用 transfer：调用方（预览面板）可能重复请求同一原图
            this.worker.postMessage({ type: 'preview', id, format, bytes: bytes.buffer });
        });
    }

    private settle(msg: WorkerResponse): void {
        const entry = this.pending.get(msg.id);
        if (!entry) return;
        this.pending.delete(msg.id);
        if (msg.type === 'error') {
            entry.reject(new Error(msg.reason ?? 'compress failed'));
        } else if (msg.type === 'preview') {
            entry.resolve(new Uint8Array(msg.data));
        } else {
            entry.resolve({
                product: new Uint8Array(msg.product ?? new ArrayBuffer(0)),
                width: msg.width ?? 0,
                height: msg.height ?? 0,
                preview: msg.preview ? new Uint8Array(msg.preview) : undefined,
                frames: msg.frames,
                similarity: msg.similarity,
            });
        }
    }
}
