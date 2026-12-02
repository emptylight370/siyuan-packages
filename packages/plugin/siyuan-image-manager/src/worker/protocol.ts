// Worker 消息协议（主线程 compress.ts 与 compress.worker.ts 共用的类型定义）。

import type { CompressibleFormat } from '../core/settings';
import type { AvifParams, JpegParams, PngParams, WebpParams } from '../core/settings';

export type CompressParams = JpegParams | PngParams | WebpParams | AvifParams;

export interface CompressRequest {
    type: 'compress';
    id: number;
    format: CompressibleFormat;
    /** 请求方 transfer 过来的原始文件字节，处理方接管所有权 */
    bytes: ArrayBuffer;
    params: CompressParams;
}

export interface CompressResultOk {
    type: 'result';
    id: number;
    /** 压缩产物（transfer 回主线程） */
    product: ArrayBuffer;
    width: number;
    height: number;
}

export interface CompressResultError {
    type: 'error';
    id: number;
    reason: string;
}

export type WorkerResponse = CompressResultOk | CompressResultError;
