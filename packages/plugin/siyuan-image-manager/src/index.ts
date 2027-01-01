import { getFrontend, type IProtyle } from 'siyuan';
import { Plugin } from 'siyuan';
import Meta from '@/../meta.json';
import { CompressService } from '@/core/compress';
import { loadSettings } from '@/core/settings';
import { compressSingleImage } from '@/core/single-image';
import { openManagementPanel, type ManagementScope } from '@/ui/management';
import { openSettings } from '@/ui/settings';

let PluginInfo = {
    version: '',
};
try {
    PluginInfo = Meta;
} catch (err) {
    console.log('Plugin info parse error: ', err);
}
const { version } = PluginInfo;

interface ImageMenuDetail {
    protyle: IProtyle;
    element: HTMLElement;
    menu: {
        addItem: (item: Record<string, unknown>) => void;
    };
}

export default class ImageManager extends Plugin {
    // Run as mobile
    public isMobile!: boolean;
    // Run in browser
    public isBrowser!: boolean;
    // Run as local
    public isLocal!: boolean;
    // Run in Electron
    public isElectron!: boolean;
    // Run in window
    public isInWindow!: boolean;
    public platform!: SyFrontendTypes;
    public readonly version = version;

    private compressService: CompressService | null = null;

    async onload() {
        const frontEnd = getFrontend();
        this.platform = frontEnd as SyFrontendTypes;
        this.isMobile = frontEnd === 'mobile' || frontEnd === 'browser-mobile';
        this.isBrowser = frontEnd.includes('browser');
        this.isLocal = location.href.includes('127.0.0.1') || location.href.includes('localhost');
        this.isInWindow = location.href.includes('window.html');

        try {
            require('@electron/remote').require('@electron/remote/main');
            this.isElectron = true;
        } catch (err) {
            this.isElectron = false;
        }

        // 引用稳定的事件处理（仓库约定：预绑定箭头函数属性）
        this.eventBus.on('open-menu-image', this.onOpenMenuImage);
        this.eventBus.on('open-menu-doctree', this.onOpenMenuDoctree);
        this.eventBus.on('click-editortitleicon', this.onClickEditortitleicon);

        // 顶栏入口（工作空间全局范围，management.md §2）：移动端自动降级为主菜单分组项
        this.addTopBar({
            id: 'siyuan-image-manager-topbar',
            icon: 'iconImage',
            title: this.i18n.menuRoot,
            callback: () => this.openManagement('workspace', undefined),
        });
    }

    onunload() {
        this.eventBus.off('open-menu-image', this.onOpenMenuImage);
        this.eventBus.off('open-menu-doctree', this.onOpenMenuDoctree);
        this.eventBus.off('click-editortitleicon', this.onClickEditortitleicon);
        this.compressService?.terminate();
        this.compressService = null;
    }

    openSetting() {
        // 设置面板（SySettingPanel）：打开时实时读取，仅面板内「保存」落盘
        openSettings(this, this.i18n, this.isMobile);
    }

    /** 文档块标（标题区文档图标）菜单：提供当前文档的图片管理入口。
     * 事件链路（内核 Title.ts:224/227 → openTitleMenu → documentMenu.ts:362）：openTitleMenu 委托
     * openDocumentMenu 组装文档菜单，后者 emitOpenMenu("click-editortitleicon", {protyle, data: docInfo})；
     * menu 由 emitOpenMenu 注入，插件项呈现在菜单底部（时间只读项之前）。 */
    private readonly onClickEditortitleicon = (event: {
        detail: {
            protyle: IProtyle;
            data?: { id?: string };
            menu?: { addItem: (item: Record<string, unknown>) => void };
        };
    }) => {
        const { protyle, menu } = event.detail;
        if (protyle.disabled === true) return;
        const docId =
            event.detail.data?.id ?? protyle.options?.rootId ?? protyle.path?.replace(/\.sy$/i, '').split('/').pop();
        if (!docId) return;
        menu?.addItem({
            id: 'siyuan-image-manager-titleicon',
            icon: 'iconImage',
            label: this.i18n.menuRoot,
            click: () => {
                this.openManagement('document', docId);
            },
        });
    };

    /** 文档树右键菜单：对节点文档提供图片管理入口（范围 = 该文档引用的图片）。
     * 事件 detail 结构（内核 navigation.ts + EventBus.ts emitOpenMenu）：
     * {elements: 选中节点元素数组, type: 'notebooks'|'items'|..., menu: 插件子菜单}——
     * 无 id/ids 字段，文档 ID 取自节点 DOM 的 data-node-id；插件项呈现在菜单底部「插件」子菜单下。 */
    private readonly onOpenMenuDoctree = (event: {
        detail: {
            elements?: HTMLElement[];
            type?: string;
            menu?: { addItem: (item: Record<string, unknown>) => void };
        };
    }) => {
        const docId = event.detail.elements?.[0]?.getAttribute('data-node-id');
        if (!docId) return; // 笔记本头右键（type 'notebooks'）等无文档节点的场景
        event.detail.menu?.addItem({
            id: 'siyuan-image-manager-doctree',
            icon: 'iconImage',
            label: this.i18n.menuRoot,
            click: () => {
                this.openManagement('document', docId);
            },
        });
    };

    private readonly onOpenMenuImage = (event: { detail: ImageMenuDetail }) => {
        const { detail } = event;
        // 编辑器只读（阅读模式 / 全局只读会置 disabled）时不添加菜单：
        // 插件功能本质是写操作，只读编辑器下不提供入口（不影响菜单其它部分）
        const isReadonly = detail.protyle.disabled === true;
        if (isReadonly) return;
        const img = detail.element.querySelector('img');
        if (!img) return;
        const src = img.getAttribute('data-src') ?? img.getAttribute('src') ?? '';
        if (!src) return;
        // 统一入口：本插件的所有图片操作收纳在「图片管理」子菜单下，
        // 后续的整理/查重/批量等功能追加为同级子入口
        detail.menu.addItem({
            id: 'siyuan-image-manager-root',
            icon: 'iconImage',
            label: this.i18n.menuRoot,
            submenu: [
                {
                    id: 'siyuan-image-manager-compress',
                    icon: 'iconContract',
                    label: this.i18n.compressImage,
                    click: () => {
                        void this.onCompressClick(src, detail.protyle);
                    },
                },
            ],
        });
    };

    /** 打开管理面板（management.md §2 双入口共用）：workspace（顶栏）/ document（文档菜单）。 */
    private openManagement(scope: ManagementScope, docId: string | undefined): void {
        openManagementPanel({
            getSettings: () => loadSettings(this),
            i18n: this.i18n,
            isMobile: this.isMobile,
            compressService: this.ensureService(),
            scope,
            docId,
        });
    }

    private ensureService(): CompressService {
        this.compressService ??= new CompressService(this.name);
        return this.compressService;
    }

    /** 组装上下文，调用单张压缩用例（single-image.ts）。 */
    private async onCompressClick(src: string, protyle: IProtyle): Promise<void> {
        await compressSingleImage(
            {
                // 实时读取（loadSettings 失败回退默认值），设置面板保存后下次压缩即生效
                getSettings: () => loadSettings(this),
                i18n: this.i18n,
                compressService: this.ensureService(),
                isMobile: this.isMobile,
            },
            src,
            protyle,
        );
    }
}
