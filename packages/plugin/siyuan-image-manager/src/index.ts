import { getFrontend, type IProtyle } from 'siyuan';
import { Plugin } from 'siyuan';
import Meta from '@/../meta.json';
import { CompressService } from '@/core/compress';
import { loadSettings } from '@/core/settings';
import { compressSingleImage } from '@/core/single-image';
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
    }

    onunload() {
        this.eventBus.off('open-menu-image', this.onOpenMenuImage);
        this.compressService?.terminate();
        this.compressService = null;
    }

    openSetting() {
        // 设置面板（SySettingPanel）：打开时实时读取，仅面板内「保存」落盘
        openSettings(this, this.i18n, this.isMobile);
    }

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
