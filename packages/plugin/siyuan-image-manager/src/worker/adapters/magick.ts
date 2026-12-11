// magick-wasm adapter: GIF (static & animated) and TIFF compression.
// API verified against installed version 0.0.46 type defs (index.d.ts):
// - initializeImageMagick(bytes): caller fetches the wasm from an absolute
//   URL (deployment path /plugins/<name>/assets/) and passes bytes in;
// - GIF lossy: quality 0–100 → palette colors (images.quantize({colors})).
//   Note: QuantizeSettings.colors IS available in 0.0.46 (earlier "colors not
//   directly callable" note was wrong); GIF encoders ignore the quality
//   setter, so colors is the real strength knob. Collection quantize shares
//   one palette across frames (no per-frame flicker on animated GIFs);
// - GIF lossless: images.optimize() (-layers optimize; a COLLECTION method —
//   IMagickImage has no optimize(), so GIF always goes through
//   MagickImageCollection);
// - Animated GIF (frames > 1) is FORCED lossless (optimize); lossy quantize
//   applies to static GIF only — the shared palette pollutes frames with
//   diverging content (see impl-single-image.md);
// - TIFF lossless: img.setCompression(Zip); lossy: quality setter +
//   img.setCompression(JPEG). IMagickImage.write callback payload is the
//   encoded bytes synchronously during the callback.
// TODO(spike): runtime behavior (animated GIF quantize, JPEG-in-TIFF output)
// still to be verified by deployment testing (see impl-single-image.md).

import {
    CompressionMethod,
    ImageMagick,
    initializeImageMagick,
    MagickFormat,
    MagickImageCollection,
    QuantizeSettings,
} from '@imagemagick/magick-wasm';
import type { AdapterOutput } from './jsquash';
import type { CompressParams } from '../protocol';
import type { CompressibleFormat } from '../../core/settings';
let initPromise: Promise<void> | null = null;

/** wasm sits next to the worker chunk (flat dist/assets/, copied by viteStaticCopy). */
export async function ensureMagick(wasmUrl: string): Promise<void> {
    initPromise ??= (async () => {
        const res = await fetch(wasmUrl);
        if (!res.ok) throw new Error('fetch magick.wasm failed: ' + String(res.status));
        await initializeImageMagick(new Uint8Array(await res.arrayBuffer()));
    })();
    await initPromise;
}

const MAGICK_FORMAT: Partial<Record<CompressibleFormat, MagickFormat>> = {
    gif: MagickFormat.Gif,
    tiff: MagickFormat.Tiff,
};
/** GIF/TIFF compression (bytes = original file bytes; caller must ensureMagick first). */
export async function compressWithMagick(
    format: 'gif' | 'tiff',
    bytes: Uint8Array,
    params: CompressParams,
): Promise<AdapterOutput> {
    const fmt = MAGICK_FORMAT[format];
    if (!fmt) throw new Error('magick adapter does not support ' + format);
    const p = params as { lossless: boolean; quality: number; allowLossy?: boolean };

    if (format === 'gif') return compressGif(bytes, p);
    // TIFF 有损档受设置面板「允许有损压缩」门控：未启用（allowLossy 缺省/false）
    // 时强制无损——防历史存储的 lossless:false 在门控关闭后漏过
    const lossless = p.lossless || (format === 'tiff' && p.allowLossy !== true);
    return await ImageMagick.read(bytes, fmt, (img) => {
        if (lossless) {
            img.setCompression(CompressionMethod.Zip);
        } else {
            img.quality = Math.round(p.quality);
            img.setCompression(CompressionMethod.JPEG);
        }
        let product: Uint8Array = new Uint8Array(0);
        img.write(fmt, (data) => {
            product = data;
        });

        // TIFF output is not rendered by <img>; attach a PNG bitmap for the
        // preview dialog (write-back stays TIFF).
        let previewBytes: Uint8Array = new Uint8Array(0);
        img.write(MagickFormat.Png, (data) => {
            previewBytes = data;
        });

        return {
            product,
            width: img.width,
            height: img.height,
            preview: previewBytes.byteLength > 0 ? previewBytes : undefined,
        } satisfies AdapterOutput;
    });
}

function compressGif(bytes: Uint8Array, p: { lossless: boolean; quality: number }): AdapterOutput {
    // GIF（含动图）必须走集合：optimize 是 -layers optimize（集合级），
    // 集合 quantize 让全部帧共享一套全局调色板，避免逐帧调色板闪烁。
    const images = MagickImageCollection.create(bytes);
    try {
        // 动图（帧数 > 1）固定走无损帧优化：有损量化的全局调色板会污染内容
        // 差异大的帧（颜色偏差比逐帧量化更大），未实测前不放开（见 impl-single-image.md）
        if (images.length > 1 || p.lossless) {
            images.optimize();
        } else {
            const q = new QuantizeSettings();
            // quality 0–100 → 调色板颜色数 2–256（100 档 = 原始 256 色上限）
            q.colors = Math.max(2, Math.min(256, Math.round((p.quality / 100) * 256)));
            images.quantize(q);
        }
        let product: Uint8Array = new Uint8Array(0);
        images.write(MagickFormat.Gif, (data) => {
            product = data;
        });
        const first = images[0];
        return { product, width: first.width, height: first.height, frames: images.length };
    } finally {
        images.dispose();
    }
}
/** Decode raw TIFF bytes into a PNG bitmap (preview display only). */
export async function tiffPreviewPng(bytes: Uint8Array): Promise<Uint8Array> {
    return await ImageMagick.read(bytes, MagickFormat.Tiff, (img) => {
        let out: Uint8Array = new Uint8Array(0);
        img.write(MagickFormat.Png, (d) => {
            out = d;
        });
        return out;
    });
}

/**
 * 解码任意 magick 支持格式为 ImageData（相似度计算用）。
 * 经 getPixels toByteArray("RGBA") 直出原始像素，无需 PNG 中转。
 */
export function decodeToImageData(bytes: Uint8Array, fmt: MagickFormat): ImageData {
    return ImageMagick.read(bytes, fmt, (img) => {
        const rgba = img.getPixels((pixels) => pixels.toByteArray(0, 0, img.width, img.height, 'RGBA'));
        if (!rgba) throw new Error('magick pixel export failed');
        // ImageData 构造器在 worker 全局可用（Chromium）
        // 拷贝为自持 ArrayBuffer 的数组（ImageData 要求 ArrayBuffer 而非 SharedArrayBuffer 视图）
        return new ImageData(new Uint8ClampedArray(rgba), img.width, img.height);
    });
}
