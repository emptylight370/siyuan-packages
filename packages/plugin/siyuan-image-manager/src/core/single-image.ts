// 单张图片压缩用例：定位 → 读取 → 检测 → 压缩 → 校验 → 预览（参数/重新压缩）→ 写回 → 刷新。
// 从 index.ts 抽出：入口类只保留生命周期与菜单注册；阶段二批量模式可复用
// 读取/检测/压缩/校验/写回各步骤（预览 UI 为单张模式独有）。
// 弹窗内调整的参数仅本次生效（单次值）；全局默认值经插件设置面板调整（后续实现）。
import { showMessage, type IProtyle } from 'siyuan';
import { reactive } from 'vue';
import { CompressService, type CompressOutcome } from './compress';
import { detectImage, sniffFormat } from './format';
import { readFileFromCandidates, resolveStoragePath } from './read';
import { paramsFor, type CompressibleFormat, type StoredSettings } from './settings';
import { validateOutput } from './validate';
import { writeWorkspaceFile } from './writeback';
import { formatBytes, showPreviewDialog, type PreviewData } from '@/ui/preview';
type SupportedFormat = CompressibleFormat;

export interface SingleImageContext {
    /** 实时读取持久化设置（设计定稿：预览弹出时读取，读取失败回退默认值） */
    getSettings: () => Promise<StoredSettings>;
    /** 插件 i18n */
    i18n: Record<string, string>;
    /** 共享 Worker 压缩服务（串行队列） */
    compressService: CompressService;
    isMobile: boolean;
}

