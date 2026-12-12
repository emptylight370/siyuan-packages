// 预览对话框：思源 Dialog 承载 Vue 组件（产物对比图 + 参数面板 + 信息栏）。
// 数据契约：调用方构造 **reactive** 的 PreviewData（含当前参数与 compressing 状态），
// 本模块向其注入 onConfirm / onCancel / onRecompress 事件处理；「重新压缩」由调用方
// 重跑 Worker 并直接改写 PreviewData 字段（reactive，面板即时更新）。
// 确认 → resolve(true)（调用方执行写回）；放弃 → resolve(false)。

import { Dialog } from 'siyuan';
import { createApp, h } from 'vue';

import PreviewDialog from './PreviewDialog.vue';

export interface PreviewStrings {
    title: string;
    confirm: string;
    cancel: string;
    before: string;
    after: string;
    originalSize: string;
    newSize: string;
    saved: string;
    dimensions: string;
    format: string;
    params: string;
    quality: string;
    progressive: string;
    subsampling: string;
    method: string;
    level: string;
    lossless: string;
    recompress: string;
    vertical: string;
    horizontal: string;
    advancedCollapsed: string;
    advancedExpanded: string;
    trellis: string;
    trellisLoops: string;
    sharpYuv: string;
    nearLossless: string;
    gifLossless: string;
    gifQuality: string;
    tiffLossless: string;
    tiffQuality: string;
    qualityTip: string;
    progressiveTip: string;
    subsamplingTip: string;
    trellisTip: string;
    trellisLoopsTip: string;
    levelTip: string;
    losslessTip: string;
    methodTip: string;
    sharpYuvTip: string;
    nearLosslessTip: string;
    avifQualityTip: string;
    gifAnimated: string;
    similarity: string;
    noGain: string;
}

export type PreviewData = {
    originalUrl: string;
    productUrl: string;
    originalSize: number;
    productSize: number;
    width: number;
    height: number;
    /** 机器可读格式（jpeg/png/webp/avif），决定参数面板形态 */
    format: string;
    /** 动图（GIF 帧数>1，固定无损优化）：参数面板隐藏有损选项 */
    animated: boolean;
    /** 压缩前后相似度（仅有损路径计算；无损档为 undefined） */
    similarity?: { ssim: number; psnr: number };
    /** 当前压缩参数（reactive，参数面板可编辑） */
    params: Record<string, unknown>;
    /** 重新压缩进行中（按钮禁用态） */
    compressing: boolean;
    /** 当前产物无收益（no-gain）：「应用」按钮禁用 */
    applyDisabled: boolean;
    strings: PreviewStrings;
    // 事件处理由 showPreviewDialog 注入，调用方无需填写
    onConfirm?: () => boolean | void;
    onCancel?: () => void;
    onRecompress?: () => void;
};

export interface PreviewDialogOptions {
    /** 移动端：92vw/92vh 替代桌面 720px/80vh */
    mobile?: boolean;
    /** 点击「应用」：调用方执行写回（错误自行提示），随后弹窗关闭；返回 false 可否决关闭（如当前产物无收益、不允许写回） */
    onConfirm?: () => boolean | void;
    /** 点击「重新压缩」：调用方以当前参数重跑压缩并更新 PreviewData */
    onRecompress?: () => void;
}

export function formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

export function showPreviewDialog(data: PreviewData, options?: PreviewDialogOptions): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
        let settled = false;
        const settle = (confirmed: boolean) => {
            if (settled) return;
            settled = true;
            app.unmount();
            dialog.destroy();
            resolve(confirmed);
        };

        const dialog = new Dialog({
            title: data.strings.title,
            content: '<div class="sim-preview-mount"></div>',
            width: options?.mobile ? '92vw' : '720px',
            height: options?.mobile ? '92vh' : '80vh',
        });

        // 思源 Dialog 的 height 选项设置在 .b3-dialog__container 上；container/content 默认
        // 不保证是 flex 布局，content 高度为内容自然高度，无法建立 height:100% 链路
        // （表现为弹窗被内容撑高、内部组件收缩）。这里显式把 container → content → mount
        // 全链改为 flex column，使 PreviewDialog 内部的滚动容器与固定底栏生效。
        const container = dialog.element.querySelector('.b3-dialog__container') as HTMLElement | null;
        if (container) {
            container.style.display = 'flex';
            container.style.flexDirection = 'column';
            // 显式固定高度：部分思源版本不会把 Dialog height 选项落到 container，
            // 导致弹窗被内容撑高、图片被压缩进可视区
            container.style.height = options?.mobile ? '92vh' : '80vh';
            container.style.maxHeight = options?.mobile ? '92vh' : '80vh';
        }
        const content = dialog.element.querySelector('.b3-dialog__content') as HTMLElement | null;
        if (content) {
            content.style.flex = '1';
            content.style.minHeight = '0';
            content.style.overflow = 'hidden';
            content.style.display = 'flex';
            content.style.flexDirection = 'column';
        }
        const mount = dialog.element.querySelector('.sim-preview-mount') as HTMLElement | null;
        if (!mount) {
            dialog.destroy();
            resolve(false);
            return;
        }
        mount.style.flex = '1';
        mount.style.minHeight = '0';
        mount.style.display = 'flex';
        mount.style.flexDirection = 'column';
        mount.style.overflow = 'hidden';

        // 注入事件处理（reactive 数据上直接挂函数，作为组件的 onXxx 事件监听）
        data.onConfirm = () => {
            // 调用方可通过返回 false 否决关闭（如当前产物无收益、不允许写回）
            const ok = options?.onConfirm?.();
            if (ok === false) return;
            settle(true);
        };
        data.onCancel = () => settle(false);
        data.onRecompress = () => {
            void options?.onRecompress?.();
        };

        // 根组件 props 在挂载时被快照（Vue 不追踪 rootProps 的后续修改），直接传 data 会让
        // 重新压缩的字段更新无法反映到弹窗；改用渲染函数每次展开 reactive 数据
        const app = createApp({
            setup() {
                return () => h(PreviewDialog, { ...data } as Record<string, unknown>);
            },
        });
        app.mount(mount);
    });
}
