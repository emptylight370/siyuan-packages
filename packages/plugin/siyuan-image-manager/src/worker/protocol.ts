// Worker 消息协议（主线程 compress.ts 与 compress.worker.ts 共用的类型定义）。

import type { CompressibleFormat } from '../core/settings';
import type { AvifParams, GifParams, JpegParams, PngParams, TiffParams, WebpParams } from '../core/settings';

export type CompressParams = JpegParams | PngParams | WebpParams | AvifParams | GifParams | TiffParams;

export interface CompressRequest {
    type: 'compress';
    id: number;
    format: CompressibleFormat;
    /** 请求方 transfer 过来的原始文件字节，处理方接管所有权 */
    bytes: ArrayBuffer;
    params: CompressParams;
}

/** TIFF 预览请求：浏览器 <img> 不渲染 TIFF，由 magick 解码为 PNG 供弹窗展示 */
export interface PreviewRequest {
    type: 'preview';
    id: number;
    format: CompressibleFormat;
    bytes: ArrayBuffer;
}

export type WorkerRequest = CompressRequest | PreviewRequest;

export interface CompressResultOk {
    type: 'result';
    id: number;
    /** 压缩产物（transfer 回主线程） */
    product: ArrayBuffer;
    width: number;
    height: number;
    /** TIFF 的预览位图（PNG 字节，transfer 回主线程，仅 tiff 提供） */
    preview?: ArrayBuffer;
    /** 帧数（magick GIF 管线报告；>1 即动图） */
    frames?: number;
    /** 压缩前后相似度（仅有损路径计算） */
    similarity?: { ssim: number; psnr: number };
}

export interface PreviewResultOk {
    type: 'preview';
    id: number;
    /** 预览位图（PNG 字节，transfer 回主线程） */
    data: ArrayBuffer;
}

export interface CompressResultError {
    type: 'error';
    id: number;
    reason: string;
}

export type WorkerResponse = CompressResultOk | PreviewResultOk | CompressResultError;
