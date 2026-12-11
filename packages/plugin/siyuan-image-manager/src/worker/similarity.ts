// 压缩前后像素相似度指标：SSIM（主）+ PSNR（辅）。
// 纯 JS 自实现，零依赖：两张 ImageData 先降采样到统一网格（长边 ≤ MAX_SIDE，
// 大图计算量从百毫秒级压到十毫秒级），8×8 窗口逐通道（RGB）计算后平均。
// 语义约束：
// - 仅对有损压缩路径调用（无损档像素恒等，指标无信息量）；
// - alpha < 128 的像素不参与统计（透明区无画质语义）；
// - SSIM 比较核心计划复用为将来查重「候选对确认层」（design.md 查重漏斗）。

export interface Similarity {
    /** 结构相似性 0–1（1 = 像素级一致） */
    ssim: number;
    /** 峰值信噪比 dB；像素级一致时为 Infinity */
    psnr: number;
}

const MAX_SIDE = 1024;
const WINDOW = 8;
// Wang et al. 标准常数（动态范围 255）
const C1 = 6.5025;
const C2 = 58.5225;
/** 单窗口内有效（不透明）像素少于该值则跳过窗口 */
const MIN_VALID_PIXELS = 32;

export function computeSimilarity(a: ImageData, b: ImageData): Similarity {
    const width = Math.min(a.width, b.width);
    const height = Math.min(a.height, b.height);
    if (width <= 0 || height <= 0) return { ssim: 0, psnr: 0 };

    const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
    const targetW = Math.max(1, Math.floor(width * scale));
    const targetH = Math.max(1, Math.floor(height * scale));
    const da = resampleNearest(a, width, height, targetW, targetH);
    const db = resampleNearest(b, width, height, targetW, targetH);

    const windowsX = Math.floor(targetW / WINDOW);
    const windowsY = Math.floor(targetH / WINDOW);
    if (windowsX <= 0 || windowsY <= 0) return { ssim: 1, psnr: Number.POSITIVE_INFINITY };

    let ssimSum = 0;
    let ssimCount = 0;
    let mseSum = 0;
    let mseCount = 0;
    // 窗口内统计（RGB 三通道共享同一有效像素集）
    const sumA = [0, 0, 0];
    const sumB = [0, 0, 0];
    const sumASq = [0, 0, 0];
    const sumBSq = [0, 0, 0];
    const sumAB = [0, 0, 0];

    for (let wy = 0; wy < windowsY; wy++) {
        for (let wx = 0; wx < windowsX; wx++) {
            const x0 = wx * WINDOW;
            const y0 = wy * WINDOW;
            let valid = 0;
            let sqDiff = 0;
            sumA[0] = sumA[1] = sumA[2] = 0;
            sumB[0] = sumB[1] = sumB[2] = 0;
            sumASq[0] = sumASq[1] = sumASq[2] = 0;
            sumBSq[0] = sumBSq[1] = sumBSq[2] = 0;
            sumAB[0] = sumAB[1] = sumAB[2] = 0;

            for (let y = y0; y < y0 + WINDOW; y++) {
                for (let x = x0; x < x0 + WINDOW; x++) {
                    const i = (y * targetW + x) * 4;
                    if (da[i + 3] < 128 || db[i + 3] < 128) continue;
                    valid++;
                    for (let c = 0; c < 3; c++) {
                        const va = da[i + c];
                        const vb = db[i + c];
                        sumA[c] += va;
                        sumB[c] += vb;
                        sumASq[c] += va * va;
                        sumBSq[c] += vb * vb;
                        sumAB[c] += va * vb;
                        const d = va - vb;
                        sqDiff += d * d;
                    }
                }
            }
            if (valid < MIN_VALID_PIXELS) continue;

            const n = valid;
            let channelSsimSum = 0;
            for (let c = 0; c < 3; c++) {
                const muA = sumA[c] / n;
                const muB = sumB[c] / n;
                const varA = sumASq[c] / n - muA * muA;
                const varB = sumBSq[c] / n - muB * muB;
                const covAB = sumAB[c] / n - muA * muB;
                channelSsimSum +=
                    ((2 * muA * muB + C1) * (2 * covAB + C2)) / ((muA * muA + muB * muB + C1) * (varA + varB + C2));
            }
            ssimSum += channelSsimSum / 3;
            ssimCount++;
            mseSum += sqDiff / (n * 3);
            mseCount++;
        }
    }

    if (ssimCount === 0 || mseCount === 0) return { ssim: 1, psnr: Number.POSITIVE_INFINITY };
    const mse = mseSum / mseCount;
    const psnr = mse <= 0 ? Number.POSITIVE_INFINITY : 10 * Math.log10((255 * 255) / mse);
    return { ssim: ssimSum / ssimCount, psnr };
}

/** 最近邻降采样到 targetW×targetH（源尺寸大于目标时按 floor 映射取样）。 */
function resampleNearest(
    src: ImageData,
    srcW: number,
    srcH: number,
    targetW: number,
    targetH: number,
): Uint8ClampedArray {
    if (srcW === targetW && srcH === targetH) return src.data;
    const out = new Uint8ClampedArray(targetW * targetH * 4);
    const xRatio = srcW / targetW;
    const yRatio = srcH / targetH;
    for (let y = 0; y < targetH; y++) {
        const sy = Math.min(srcH - 1, Math.floor(y * yRatio));
        for (let x = 0; x < targetW; x++) {
            const sx = Math.min(srcW - 1, Math.floor(x * xRatio));
            const si = (sy * srcW + sx) * 4;
            const di = (y * targetW + x) * 4;
            out[di] = src.data[si];
            out[di + 1] = src.data[si + 1];
            out[di + 2] = src.data[si + 2];
            out[di + 3] = src.data[si + 3];
        }
    }
    return out;
}