export async function compressSingleImage(ctx: SingleImageContext, src: string, protyle?: IProtyle): Promise<void> {
    const i18n = ctx.i18n;
    // 设置面板「保存」才落盘；这里实时读取（失败由 loadSettings 回退默认值），
    // 保证设置面板的修改在下次压缩立即生效
    const settings = await ctx.getSettings();
    const resolved = resolveStoragePath(src, protyle?.path?.replace(/.sy$/i, ''));
    if (!resolved) {
        showMessage(i18n.unsupportedPath, 6000, 'error');
        return;
    }

    const read = await readFileFromCandidates(resolved.candidates);
    if (!read) {
        // 加密笔记本资源被内核拒绝（code -3）也会走这里
        showMessage(i18n.readFailed, 6000, 'error');
        return;
    }
    const detect = detectImage(sniffFormat(read.data));
    if (detect.status === 'skipped') {
        showMessage(detect.reason === 'animated' ? i18n.skippedAnimated : i18n.skippedUnsupported, 6000, 'info');
        return;
    }
    const format = detect.format;

    showMessage(i18n.compressing, 6000, 'info');
    // 原始大小在读取后立即保存；原始字节保留一份供「重新压缩」重复使用
    const originalSize = read.data.length;
    const originalBytes = read.data;
    // TIFF raw bytes are not rendered by <img>: decode to a PNG bitmap via the
    // worker for display (write-back stays TIFF).
    const originalBlobBytes =
        format === 'tiff' ? await ctx.compressService.preview('tiff', originalBytes) : originalBytes.slice();
    const originalUrl = URL.createObjectURL(
        new Blob([originalBlobBytes.buffer as ArrayBuffer], {
            type: format === 'tiff' ? 'image/png' : `image/${format}`,
        }),
    );

    // 当前生效产物（重新压缩后更新）
    let current: CompressOutcome;
    try {
        current = await ctx.compressService.compress(format, originalBytes, paramsFor(settings, format));
    } catch (err) {
        URL.revokeObjectURL(originalUrl);
        showMessage(`${i18n.compressFailed}: ${String(err)}`, 6000, 'error');
        return;
    }
    const check = validateOutput(
        current.product,
        { format, width: current.width, height: current.height },
        originalSize,
    );
    // no-gain 也打开预览窗口：让用户看到当前产物并调低参数重试
    // （无收益时应用被拦截，见 onConfirm）；其余校验失败（格式/尺寸异常等）仍直接中止
    let hasGain = check.ok;
    if (!check.ok && check.reason !== 'no-gain') {
        URL.revokeObjectURL(originalUrl);
        showMessage(`${i18n.compressFailed}: ${check.reason}`, 6000, 'error');
        return;
    }
    if (!check.ok) {
        showMessage(i18n.noGain, 6000, 'info');
    }
    // 预览数据（reactive）：参数面板直接编辑 params（仅本次生效），重新压缩后更新产物字段
    const preview = reactive<PreviewData>({
        originalUrl,
        productUrl: URL.createObjectURL(
            new Blob([(current.preview ?? current.product).slice().buffer as ArrayBuffer], {
                type: current.preview ? 'image/png' : `image/${format}`,
            }),
        ),
        originalSize,
        productSize: current.product.length,
        width: current.width,
        height: current.height,
        format,
        animated: (current.frames ?? 1) > 1,
        similarity: current.similarity,
        // no-gain（含负收益，如已优化过的动图）：禁用「应用」，调整参数后
        // 「重新压缩」拿到有收益的产物才会恢复
        applyDisabled: !hasGain,
        params: reactive(structuredClone(paramsFor(settings, format))) as unknown as Record<string, unknown>,
        compressing: false,
        strings: {
            title: i18n.previewTitle,
            confirm: i18n.previewConfirm,
            cancel: i18n.previewCancel,
            before: i18n.previewBefore,
            after: i18n.previewAfter,
            originalSize: i18n.previewOriginalSize,
            newSize: i18n.previewNewSize,
            saved: i18n.previewSaved,
            dimensions: i18n.previewDimensions,
            format: i18n.previewFormat,
            params: i18n.previewParams,
            quality: i18n.paramQuality,
            progressive: i18n.paramProgressive,
            subsampling: i18n.paramSubsampling,
            method: i18n.paramMethod,
            level: i18n.paramLevel,
            lossless: i18n.paramLossless,
            recompress: i18n.paramRecompress,
            vertical: i18n.layoutVertical,
            horizontal: i18n.layoutHorizontal,
            advancedCollapsed: i18n.paramAdvancedCollapsed,
            advancedExpanded: i18n.paramAdvancedExpanded,
            trellis: i18n.paramTrellis,
            trellisLoops: i18n.paramTrellisLoops,
            sharpYuv: i18n.paramSharpYuv,
            nearLossless: i18n.paramNearLossless,
            gifLossless: i18n.paramGifLossless,
            gifQuality: i18n.paramGifQuality,
            gifAnimated: i18n.paramGifAnimated,
            similarity: i18n.previewSimilarity,
            noGain: i18n.noGain,
            tiffLossless: i18n.paramTiffLossless,
            tiffQuality: i18n.paramTiffQuality,
            qualityTip: i18n.paramQualityTip,
            progressiveTip: i18n.paramProgressiveTip,
            subsamplingTip: i18n.paramSubsamplingTip,
            trellisTip: i18n.paramTrellisTip,
            trellisLoopsTip: i18n.paramTrellisLoopsTip,
            levelTip: i18n.paramLevelTip,
            losslessTip: i18n.paramLosslessTip,
            methodTip: i18n.paramMethodTip,
            sharpYuvTip: i18n.paramSharpYuvTip,
            nearLosslessTip: i18n.paramNearLosslessTip,
            avifQualityTip: i18n.paramAvifQualityTip,
        },
    });
    // 弹窗关闭后置位：在途的重新压缩完成时据此丢弃产物（避免为已卸载组件创建 blob URL）
    let dialogClosed = false;
    const confirmed = await showPreviewDialog(preview, {
        mobile: ctx.isMobile,
        onConfirm: () => {
            // 当前产物无收益（重压缩后仍 ≥ 原图）时禁止写回，保持弹窗打开继续调参
            if (!hasGain) {
                showMessage(i18n.noGain, 6000, 'info');
                return false;
            }
            void applyResult(ctx, protyle, read.storagePath, resolved.fileName, current);
            return undefined;
        },
        onRecompress: () => {
            void recompress(ctx, format, originalBytes, originalSize, preview, () => dialogClosed).then((next) => {
                // 重新压缩成功才更新写回目标与收益状态
                if (next) {
                    current = next;
                    hasGain = true;
                }
            });
        },
    });
    dialogClosed = true;
    URL.revokeObjectURL(originalUrl);
    URL.revokeObjectURL(preview.productUrl);
    if (!confirmed) return;
}
/** 以面板中的当前参数重新压缩，就地更新预览数据；返回新产物（校验失败/无收益时保留当前产物并返回 null），供调用方更新写回目标。 */
async function recompress(
    ctx: SingleImageContext,
    format: SupportedFormat,
    originalBytes: Uint8Array,
    originalSize: number,
    pv: PreviewData,
    isStale: () => boolean,
): Promise<CompressOutcome | null> {
    pv.compressing = true;
    // 进度反馈：开始/完成各提示一次，用于确认重新压缩是否真正触发
    showMessage(ctx.i18n.compressing, 6000, 'info');
    try {
        // pv.params 是 Vue reactive Proxy，无法被 postMessage structured clone，
        // 展开为普通对象（字段均为原始值）再传给 Worker
        const params = { ...pv.params } as unknown as Parameters<CompressService['compress']>[2];
        const next = await ctx.compressService.compress(format, originalBytes, params);
        const check = validateOutput(next.product, { format, width: next.width, height: next.height }, originalSize);
        if (!check.ok) {
            // no-gain 用独立文案：用户明确发起了重新压缩，「未进行压缩」的说法与事实不符
            const msg =
                check.reason === 'no-gain' ? ctx.i18n.recompressNoGain : `${ctx.i18n.compressFailed}: ${check.reason}`;
            showMessage(msg, 6000, 'info');
            return null;
        }
        // 弹窗已关闭（取消/确认时压缩仍在进行）：丢弃产物，避免为已卸载组件创建 blob URL
        if (isStale()) return null;
        const newUrl = URL.createObjectURL(
            new Blob([(next.preview ?? next.product).slice().buffer as ArrayBuffer], {
                type: next.preview ? 'image/png' : `image/${format}`,
            }),
        );
        URL.revokeObjectURL(pv.productUrl);
        pv.productUrl = newUrl;
        pv.productSize = next.product.length;
        pv.width = next.width;
        pv.height = next.height;
        pv.animated = (next.frames ?? 1) > 1;
        pv.similarity = next.similarity;
        pv.applyDisabled = false;
        showMessage(`${ctx.i18n.previewNewSize}: ${formatBytes(next.product.length)}`, 4000, 'info');
        return next;
    } catch (err) {
        showMessage(`${ctx.i18n.compressFailed}: ${String(err)}`, 6000, 'error');
        return null;
    } finally {
        pv.compressing = false;
    }
}

/** 应用预览结果：写回实际命中路径 → 刷新编辑器（protyle 缺省 = 非编辑器上下文调用，如管理面板）。 */
async function applyResult(
    ctx: SingleImageContext,
    protyle: IProtyle | undefined,
    storagePath: string,
    fileName: string,
    current: CompressOutcome,
): Promise<void> {
    const write = await writeWorkspaceFile(storagePath, fileName, current.product);
    if (!write.ok) {
        showMessage(`${ctx.i18n.writeFailed}: ${write.reason}`, 6000, 'error');
        return;
    }
    protyle?.getInstance().reload(true);
    showMessage(ctx.i18n.compressDone, 4000, 'info');
}
