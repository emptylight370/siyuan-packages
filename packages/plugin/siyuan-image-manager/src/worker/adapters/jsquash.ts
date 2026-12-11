// jsquash 适配器：各格式 decode → encode（PNG 走 oxipng 无损优化）。
// 契约（node_modules 实测版本核对，impl-single-image.md 确认项 G）：
// - @jsquash/jpeg 1.6：encode(ImageData, Partial<EncodeOptions>)，quality 0–100、
//   chroma_subsample 为数字（settings 存 UI 口径 0–1 与 '420' 字符串，此处转换）
// - @jsquash/webp 1.5：encode(ImageData, Partial<EncodeOptions>)，quality 0–100、method 0–6
//   （内部按 simd() 探测动态回退 simd/非 simd 构建，二者均为单线程）
// - @jsquash/avif 2.1 / @jsquash/oxipng 2.3：包顶层入口会按特征探测动态引入 MT（多线程）
//   构建——MT 依赖 SharedArrayBuffer（COOP/COEP），思源环境不可用且会显著膨胀产物；
//   因此这两个格式直连 codec 的单线程子路径，绕开 MT 分支：
//   * oxipng → @jsquash/oxipng/codec/pkg/squoosh_oxipng.js（wasm-bindgen：default init + named optimise）
//   * avif   → @jsquash/avif/codec/enc/avif_enc.js + utils.initEmscriptenModule（复刻顶层包装的
//     defaultOptions 合并与 lossless 语义，见下方 compressAvif）
// wasm 加载：经 vite assetsInlineLimit 内联为 data URI，emscripten/wasm-bindgen glue 的
// isDataURI 分支直接实例化，无运行时路径解析；worker 以 ?worker&inline 打包，
// 配 worker.rollupOptions.output.inlineDynamicImports 使 worker chunk 完全自包含。

import { decode as decodeJpeg, encode as encodeJpeg } from '@jsquash/jpeg';
import { decode as decodeWebp, encode as encodeWebp } from '@jsquash/webp';
import decodeAvif from '@jsquash/avif/decode.js';
import avifEncoderFactory from '@jsquash/avif/codec/enc/avif_enc.js';
import { defaultOptions as avifDefaultOptions } from '@jsquash/avif/meta.js';
import { initEmscriptenModule } from '@jsquash/avif/utils.js';
import { default as oxipngInit, optimise as oxipngOptimise } from '@jsquash/oxipng/codec/pkg/squoosh_oxipng.js';

import type { AvifParams, CompressibleFormat, JpegParams, PngParams, WebpParams } from '../../core/settings';

export interface AdapterOutput {
    product: Uint8Array;
    width: number;
    height: number;
    /** TIFF preview bitmap (PNG bytes; browsers do not render TIFF, display only) */
    preview?: Uint8Array;
    /** 帧数（magick GIF 管线报告；>1 即动图） */
    frames?: number;
}

type ParamsMap = {
    jpeg: JpegParams;
    png: PngParams;
    webp: WebpParams;
    avif: AvifParams;
};

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteLength + bytes.byteOffset) as ArrayBuffer;
}

/** PNG 尺寸直接读 IHDR（固定偏移：8 字节签名 + 4 长度 + 4 类型，宽高各 4 字节大端）。 */
function pngDimensions(bytes: Uint8Array): { width: number; height: number } {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { width: view.getUint32(16), height: view.getUint32(20) };
}

let avifModule: Promise<unknown> | null = null;
async function ensureAvifModule(): Promise<Awaited<ReturnType<typeof initEmscriptenModule>>> {
    avifModule ??= initEmscriptenModule(avifEncoderFactory);
    return await avifModule;
}

let oxipngReady: Promise<unknown> | null = null;
async function ensureOxipng(): Promise<void> {
    oxipngReady ??= oxipngInit();
    await oxipngReady;
}

export type JsquashFormat = Exclude<CompressibleFormat, 'gif' | 'tiff'>;

