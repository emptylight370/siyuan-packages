// 参数模型：每格式默认参数 + saveData/loadData 持久化（带 schemaVersion）。
// 参数口径与压缩器一致（jpeg/webp/avif quality 均 0–100），预览面板的参数编辑
// 直接读写 settings.params 对应项，「应用」时持久化。
// TODO(确认项 G)：encode options 字段名已按 node_modules 实测版本核对（见适配器头注释）。

export type { CompressibleFormat } from './format';

import type { CompressibleFormat } from './format';

export const SETTINGS_SCHEMA_VERSION = 1;

/**
 * 主存储槽名：SDK 1.3.0 起 loadData/saveData 必填 storageName；
 * 思源按 storageName 原文落盘（不追加扩展名）到 data/storage/<插件名>/ 下，
 * 传入带 .json 后缀的完整文件名，落盘即 config.json
 */
export const SETTINGS_STORAGE_KEY = 'config.json';

export interface JpegParams {
    /** 0–100（mozjpeg 口径） */
    quality: number;
    progressive: boolean;
    /** 'auto' | '444' | '420' | '411'（422 无法表达，见适配器注释） */
    chromaSubsampling: string;
    /** Trellis 多轮量化（率失真优化，同质量省 3~5%，编码变慢） */
    trellisMultipass: boolean;
    /** Trellis 迭代轮数 1–5 */
    trellisLoops: number;
}

export interface PngParams {
    /** oxipng 优化级别 1–6 */
    level: number;
}

export interface WebpParams {
    /** 无损模式（libwebp lossless=1，此时 quality 不参与编码） */
    lossless: boolean;
    /** 0–100（libwebp 口径） */
    quality: number;
    /** 编码力度 0–6 */
    method: number;
    /** 锐利 YUV 转换：高对比彩色边缘更干净，同体积画质更好 */
    useSharpYuv: boolean;
    /** 近无损强度 0–100（0=关闭，仅无损模式生效） */
    nearLossless: number;
}

export interface AvifParams {
    /** 0–100（libavif 口径） */
    quality: number;
    lossless: boolean;
}

export interface GifParams {
    /** false=有损量化重编码（quality 控制强度），true=无损帧优化（optimize） */
    lossless: boolean;
    /** 0–100（ImageMagick quality 口径，仅有损档生效） */
    quality: number;
}

export interface TiffParams {
    /**
     * 有损档总开关（设置面板）：false（默认）= 压缩一律无损（Deflate），
     * 预览面板不出现有损选项；true = 预览面板可切换 lossless/quality
     */
    allowLossy: boolean;
    /** true=无损重压缩（Deflate，默认）；false=JPEG 压缩写 TIFF（有损） */
    lossless: boolean;
    /** 0–100（仅有损档生效） */
    quality: number;
}

export interface FormatParams {
    jpeg: JpegParams;
    png: PngParams;
    webp: WebpParams;
    avif: AvifParams;
    gif: GifParams;
    tiff: TiffParams;
}

export type CompressParamsOf<F extends CompressibleFormat> = FormatParams[F];

export const DEFAULT_PARAMS: FormatParams = {
    jpeg: { quality: 80, progressive: true, chromaSubsampling: '420', trellisMultipass: false, trellisLoops: 1 },
    png: { level: 2 },
    webp: { lossless: false, quality: 80, method: 4, useSharpYuv: false, nearLossless: 0 },
    avif: { quality: 60, lossless: false },
    gif: { lossless: true, quality: 75 },
    tiff: { allowLossy: false, lossless: true, quality: 75 },
};

export function defaultSettings(): StoredSettings {
    return { schemaVersion: SETTINGS_SCHEMA_VERSION, params: structuredClone(DEFAULT_PARAMS) };
}

export interface StoredSettings {
    schemaVersion: number;
    params: FormatParams;
}

/** 读取持久化设置并与默认值浅合并（缺字段回落默认，schema 不匹配时整体回落）。 */
export async function loadSettings(plugin: {
    loadData: (storageName: string) => Promise<any>;
}): Promise<StoredSettings> {
    const defaults = defaultSettings();
    try {
        const stored = (await plugin.loadData(SETTINGS_STORAGE_KEY)) as Partial<StoredSettings> | null;
        if (!stored || stored.schemaVersion !== SETTINGS_SCHEMA_VERSION || !stored.params) return defaults;
        const params = defaults.params;
        for (const key of Object.keys(params) as (keyof FormatParams)[]) {
            Object.assign(params[key], stored.params?.[key] ?? {});
        }
        return { schemaVersion: SETTINGS_SCHEMA_VERSION, params };
    } catch {
        return defaults;
    }
}

export async function saveSettings(
    plugin: { saveData: (storageName: string, content: any) => Promise<any> },
    settings: StoredSettings,
): Promise<void> {
    await plugin.saveData(SETTINGS_STORAGE_KEY, settings);
}

export function paramsFor(settings: StoredSettings, format: CompressibleFormat): FormatParams[CompressibleFormat] {
    return settings.params[format];
}
