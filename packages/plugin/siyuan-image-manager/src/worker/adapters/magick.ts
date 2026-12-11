// magick-wasm adapter: GIF (static & animated) and TIFF compression.
// 加载形态（重要）：glue **不经打包器**——rolldown 的转换会破坏 universal
// bundle 的行为（浏览器/worker 下先 LinkError 后 IM 读图 ImproperImageHeader；
// Node 直跑原始文件全绿，见 impl-single-image.md Bug 记录）。glue（UMD 构建，
// dist/index.umd.cjs）由 vite 插件原样复制为 assets/magick-glue.js，worker 运行
// 时副作用 import 外部 URL——UMD 经 globalThis 分支挂载 globalThis['magick-wasm']，
// 从那里取模块对象（而非 import 的返回值）。
// wasm 必须用 **x86（memory32）变体**：上游 ESM glue 的 web 分支只为 x86 提供全部
// imports，x64（memory64）变体在浏览器/worker 必报 LinkError；Node 分支全量所以
// Node 测试无法暴露。
// API（0.0.47 实测，index.d.ts）：
// - GIF lossy: quality 0–100 → 调色板颜色数（集合 quantize({colors})）；GIF 编码器
//   忽略 quality setter，colors 才是真正的有损强度旋钮
// - GIF lossless: images.optimize()（-layers optimize；集合级方法——GIF 全部经
//   MagickImageCollection）
// - TIFF lossless: img.setCompression(Zip)；lossy: quality setter + setCompression(JPEG)
// - TIFF 产物 <img> 不渲染：同步产出 PNG 位图随 AdapterOutput.preview 返回

import type { AdapterOutput } from './jsquash';
import type { CompressParams } from '../protocol';
import type { CompressibleFormat } from '../../core/settings';

type MagickFormat = string;

/** glue/wasm 的加载 promise；worker 串行队列保证并发安全 */
let modPromise: Promise<MagickModule> | null = null;

interface MagickModule {
    initializeImageMagick(bytes: Uint8Array): Promise<void>;
    ImageMagick: {
        read<T>(bytes: Uint8Array, format: MagickFormat, callback: (img: IMagickImage) => T): Promise<T>;
    };
    MagickImageCollection: {
        create(bytes: Uint8Array): MagickImageCollectionInstance;
    };
    QuantizeSettings: new () => { colors: number };
    CompressionMethod: { Zip: number; JPEG: number };
    MagickFormat: Record<string, string>;
}

interface IMagickImage {
    width: number;
    height: number;
    quality: number;
    setCompression(method: number): void;
    write(format: MagickFormat, callback: (data: Uint8Array) => void): void;
    getPixels<T>(
        callback: (pixels: {
            toByteArray(x: number, y: number, w: number, h: number, map: string): Uint8Array | null;
        }) => T,
    ): T;
}

interface MagickImageCollectionInstance extends Array<IMagickImage> {
    /** 展开每帧为全画布尺寸（-coalesce） */
    coalesce(): void;
    optimize(): void;
    quantize(settings?: { colors: number }): unknown;
    write(format: MagickFormat, callback: (data: Uint8Array) => void): void;
    dispose(): void;
}

/** 加载 glue（外部文件，副作用挂载 globalThis）+ fetch wasm 字节并初始化。 */
export async function ensureMagick(glueUrl: string, wasmUrl: string): Promise<void> {
    modPromise ??= (async () => {
        // @vite-ignore：glue 是运行时动态加载的外部文件（assets/magick-glue.js），
        // 必须原样保留动态 import，禁止打包器解析/转换。UMD 无 import/export
        // 语句，作为 ESM 副作用导入后挂载 globalThis['magick-wasm']
        await import(/* @vite-ignore */ glueUrl);
        const mod = (globalThis as unknown as Record<string, unknown>)['magick-wasm'] as MagickModule;
        if (!mod) throw new Error('magick glue did not mount globalThis["magick-wasm"]');
        const res = await fetch(wasmUrl);
        if (!res.ok) throw new Error('fetch magick.wasm failed: ' + String(res.status));
        await mod.initializeImageMagick(new Uint8Array(await res.arrayBuffer()));
        return mod;
    })();
    await modPromise;
}

async function moduleReady(): Promise<MagickModule> {
    if (!modPromise) throw new Error('ensureMagick must be called before using the magick adapter');
    return await modPromise;
}

