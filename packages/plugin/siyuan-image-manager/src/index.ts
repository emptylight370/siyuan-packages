import { getFrontend, showMessage, type IProtyle } from 'siyuan';
import { Plugin } from 'siyuan';
import Meta from '@/../meta.json';
import { CompressService } from '@/core/compress';
import { loadSettings, type StoredSettings } from '@/core/settings';
import { compressSingleImage } from '@/core/single-image';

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

    private settings: StoredSettings | null = null;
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

        this.settings = await loadSettings(this);

        // 引用稳定的事件处理（仓库约定：预绑定箭头函数属性）
        this.eventBus.on('open-menu-image', this.onOpenMenuImage);
    }

    onunload() {
        this.eventBus.off('open-menu-image', this.onOpenMenuImage);
        this.compressService?.terminate();
        this.compressService = null;
    }

    openSetting() {
        // TODO(阶段二)：实现设置面板（全局默认压缩参数）；当前无 UI，占位避免设置入口报错
        showMessage(this.i18n.settingNotReady, 4000, 'info');
    }

    private readonly onOpenMenuImage = (event: { detail: ImageMenuDetail }) => {
        const { detail } = event;
        const img = detail.element.querySelector('img');
        if (!img) return;
        const src = img.getAttribute('data-src') ?? img.getAttribute('src') ?? '';
        if (!src) return;
        // 统一入口：本插件的所有图片操作收纳在「图片管理」子菜单下，
        // 后续的整理/查重/批量等功能追加为同级子入口
        detail.menu.addItem({
            id: 'siyuan-image-manager-root',
            iconHTML: '',
            label: this.i18n.menuRoot,
            submenu: [
                {
                    id: 'siyuan-image-manager-compress',
                    iconHTML: '',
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
                settings: this.settings ?? (await loadSettings(this)),
                i18n: this.i18n,
                compressService: this.ensureService(),
                isMobile: this.isMobile,
            },
            src,
            protyle,
        );
    }
}
