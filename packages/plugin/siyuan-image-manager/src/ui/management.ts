// 管理面板编排：双入口（顶栏 addTopBar = 工作空间范围 / open-menu-doctree = 当前文档范围）
// 共用同一面板（management.md §2）。生命周期同 settings.ts 先例：每次打开新建容器 +
// createApp 挂载，关闭即 unmount 移除；扫描结果为打开时快照。
import { createApp } from 'vue';

import { type CompressService } from '../core/compress';
import { type StoredSettings } from '../core/settings';
import { compressSingleImage } from '../core/single-image';
import { scanDocAssets, scanWorkspaceAssets, type ScannedAsset } from '../management/scan';
import ManagementPanel from './ManagementPanel.vue';

export interface ManagementStrings {
    title: string;
    scopeWorkspace: string;
    scopeDocument: string;
    tabAssets: string;
    scanning: string;
    scanDone: string;
    scanFailed: string;
    docTruncated: string;
    empty: string;
    colPath: string;
    colRefs: string;
    colStatus: string;
    statusReferenced: string;
    statusUnused: string;
    statusMissing: string;
    compressSelected: string;
    missingBadge: string;
    tabComingSoon: string;
    tabOrganize: string;
    tabDedupe: string;
}

export type ManagementScope = 'workspace' | 'document';

export function openManagementPanel(options: {
    getSettings: () => Promise<StoredSettings>;
    i18n: Record<string, string>;
    isMobile: boolean;
    compressService: CompressService;
    scope: ManagementScope;
    docId?: string;
}): void {
    const { getSettings, i18n, isMobile, compressService, scope, docId } = options;
    const div = document.createElement('div');
    div.id = 'sim-management-mount';

    const strings: ManagementStrings = {
        title: i18n.menuRoot,
        scopeWorkspace: i18n.mgmtScopeWorkspace,
        scopeDocument: i18n.mgmtScopeDocument,
        tabAssets: i18n.mgmtTabAssets,
        scanning: i18n.mgmtScanning,
        scanDone: i18n.mgmtScanDone,
        scanFailed: i18n.mgmtScanFailed,
        docTruncated: i18n.mgmtDocTruncated,
        empty: i18n.mgmtEmpty,
        colPath: i18n.mgmtColPath,
        colRefs: i18n.mgmtColRefs,
        colStatus: i18n.mgmtColStatus,
        statusReferenced: i18n.mgmtStatusReferenced,
        statusUnused: i18n.mgmtStatusUnused,
        statusMissing: i18n.mgmtStatusMissing,
        compressSelected: i18n.mgmtCompressSelected,
        missingBadge: i18n.mgmtMissingBadge,
        tabComingSoon: i18n.mgmtTabComingSoon,
        tabOrganize: i18n.mgmtTabOrganize,
        tabDedupe: i18n.mgmtTabDedupe,
    };

    const app = createApp(ManagementPanel, {
        scope,
        docId,
        mobile: isMobile,
        strings,
        scan: () =>
            scope === 'workspace'
                ? scanWorkspaceAssets()
                : scanDocAssets(docId ?? '').then((r) => ({ ...r, docTruncated: false })),
        onCompress: (asset: ScannedAsset) => {
            // 复用单张压缩全链路：原始 dest（含 ?box= 推断读取候选）优先，回退归一路径；
            // 非编辑器上下文（protyle 缺省）：写回后无 reloadProtyle 需求
            const src = asset.dests[0] ?? `/${asset.path}`;
            void compressSingleImage({ getSettings, i18n, compressService, isMobile }, src, undefined);
        },
        onClose: () => {
            app.unmount();
            div.remove();
        },
    });
    app.mount(div);
    document.body.appendChild(div);
}
