// 资产扫描与引用枚举：图片管理阶段公共底座 A1（management.md §3.1，内核 API 结论 §8.4/§8.5）。
// 实现原则（§5）：优先内核 API——
// - 被引用状态 = 「内核未引用清单」与「文档级资源枚举」互补并集（两清单覆盖全量资产）
// - 缺失资产（有引用但文件缺失）由 getMissingAssets 单独标记
// - 自写 .sy DOM 扫描暂不实现：引用改写走 relinkAsset（内核自行定位），单资产引用明细可用
//   findAssetReferences 按需查询；自写扫描仅在内核 API 不覆盖时补充
// 路径语义对齐内核引用规则（assets.go）：剥 ?# 后缀 + 百分号解码；仅 assets/ 下的资源纳入。
// 加密笔记本：内核资产扫描整体排除加密 box，本服务同样不产出其资产。

import { post, postStrict } from './api';

/** 归一资产路径：剥 ?query/#fragment + 百分号解码（对齐内核引用判定）。
 * 接受两种规范形态（内核 getUnusedAssets 的 Item 口径）：全局 `assets/...`、
 * box 级 `<boxID>/assets/...`（§8.5 修正：box 内资源 Item 带 box 前缀）。 */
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
    const isBoxAsset = /^[0-9]{14}-[a-z0-9]{7}\/assets\//.test(rel);
    if ((!rel.startsWith('assets/') && !isBoxAsset) || rel.includes('..')) return null;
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
    /** 原始 dest 形式（含 ?box=/query，去重）——单张压缩的读取候选推断需要原始形式 */
    dests: string[];
    /** 文件大小（字节）——由 fillAssetSizes 探测填充；缺失/未探测为 undefined */
    size?: number;
}

/** 图片扩展名白名单（面板列表过滤；含 svg 仅作展示——压缩链路对 svg 走 skipped 提示） */
const IMAGE_EXTENSIONS = new Set([
    'jpg',
    'jpeg',
    'jpe',
    'jfif',
    'pjp',
    'pjpeg',
    'png',
    'webp',
    'gif',
    'tif',
    'tiff',
    'avif',
    'svg',
]);

export function isImageAsset(asset: ScannedAsset): boolean {
    const name = asset.path.slice(asset.path.lastIndexOf('/') + 1);
    const dot = name.lastIndexOf('.');
    if (dot < 0) return false;
    return IMAGE_EXTENSIONS.has(name.slice(dot + 1).toLowerCase());
}

/** 逐资产探测文件大小（statAsset，只读）——面板扫描完成后调用，结果就地写回 asset.size。
 * 有限并发避免大批量时的请求风暴；缺失资产（statAsset 返回 null）保持 undefined。
 * statAsset 路径用原始 dest（box 级带 ?box=，内核可解析）。 */
export async function fillAssetSizes(assets: ScannedAsset[], concurrency = 8): Promise<void> {
    let index = 0;
    const worker = async (): Promise<void> => {
        while (index < assets.length) {
            const asset = assets[index++];
            if (asset.size !== undefined || asset.missing) continue;
            const stat = await post<{ size?: number }>('/api/asset/statAsset', {
                path: asset.dests[0] ?? asset.path,
            });
            asset.size = stat?.size;
        }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, assets.length) }, worker));
}

