import { Plugin, getFrontend } from 'siyuan';
import type { IEventBusMap } from 'siyuan';
import '@/index.scss';
import Meta from '@/../meta.json';
import { destroy, init, openAddIgnoreDialog } from '@/main';

let PluginInfo = {
    version: '',
};
try {
    PluginInfo = Meta;
} catch (err) {
    console.log('Plugin info parse error: ', err);
}
const { version } = PluginInfo;

export default class IgnoreEditor extends Plugin {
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

    // 支持右键单个文档与单个笔记本；多选（docs/notebooks/items）暂不处理
    private readonly onDocTreeMenu = (event: CustomEvent<IEventBusMap['open-menu-doctree']>) => {
        const { type, items } = event.detail;
        if (type !== 'doc' && type !== 'notebook') return;
        const item = items[0];
        // 内核按 data 目录相对路径匹配规则，因此预填拼接 notebookId 前缀：
        // 文档为 notebookId + 笔记本内路径；笔记本为以 notebookId 命名的目录（结尾 / 为目录语义）
        const preset = type === 'doc' ? `${item.notebookId}${item.path}` : `${item.notebookId}/`;
        event.detail.menu.addItem({
            label: this.i18n.addToIgnore,
            click: () => openAddIgnoreDialog(preset),
        });
    };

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

        // console.log('Plugin loaded, the plugin is ', this);
        console.log('Plugin loaded');

        init(this);
        this.eventBus.on('open-menu-doctree', this.onDocTreeMenu);
    }

    onunload() {
        this.eventBus.off('open-menu-doctree', this.onDocTreeMenu);
        console.log('Plugin unloaded');
        destroy();
    }

    openSetting() {
        window._plugin_ignore_editor.openSetting();
    }
}
