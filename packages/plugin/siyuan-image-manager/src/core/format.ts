// 格式检测：扩展名归一 + magic bytes 全量嗅探。
// 依据：内核上传/导入不转换格式、用户改名可致扩展名失真（impl-single-image.md 结论 C），
// 因此不能只信扩展名，统一以嗅探结果为准，扩展名仅作兜底提示。
// MVP（阶段一）支持：jpeg / png / webp / avif；gif / tiff 由 magick-wasm 适配器在阶段二接入。

export type ImageFormat = 'jpeg' | 'png' | 'webp' | 'avif' | 'gif' | 'tiff';

/** MVP（阶段一）可直接压缩的格式（gif/tiff 阶段二经 magick 适配器扩展） */
export type CompressibleFormat = 'jpeg' | 'png' | 'webp' | 'avif';

export type SniffedFormat = ImageFormat | 'heif' | 'bmp' | 'ico' | 'cur' | 'svg' | 'unknown';

export interface SniffResult {
    format: SniffedFormat;
    /** 多帧动画（APNG / 动画 WebP / 动画 GIF / 动画 AVIF） */
    animated: boolean;
}

export type DetectStatus =
    | { status: 'supported'; format: CompressibleFormat }
    /** 阶段二格式：检测成功但压缩器尚未接入 */
    | { status: 'phase2'; format: Exclude<ImageFormat, CompressibleFormat> }
    | { status: 'skipped'; reason: string };

// JPEG 变体扩展名归一（.jpg/.jpe/.jpeg/.jfif/.pjp/.pjpeg 同一格式）
export function normalizeExtension(ext: string): string {
    const e = ext.toLowerCase();
    if (['.jpg', '.jpe', '.jpeg', '.jfif', '.pjp', '.pjpeg'].includes(e)) return '.jpeg';
    if (e === '.tif') return '.tiff';
    return e;
}

/** magic bytes 嗅探。输入为原始文件字节。 */
export function sniffFormat(bytes: Uint8Array): SniffResult {
    const u8 = bytes;
    const ascii = (offset: number, len: number): string => {
        let s = '';
        for (let i = offset; i < offset + len && i < u8.length; i++) s += String.fromCharCode(u8[i]);
        return s;
    };

    if (u8.length < 12) return { format: 'unknown', animated: false };

    // JPEG: FF D8 FF
    if (u8[0] === 0xff && u8[1] === 0xd8 && u8[2] === 0xff) return { format: 'jpeg', animated: false };

    // PNG: 89 50 4E 47 0D 0A 1A 0A；APNG 在 IDAT 前有 acTL chunk
    if (
        u8[0] === 0x89 &&
        u8[1] === 0x50 &&
        u8[2] === 0x4e &&
        u8[3] === 0x47 &&
        u8[4] === 0x0d &&
        u8[5] === 0x0a &&
        u8[6] === 0x1a &&
        u8[7] === 0x0a
    ) {
        // acTL 必须位于首个 IDAT 之前（APNG 规范），扫描头部窗口足够
        return { format: 'png', animated: containsAscii(u8, 8, Math.min(u8.length, 4096), 'acTL') };
    }

    // GIF: GIF87a / GIF89a
    if (ascii(0, 4) === 'GIF8') return { format: 'gif', animated: countGifFrames(u8) > 1 };

    // WebP: RIFF....WEBP；动画由 ANIM chunk 标记
    if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') {
        return { format: 'webp', animated: containsAscii(u8, 12, Math.min(u8.length, 4096), 'ANIM') };
    }

    // ISO-BMFF 家族（AVIF / HEIF / MOV）：第 4-7 字节为 'ftyp'
    if (ascii(4, 4) === 'ftyp') {
        const brand = ascii(8, 4);
        const compatible = ascii(8, 24); // major brand + 次级品牌粗扫
        if (brand === 'avis' || compatible.includes('avis')) {
            return { format: 'avif', animated: true };
        }
        if (brand === 'avif' || compatible.includes('avif')) return { format: 'avif', animated: false };
        if (['heic', 'heix', 'msf1', 'mif1', 'hevc', 'hevx'].some((b) => compatible.includes(b))) {
            return { format: 'heif', animated: false };
        }
        if (brand === 'qt  ' || compatible.includes('isom')) return { format: 'unknown', animated: false };
        return { format: 'unknown', animated: false };
    }

    // TIFF: II*\0 / MM\0*
    if ((u8[0] === 0x49 && u8[1] === 0x49 && u8[2] === 0x2a) || (u8[0] === 0x4d && u8[1] === 0x4d && u8[2] === 0x00)) {
        return { format: 'tiff', animated: false };
    }

    // BMP / ICO / CUR
    if (ascii(0, 2) === 'BM') return { format: 'bmp', animated: false };
    if (u8[0] === 0x00 && u8[1] === 0x00 && u8[2] === 0x01 && u8[3] === 0x00) return { format: 'ico', animated: false };
    if (u8[0] === 0x00 && u8[1] === 0x00 && u8[2] === 0x02 && u8[3] === 0x00) return { format: 'cur', animated: false };

    // SVG：文本探测（<?xml 或 <svg 开头）
    const head = ascii(0, 256).trimStart().toLowerCase();
    if (head.startsWith('<?xml') || head.startsWith('<svg')) return { format: 'svg', animated: false };

    return { format: 'unknown', animated: false };
}

/** 检测结果映射到处理状态（对应 design.md §3.2 矩阵的 MVP 子集）。 */
export function detectImage(result: SniffResult): DetectStatus {
    if (result.format === 'unknown') return { status: 'skipped', reason: 'unknown-format' };
    if (result.animated) return { status: 'skipped', reason: 'animated' };
    switch (result.format) {
        case 'jpeg':
        case 'png':
        case 'webp':
        case 'avif':
            return { status: 'supported', format: result.format };
        case 'gif':
        case 'tiff':
            return { status: 'phase2', format: result.format };
        default:
            return { status: 'skipped', reason: `unsupported-${result.format}` };
    }
}

function containsAscii(u8: Uint8Array, offset: number, end: number, needle: string): boolean {
    const n = needle.length;
    outer: for (let i = offset; i <= end - n; i++) {
        for (let j = 0; j < n; j++) {
            if (u8[i + j] !== needle.charCodeAt(j)) continue outer;
        }
        return true;
    }
    return false;
}

/** 解析 GIF 块结构统计图像描述符（0x2C）数量，>1 即动画。 */
function countGifFrames(u8: Uint8Array): number {
    let pos = 13; // 跳过头部（6 字节标识 + 7 字节逻辑屏幕描述符）
    let frames = 0;
    // 全局色表
    if (u8[10] & 0x80) {
        const size = 3 * 2 ** ((u8[10] & 0x07) + 1);
        pos += size;
    }
    while (pos < u8.length && frames < 8) {
        const b = u8[pos];
        if (b === 0x3b) break; // trailer
        if (b === 0x21) {
            // 扩展块：label + 子块序列
            pos += 2;
            while (pos < u8.length && u8[pos] !== 0x00) pos += u8[pos] + 1;
            pos += 1;
        } else if (b === 0x2c) {
            // 图像描述符
            frames++;
            pos += 9; // descriptor
            if (u8[pos - 1] & 0x80) pos += 3 * 2 ** ((u8[pos - 1] & 0x07) + 1); // 局部色表
            pos += 1; // LZW 最小码长
            while (pos < u8.length && u8[pos] !== 0x00) pos += u8[pos] + 1;
            pos += 1;
        } else {
            return frames > 0 ? frames : 1; // 未知块，保守停止
        }
    }
    return frames;
}
