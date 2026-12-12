// 预览弹窗图片放大查看：复用思源内核伺服的 viewerjs 1.14.0（内核内置查看器同款）。
// 内核事实（核对见 impl-single-image.md「预览图放大查看」）：
// - 脚本懒加载 /stage/protyle/js/viewerjs/viewer.js（内核 addScript 同款，按 id 缓存；
//   query 与内核字面量一致以共享 HTTP 缓存与脚本实例；静态伺服忽略 query，内核升级
//   版本号不影响加载）——零 npm 依赖、零 CSS 工作（viewer 样式已编译进宿主全局样式）
// - viewerjs 是 UMD，脚本加载后挂 window.Viewer
// - 层级：ready 回调里抬高 window.siyuan.zIndex（内置 image.ts 同款），否则查看器
//   可能被思源 Dialog 压住
// - 触发方式：仅插件自己的 UI（预览弹窗图片）调用；不要在编辑器内加单击监听
//   （会与内核 dblclick 查看行为冲突）
import { getFrontend } from 'siyuan';

const VIEWER_SCRIPT_URL = '/stage/protyle/js/viewerjs/viewer.js?v=1.14.0';
// ?v= 是纯缓存指纹（静态伺服忽略 query，无版本语义）：与内置字面量一致可共享
// HTTP 缓存（内置查看器加载过则插件零下载）；跨内核版本升级参数依旧无害。
// 硬性要求：走内核本地路径，不引外部 CDN（离线/移动端不可达）。

/** 取 UMD 挂载的构造器：桌面主窗口 nodeIntegration:true 下 UMD 可能挂 module.exports 而非 window，两者都兜底 */
function getViewerCtor(): ViewerConstructor | undefined {
    const w = window as unknown as {
        Viewer?: ViewerConstructor;
        module?: { exports?: { Viewer?: ViewerConstructor } };
    };
    return w.Viewer ?? w.module?.exports?.Viewer;
}

interface ViewerInstance {
    show(): void;
    destroy(): void;
    /** viewerjs 实例的查看器容器元素（设置层级用） */
    viewer: { style: { zIndex: string } };
}
type ViewerConstructor = new (
    element: HTMLElement,
    options: {
        initialViewIndex?: number;
        button?: boolean;
        transition?: boolean;
        className?: string;
        navigation?: boolean;
        ready?: () => void;
        hidden?: () => void;
    },
) => ViewerInstance;

let viewerPromise: Promise<void> | null = null;

/** 懒加载内核 viewerjs 脚本（promise 缓存；构造器已存在则跳过注入；失败时清空缓存允许重试）。 */
function loadViewerScript(): Promise<void> {
    viewerPromise ??= new Promise((resolve, reject) => {
        if (getViewerCtor()) {
            resolve();
            return;
        }
        const script = document.createElement('script');
        script.src = VIEWER_SCRIPT_URL;
        script.onload = () => resolve();
        script.onerror = () => {
            viewerPromise = null;
            reject(new Error('load viewerjs script failed: ' + VIEWER_SCRIPT_URL));
        };
        document.head.append(script);
    });
    return viewerPromise;
}

/**
 * 用内核 viewerjs 打开图片查看器。
 * @param srcList 图片 URL 列表（blob URL 或 asset URL 均可），查看器内可左右切换
 * @param initialIndex 初始显示的图片下标
 */
export async function openImageViewer(srcList: string[], initialIndex: number): Promise<void> {
    await loadViewerScript();
    const Viewer = getViewerCtor();
    if (!Viewer) throw new Error('viewerjs global (window.Viewer) missing after script load');

    const ul = document.createElement('ul');
    ul.style.display = 'none';
    // srcList 由本插件生成的 blob URL / asset 路径组成，非用户任意输入
    ul.innerHTML = srcList.map((src) => `<li><img src="${src}"></li>`).join('');
    document.body.append(ul);

    let viewer: ViewerInstance | null = null;
    viewer = new Viewer(ul, {
        initialViewIndex: Math.max(0, Math.min(initialIndex, srcList.length - 1)),
        button: false, // 与内核内置一致
        transition: false,
        // 移动端与内置表现一致（image.ts 同款）；平台值与 index.ts 口径一致
        ...(getFrontend() === 'mobile' || getFrontend() === 'browser-mobile'
            ? { className: 'viewer-container--mobile', navigation: false }
            : {}),
        ready: () => {
            // 层级：抬高内核 zIndex 计数并赋给查看器容器，防被 Dialog 压住
            const z = (window as unknown as { siyuan?: { zIndex?: number } }).siyuan;
            if (z?.zIndex !== undefined && viewer) {
                z.zIndex = Math.max(z.zIndex + 1, 1000);
                viewer.viewer.style.zIndex = String(z.zIndex);
            }
        },
        hidden: () => {
            viewer?.destroy();
            ul.remove();
        },
    });
    viewer.show();
}