export async function compressWithJsquash(
    format: JsquashFormat,
    bytes: Uint8Array,
    params: ParamsMap[JsquashFormat],
): Promise<AdapterOutput> {
    const ab = toArrayBuffer(bytes);
    switch (format) {
        case 'jpeg': {
            const image = await decodeJpeg(ab);
            const jpegParams = params as JpegParams;
            // chroma_subsample: luma sampling factor (upstream mozjpeg_encoder.cpp),
            // only effective when auto_subsample=false; 1=444, 2=420, 4=411.
            // 422 is not expressible (h/v forced equal); 'auto' lets mozjpeg choose.
            const factors: Record<string, number> = { '444': 1, '420': 2, '411': 4 };
            const subsampling = String(jpegParams.chromaSubsampling);
            const product = await encodeJpeg(image, {
                quality: Math.round(jpegParams.quality),
                progressive: jpegParams.progressive,
                auto_subsample: subsampling === 'auto',
                chroma_subsample: factors[subsampling] ?? 2,
                trellis_multipass: jpegParams.trellisMultipass,
                trellis_loops: Math.round(jpegParams.trellisLoops),
            });
            return { product: new Uint8Array(product), width: image.width, height: image.height };
        }
        case 'png': {
            // oxipng 直接优化原始字节（无损），尺寸不变，无需 decode
            await ensureOxipng();
            const pngParams = params as PngParams;
            const product = oxipngOptimise(new Uint8Array(ab), pngParams.level, false, true);
            const { width, height } = pngDimensions(bytes);
            return { product, width, height };
        }
        case 'webp': {
            const image = await decodeWebp(ab);
            const webpParams = params as WebpParams;
            const product = await encodeWebp(image, {
                lossless: webpParams.lossless ? 1 : 0,
                quality: webpParams.quality,
                method: webpParams.method,
                use_sharp_yuv: webpParams.useSharpYuv ? 1 : 0,
                // near_lossless 仅作用于 lossless 编码，有损模式下不传
                near_lossless: webpParams.lossless ? Math.round(webpParams.nearLossless) : 0,
            });
            return { product: new Uint8Array(product), width: image.width, height: image.height };
        }
        case 'avif': {
            const image = await decodeAvifInner(ab);
            const avifParams = params as AvifParams;
            return compressAvif(image, avifParams);
        }
        default: {
            const exhaustive: never = format;
            throw new Error(`unsupported format: ${String(exhaustive)}`);
        }
    }
}

async function decodeAvifInner(ab: ArrayBuffer): Promise<ImageData> {
    // decodeAvif 来自 '@jsquash/avif/decode.js' ST 子路径：包顶层 index.js → encode.js
    // 引用 MT 构建的 pthread worker，即使运行时不选 MT，也会让 rolldown
    // emit 出 4.6MB 的 avif_enc_mt.worker 文件
    const image = await decodeAvif(ab);
    if (!image) throw new Error('avif decode failed');
    return image;
}

/** 按格式解码为 ImageData（相似度计算的像素来源；png 不在 jsquash 路径）。 */
export async function decodePixels(format: JsquashFormat, ab: ArrayBuffer): Promise<ImageData> {
    switch (format) {
        case 'jpeg':
            return await decodeJpeg(ab);
        case 'webp':
            return await decodeWebp(ab);
        case 'avif':
            return await decodeAvifInner(ab);
        default:
            throw new Error('jsquash adapter cannot decode ' + format);
    }
}

/** 复刻 @jsquash/avif 顶层 encode 包装的 defaultOptions 合并与 lossless 语义（仅 ST）。 */
async function compressAvif(image: ImageData, avifParams: AvifParams): Promise<AdapterOutput> {
    const mod = (await ensureAvifModule()) as {
        encode(data: BufferSource, width: number, height: number, options: Record<string, unknown>): Uint8Array | null;
    };
    const options: Record<string, unknown> = { ...avifDefaultOptions };
    if (avifParams.lossless) {
        // 与顶层包装一致：lossless 强制 quality 100 / qualityAlpha -1 / subsample 3
        options.lossless = true;
        options.quality = 100;
        options.qualityAlpha = -1;
        options.subsample = 3;
    } else {
        options.lossless = false;
        options.quality = avifParams.quality;
    }
    const product = mod.encode(new Uint8Array(image.data.buffer), image.width, image.height, options);
    if (!product) throw new Error('avif encode failed');
    return { product, width: image.width, height: image.height };
}
