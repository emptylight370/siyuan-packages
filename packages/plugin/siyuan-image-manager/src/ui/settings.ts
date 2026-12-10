// 设置面板编排：openSetting 入口 → 实时 loadSettings → SySettingPanel 面板挂载。
// 生命周期（设计定稿，参照 siyuan-ignoreeditor 的 SettingPage 先例）：
// - 每次 openSetting() 新建容器 div + createApp 挂载，关闭（onClose）时 unmount
//   并移除容器——面板内存态随关闭天然丢弃，无「取消还原」问题；
// - 仅面板内「保存」按钮写入（saveSettings），其余时刻只读；
// - 「恢复默认值」由面板内部把 reactive 副本重置为 DEFAULT_PARAMS，不落盘。
import { showMessage } from 'siyuan';
import { createApp, reactive } from 'vue';

import { loadSettings, saveSettings, SETTINGS_SCHEMA_VERSION, type FormatParams } from '../core/settings';
import SettingsPanel from './SettingsPanel.vue';

export interface SettingsStrings {
    title: string;
    save: string;
    restore: string;
    advanced: string;
    quality: string;
    progressive: string;
    subsampling: string;
    method: string;
    level: string;
    lossless: string;
    trellis: string;
    trellisLoops: string;
    sharpYuv: string;
    nearLossless: string;
    gifLossless: string;
    gifQuality: string;
    gifNote: string;
    tiffAllowLossy: string;
    tiffWarning: string;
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
}

export interface SettingsPluginHost {
    loadData: (storageName: string) => Promise<any>;
    saveData: (storageName: string, content: any) => Promise<any>;
}

export function openSettings(host: SettingsPluginHost, i18n: Record<string, string>, isMobile: boolean): void {
    const div = document.createElement('div');
    div.id = 'sim-settings-mount';
    const strings: SettingsStrings = {
        title: i18n.settingTitle,
        save: i18n.settingSave,
        restore: i18n.settingRestore,
        advanced: i18n.paramAdvancedCollapsed,
        quality: i18n.paramQuality,
        progressive: i18n.paramProgressive,
        subsampling: i18n.paramSubsampling,
        method: i18n.paramMethod,
        level: i18n.paramLevel,
        lossless: i18n.paramLossless,
        trellis: i18n.paramTrellis,
        trellisLoops: i18n.paramTrellisLoops,
        sharpYuv: i18n.paramSharpYuv,
        nearLossless: i18n.paramNearLossless,
        gifLossless: i18n.paramGifLossless,
        gifQuality: i18n.paramGifQuality,
        gifNote: i18n.settingGifNote,
        tiffAllowLossy: i18n.settingTiffAllowLossy,
        tiffWarning: i18n.settingTiffWarning,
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
    };

    void loadSettings(host).then((loaded) => {
        // 面板直接编辑的 reactive 副本；保存时取其纯对象快照落盘
        const params = reactive(structuredClone(loaded.params)) as FormatParams;
        const app = createApp(SettingsPanel, {
            params,
            mobile: isMobile,
            strings,
            onSave: () => {
                // reactive Proxy 经 saveData 序列化前转纯对象（防宿主序列化路径差异）
                const plain = JSON.parse(JSON.stringify(params)) as FormatParams;
                void saveSettings(host, { schemaVersion: SETTINGS_SCHEMA_VERSION, params: plain }).then(() => {
                    showMessage(i18n.settingSaved, 4000, 'info');
                });
            },
            onClose: () => {
                app.unmount();
                div.remove();
            },
        });
        app.mount(div);
        document.body.appendChild(div);
    });
}