export interface AssetScanResult {
    scope: 'workspace' | 'document';
    /** 全量资产（被引用 + 未引用），按路径归一后去重 */
    assets: ScannedAsset[];
    /** 引用存在但文件缺失的路径清单（仅工作空间扫描报告） */
    missingPaths: string[];
    /** 实际枚举的文档数 */
    scannedDocCount: number;
    /** 文档总数（SQL COUNT(*)；与 scannedDocCount 对比判断截断） */
    docTotalCount?: number;
    /** SQL 结果数受限（rows < 总数）：资产清单可能不完整，提示用户调高设置 */
    docTruncated?: boolean;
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

/** 枚举文档 ID + 总数（SQL 分页，§8.8 核对结论 1）。
 * 已确认：SQL 仅索引**已打开笔记本**（关闭笔记本 block 树从 SQLite 物理删除，SQL 无法覆盖）；
 * 设置「SQL 查询结果数」（默认 64）只在语句无 LIMIT 时由内核追加——**显式 LIMIT/OFFSET 绕过
 * 该设置**，且内核取消限额标记；`mode: "readonly"` 防误写（默认 mode 只拒多语句）。
 * 响应形态：data 直接是行数组（sy-api getBlockByID 取 data[0]）。 */
const SQL_PAGE_SIZE = 64;

async function queryDocIds(): Promise<{ ids: string[]; total: number }> {
    const countRes = await postStrict<{ id?: string }[] | { rows?: { id?: string }[] }>('/api/query/sql', {
        mode: 'readonly',
        stmt: "SELECT COUNT(*) AS id FROM blocks WHERE type = 'd'", // 聚合单行不受 LIMIT 影响
    });
    const countRows: { id?: string }[] = Array.isArray(countRes) ? countRes : (countRes.rows ?? []);
    const total = Number(countRows[0]?.id ?? 0);

    const ids = new Set<string>();
    for (let offset = 0; offset < total; offset += SQL_PAGE_SIZE) {
        const res = await postStrict<{ id?: string }[] | { rows?: { id?: string }[] }>('/api/query/sql', {
            mode: 'readonly',
            stmt: `SELECT id FROM blocks WHERE type = 'd' LIMIT ${SQL_PAGE_SIZE} OFFSET ${offset}`,
        });
        const rows: { id?: string }[] = Array.isArray(res) ? res : (res.rows ?? []);
        for (const row of rows) {
            const id = row?.id ?? '';
            // 文档块 ID 即 NodeID 形态（14 位时间戳-7 位随机），过滤防御
            if (/^[0-9]{14}-[a-z0-9]{7}$/.test(id)) ids.add(id);
        }
        if (rows.length === 0) break; // 防御：不足页即止
    }
    return { ids: [...ids], total };
}

/** 单文档资源 dest 列表（retainQueryStr: false 剥 ?box=，与 relinkAsset 的路径语义对齐）。 */
async function getDocDests(docId: string): Promise<string[]> {
    const data = await post<unknown>('/api/asset/getDocAssets', { id: docId, retainQueryStr: false });
    return extractDests(data);
}

function ensureAsset(map: Map<string, ScannedAsset>, path: string): ScannedAsset {
    let asset = map.get(path);
    if (!asset) {
        asset = { path, referenced: false, missing: false, refCount: 0, docIds: [], dests: [] };
        map.set(path, asset);
    }
    return asset;
}

function recordDest(asset: ScannedAsset, rawDest: string): void {
    if (!asset.dests.includes(rawDest)) asset.dests.push(rawDest);
}

/** 工作空间全库扫描：未引用清单 ∪ 缺失清单 ∪ 全文档资源枚举（并集即全量资产）。API 失败上抛。
 * 关闭笔记本边界（§8.9）：getUnusedAssets（文件系统遍历）覆盖关闭笔记本；文档枚举（SQL）
 * 仅覆盖打开笔记本；getMissingAssets **不覆盖**关闭笔记本——关闭笔记本的缺失检测有盲区
 * （完整补扫需自读 .sy 解析，后续接入项见 management.md §7）。 */
export async function scanWorkspaceAssets(
    onProgress?: (done: number, total: number) => void,
): Promise<AssetScanResult> {
    const unused = await postStrict<KernelAssetItem[]>('/api/asset/getUnusedAssets', { all: true }); // all: 规避 512 条截断
    const missing = await postStrict<KernelAssetItem[]>('/api/asset/getMissingAssets');
    const { ids: docIds, total: docTotal } = await queryDocIds();

    const assets = new Map<string, ScannedAsset>();
    for (const item of unused ?? []) {
        const raw = item.item ?? item.path ?? '';
        const path = normalizeAssetPath(raw);
        if (!path) continue;
        const asset = ensureAsset(assets, path);
        recordDest(asset, raw);
    }
    const missingPaths: string[] = [];
    for (const item of missing ?? []) {
        const raw = item.item ?? item.path ?? '';
        const path = normalizeAssetPath(raw);
        if (!path) continue;
        missingPaths.push(path);
        const asset = ensureAsset(assets, path);
        asset.referenced = true;
        asset.missing = true;
        asset.refCount = Math.max(asset.refCount, item.blockIDs?.length ?? 1);
        recordDest(asset, raw);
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
            recordDest(asset, dest);
        }
        done += 1;
        onProgress?.(done, docIds.length);
    }

    return {
        scope: 'workspace',
        assets: [...assets.values()],
        missingPaths,
        scannedDocCount: docIds.length,
        docTotalCount: docTotal,
        docTruncated: docTotal > docIds.length,
    };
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
        recordDest(asset, dest);
    }
    return {
        scope: 'document',
        assets: [...assets.values()],
        missingPaths: [],
        scannedDocCount: dests.length > 0 ? 1 : 0,
    };
}
