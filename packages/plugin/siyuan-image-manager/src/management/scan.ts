// 资产扫描与引用枚举：图片管理阶段公共底座 A1（management.md §3.1，内核 API 结论 §8.4/§8.5）。
// 实现原则（§5）：优先内核 API——
// - 被引用状态 = 「内核未引用清单」与「文档级资源枚举」互补并集（两清单覆盖全量资产）
// - 缺失资产（有引用但文件缺失）由 getMissingAssets 单独标记
// - 自写 .sy DOM 扫描暂不实现：引用改写走 relinkAsset（内核自行定位），单资产引用明细可用
//   findAssetReferences 按需查询；自写扫描仅在内核 API 不覆盖时补充
// 路径语义对齐内核引用规则（assets.go）：剥 ?# 后缀 + 百分号解码；仅 assets/ 下的资源纳入。
// 加密笔记本：内核资产扫描整体排除加密 box，本服务同样不产出其资产。

import { fetchSyncPost, type IWebSocketData } from 'siyuan';

async function post<T>(url: string, data?: unknown): Promise<T | null> {
    const res: IWebSocketData = await fetchSyncPost(url, data);
    return res.code === 0 ? (res.data as T) : null;
}

/** 归一资产路径：剥 ?query/#fragment + 百分号解码（对齐内核引用判定），仅保留 assets/ 下资源 */
function normalizeAssetPath(dest: string): string | null {
    const raw = (dest ?? '').trim();
    if (!raw) return null;
    const noQuery = raw.split(/[?#]/)[0];
    let decoded: string;
    try {
        decoded = decodeURIComponent(noQuery);
    } catch {
        decoded = noQuery;
    }
    const rel = decoded.replace(/^\/+/, '');
    if (!rel.startsWith('assets/') || rel.includes('..')) return null;
    return rel;
}

export interface ScannedAsset {
    /** 资产路径（相对 data/、已解码、无查询串，如 assets/2026/01/x.png）——扫描键 */
    path: string;
    /** 至少出现在一个文档的资源 dest 中 */
    referenced: boolean;
    /** 被引用但文件缺失（内核 getMissingAssets 清单命中；仅工作空间扫描报告） */
    missing: boolean;
    /** 引用次数（dest 出现次数跨文档累计；未引用为 0） */
    refCount: number;
    /** 引用它的文档 ID（缺失资产无文档信息，为空） */
    docIds: string[];
}

export interface AssetScanResult {
    scope: 'workspace' | 'document';
    /** 全量资产（被引用 + 未引用），按路径归一后去重 */
    assets: ScannedAsset[];
    /** 引用存在但文件缺失的路径清单（仅工作空间扫描报告） */
    missingPaths: string[];
    /** 实际枚举的文档数 */
    scannedDocCount: number;
}

interface KernelAssetItem {
    item?: string;
    name?: string;
    path?: string;
    blockIDs?: string[];
}

/** 从 getDocAssets 的未知结构中防御式提取 dest 字符串（数组或 {assets: [...]}，元素为字符串或带 path/item 字段的对象） */
function extractDests(data: unknown): string[] {
    const arr: unknown[] = Array.isArray(data)
        ? data
        : data && typeof data === 'object' && Array.isArray((data as Record<string, unknown>).assets)
          ? ((data as Record<string, unknown>).assets as unknown[])
          : [];
    const out: string[] = [];
    for (const item of arr) {
        if (typeof item === 'string') out.push(item);
        else if (item && typeof item === 'object') {
            const obj = item as Record<string, unknown>;
            const v = obj.path ?? obj.item ?? obj.dest;
            if (typeof v === 'string') out.push(v);
        }
    }
    return out;
}

interface DocTreeNode {
    id?: string;
    children?: DocTreeNode[];
}

function collectDocIds(nodes: DocTreeNode[], out: string[]): void {
    for (const node of nodes) {
        if (node.id) out.push(node.id);
        if (node.children?.length) collectDocIds(node.children, out);
    }
}

/** 枚举全部打开笔记本下的文档 ID（已关闭笔记本跳过）。 */
async function listAllDocIds(): Promise<string[]> {
    const notebooks = await post<{ notebooks?: { id: string; closed?: boolean }[] }>('/api/notebook/lsNotebooks', '');
    const ids: string[] = [];
    for (const nb of notebooks?.notebooks ?? []) {
        if (nb.closed) continue;
        const res = await post<{ tree?: DocTreeNode[] }>('/api/filetree/listDocsTree', { id: nb.id });
        collectDocIds(res?.tree ?? [], ids);
    }
    return ids;
}

/** 单文档资源 dest 列表（retainQueryStr: false 剥 ?box=，与 relinkAsset 的路径语义对齐）。 */
async function getDocDests(docId: string): Promise<string[]> {
    const data = await post<unknown>('/api/asset/getDocAssets', { id: docId, retainQueryStr: false });
    return extractDests(data);
}

function ensureAsset(map: Map<string, ScannedAsset>, path: string): ScannedAsset {
    let asset = map.get(path);
    if (!asset) {
        asset = { path, referenced: false, missing: false, refCount: 0, docIds: [] };
        map.set(path, asset);
    }
    return asset;
}

/** 工作空间全库扫描：未引用清单 ∪ 缺失清单 ∪ 全文档资源枚举（并集即全量资产）。 */
export async function scanWorkspaceAssets(
    onProgress?: (done: number, total: number) => void,
): Promise<AssetScanResult> {
    const [unused, missing, docIds] = await Promise.all([
        post<KernelAssetItem[]>('/api/asset/getUnusedAssets', { all: true }), // all: 规避 512 条截断
        post<KernelAssetItem[]>('/api/asset/getMissingAssets'),
        listAllDocIds(),
    ]);

    const assets = new Map<string, ScannedAsset>();
    for (const item of unused ?? []) {
        const path = normalizeAssetPath(item.item ?? item.path ?? '');
        if (path && !assets.has(path))
            assets.set(path, { path, referenced: false, missing: false, refCount: 0, docIds: [] });
    }
    const missingPaths: string[] = [];
    for (const item of missing ?? []) {
        const path = normalizeAssetPath(item.item ?? item.path ?? '');
        if (!path) continue;
        missingPaths.push(path);
        const asset = ensureAsset(assets, path);
        asset.referenced = true;
        asset.missing = true;
        asset.refCount = Math.max(asset.refCount, item.blockIDs?.length ?? 1);
    }

    let done = 0;
    for (const docId of docIds) {
        const dests = await getDocDests(docId);
        for (const dest of dests) {
            const path = normalizeAssetPath(dest);
            if (!path) continue;
            const asset = ensureAsset(assets, path);
            // 实时枚举命中即视为被引用（内核未引用清单可能滞后于文档变更）
            asset.referenced = true;
            asset.refCount += 1;
            if (!asset.docIds.includes(docId)) asset.docIds.push(docId);
        }
        done += 1;
        onProgress?.(done, docIds.length);
    }

    return { scope: 'workspace', assets: [...assets.values()], missingPaths, scannedDocCount: docIds.length };
}

/** 单文档扫描：该文档引用的全部 assets 资产（无缺失检测——缺失清单是工作空间级 API）。 */
export async function scanDocAssets(docId: string): Promise<AssetScanResult> {
    const dests = await getDocDests(docId);
    const assets = new Map<string, ScannedAsset>();
    for (const dest of dests) {
        const path = normalizeAssetPath(dest);
        if (!path) continue;
        const asset = ensureAsset(assets, path);
        asset.referenced = true;
        asset.refCount += 1;
    }
    return {
        scope: 'document',
        assets: [...assets.values()],
        missingPaths: [],
        scannedDocCount: dests.length > 0 ? 1 : 0,
    };
}