const MAGICK_FORMAT: Partial<Record<CompressibleFormat, MagickFormat>> = {
    gif: 'GIF',
    tiff: 'TIFF',
};
/** GIF/TIFF compression (bytes = original file bytes; caller must ensureMagick first). */
export async function compressWithMagick(
    format: 'gif' | 'tiff',
    bytes: Uint8Array,
    params: CompressParams,
): Promise<AdapterOutput> {
    const mod = await moduleReady();
    const fmt = MAGICK_FORMAT[format];
    if (!fmt) throw new Error('magick adapter does not support ' + format);
    const p = params as { lossless: boolean; quality: number; allowLossy?: boolean };

    if (format === 'gif') return compressGif(mod, bytes, p);
    // TIFF 有损档受设置面板「允许有损压缩」门控：未启用（allowLossy 缺省/false）
    // 时强制无损——防历史存储的 lossless:false 在门控关闭后漏过
    const lossless = p.lossless || p.allowLossy !== true;
    return await mod.ImageMagick.read(bytes, fmt, (img) => {
        if (lossless) {
            img.setCompression(mod.CompressionMethod.Zip);
        } else {
            img.quality = Math.round(p.quality);
            img.setCompression(mod.CompressionMethod.JPEG);
        }
        let product: Uint8Array = new Uint8Array(0);
        img.write(fmt, (data) => {
            // write 回调的数据是 wasm 堆内存的视图——拷贝为自持 ArrayBuffer 的
            // 数组，否则 worker 回传时 postMessage 的 transfer 列表会报
            // "ArrayBuffer ... is not detachable"（jsquash 编码器返回独立
            // ArrayBuffer 无此问题，四老格式不受影响）
            product = new Uint8Array(data);
        });

        // TIFF output is not rendered by <img>; attach a PNG bitmap for the
        // preview dialog (write-back stays TIFF).
        let previewBytes: Uint8Array = new Uint8Array(0);
        img.write('PNG', (data) => {
            previewBytes = new Uint8Array(data);
        });

        return {
            product,
            width: img.width,
            height: img.height,
            preview: previewBytes.byteLength > 0 ? previewBytes : undefined,
        } satisfies AdapterOutput;
    });
}

async function compressGif(
    mod: MagickModule,
    bytes: Uint8Array,
    p: { lossless: boolean; quality: number },
): Promise<AdapterOutput> {
    // GIF（含动图）必须走集合：optimize 是 -layers optimize（集合级），
    // 集合 quantize 让全部帧共享一套全局调色板，避免逐帧调色板闪烁。
    const images = mod.MagickImageCollection.create(bytes);
    try {
        // 动图（帧数 > 1）固定走无损帧优化：有损量化的全局调色板会污染内容
        // 差异大的帧（颜色偏差比逐帧量化更大），未实测前不放开（见 impl-single-image.md）
        if (images.length > 1 || p.lossless) {
            // -layers optimize 要求帧序列同画布：动画 GIF 常见逐帧局部尺寸，
            // 先 coalesce 展开为全画布再优化（IM 惯例 -coalesce -layers optimize）
            images.coalesce();
            images.optimize();
        } else {
            const q = new mod.QuantizeSettings();
            // quality 0–100 → 调色板颜色数 2–256（100 档 = 原始 256 色上限）
            q.colors = Math.max(2, Math.min(256, Math.round((p.quality / 100) * 256)));
            images.quantize(q);
        }
        let product: Uint8Array = new Uint8Array(0);
        images.write('GIF', (data) => {
            // 同上：wasm 堆视图需拷贝，保证可 transfer
            product = new Uint8Array(data);
        });
        const first = images[0];
        return { product, width: first.width, height: first.height, frames: images.length };
    } finally {
        images.dispose();
    }
}
/** Decode raw TIFF bytes into a PNG bitmap (preview display only). */
export async function tiffPreviewPng(bytes: Uint8Array): Promise<Uint8Array> {
    const mod = await moduleReady();
    return await mod.ImageMagick.read(bytes, 'TIFF', (img) => {
        let out: Uint8Array = new Uint8Array(0);
        img.write('PNG', (d) => {
            out = new Uint8Array(d);
        });
        return out;
    });
}
/**
 * 解码任意 magick 支持格式为 ImageData（相似度计算用）。
 * 经 getPixels toByteArray("RGBA") 直出原始像素，无需 PNG 中转。
 */
export async function decodeToImageData(format: 'gif' | 'tiff', bytes: Uint8Array): Promise<ImageData> {
    const mod = await moduleReady();
    const fmt: MagickFormat = format === 'gif' ? 'GIF' : 'TIFF';
    return await mod.ImageMagick.read(bytes, fmt, (img) => {
        const rgba = img.getPixels((pixels) => pixels.toByteArray(0, 0, img.width, img.height, 'RGBA'));
        if (!rgba) throw new Error('magick pixel export failed');
        // 拷贝为自持 ArrayBuffer 的数组（ImageData 要求 ArrayBuffer 而非 SharedArrayBuffer 视图）
        return new ImageData(new Uint8ClampedArray(rgba), img.width, img.height);
    });
}
