// 引用重写引擎：图片管理阶段公共底座 A2（management.md §3.2/§3.3，核对结论 §8.7）。
// 主实现 = 官方 /api/asset/relinkAsset mappings（纯路径映射改写，覆盖 .sy 字面量+百分号
// 编码双形式 / AV JSON / OCR 文本迁移 / PDF .sya）；自写 transaction 重写（§8.1）降级为
// 兜底，仅 relinkAsset 不覆盖的场景（需 DOM 级结构变更）动用——首版未用到。
//
// 执行定式（模拟内核 renameAsset 顺序：「保持两条路径都可读，直到引用全部改完」）：
//   快照 → copyFile 文件就位（relink 前置：目标文件必须已存在）→ relinkAsset dryRun 预检
//   → relinkAsset 改写 → createAssetHistory(旧路径) → removeFile(旧路径) 收尾。
//
// 路径口径：from/to 均为相对 data/ 的归一资产路径（无 ?box= 查询串——relinkAsset 拒绝）；
// 加密笔记本不支持（relinkAsset 跳过并计入 SkippedNotebooks），调用方按扫描结果跳过。

import { post, postStrict } from './api';

export interface AssetPathChange {
    /** 旧资产路径（相对 data/，归一无查询串，如 assets/2026/x.png） */
    from: string;
    /** 新资产路径（同上） */
    to: string;
}

export interface RewriteOptions {
    /** 快照备注（由调用方按操作类型传入，如「图片整理」） */
    snapshotMemo?: string;
    /** 跳过快照（默认 false；仅调用方已另行建快照时使用） */
    skipSnapshot?: boolean;
}

export interface RewriteReport {
    snapshotCreated: boolean;
    /** relinkAsset 改写调用的原始返回（结构见 §8.8：AssetReferencesData） */
    relinkResult: unknown;
    /** relinkAsset 逐项统计：items[].ok 的成功/失败计数（部分失败不整批回滚，内核逐项保留） */
    relinkOk: number;
    relinkFailed: number;
    /** 已删除的旧路径 */
    removed: string[];
    /** 删除失败的旧路径（残留为未引用，可经管理面板后续清理） */
    removeFailed: string[];
}

function validateChanges(changes: AssetPathChange[]): void {
    if (!changes.length) throw new Error('rewrite: 没有任何变更');
    const seenFrom = new Set<string>();
    const tos = new Set<string>();
    for (const { from, to } of changes) {
        for (const p of [from, to]) {
            if (!p.startsWith('assets/') || p.includes('..')) throw new Error(`rewrite: 非法资产路径 ${p}`);
            if (/[?#]/.test(p)) throw new Error(`rewrite: 资产路径不得携带查询参数（relinkAsset 拒绝）${p}`);
        }
        if (from === to) throw new Error(`rewrite: 路径未变化 ${from}`);
        if (seenFrom.has(from)) throw new Error(`rewrite: 重复的旧路径 ${from}`);
        if (tos.has(from)) throw new Error(`rewrite: 检测到链式映射（${from} 同时是目标路径）`);
        seenFrom.add(from);
        tos.add(to);
    }
}

/** data/ 的文件系统绝对路径（copyFile 的 dest 要求绝对路径）。 */
function dataRootAbs(): string {
    const cfg = (window as unknown as { siyuan?: { config?: { system?: { workspaceDir?: string } } } }).siyuan?.config;
    const ws = cfg?.system?.workspaceDir;
    if (!ws) throw new Error('rewrite: 无法获取工作空间路径（window.siyuan.config.system.workspaceDir 缺失）');
    return `${ws.replace(/[\\/]+$/, '')}/data`;
}

async function fileExists(relPath: string): Promise<boolean> {
    const stat = await post<{ size?: number }>('/api/asset/statAsset', { path: relPath });
    return stat != null;
}

/** relinkAsset 改写调用的 data（AssetReferencesData，§8.8 核对）：逐项 {ok, reason, ...} */
interface RelinkResult {
    items?: { ok?: number; reason?: string }[];
    skippedNotebooks?: unknown;
}

/**
 * 执行引用重写（§3.3/§3.5 写操作共用）：
 * 快照 → 文件就位 → dryRun 预检 → 改写 → 旧文件入历史并删除。
 *
 * 中途失败的补偿语义（对齐内核 renameAsset）：不删旧文件——已就位的新文件残留为
 * 未引用（可经面板清理），已改写的引用不悬空。调用方据抛错 + 重试或回退。
 */
export async function applyRewrite(changes: AssetPathChange[], options: RewriteOptions = {}): Promise<RewriteReport> {
    validateChanges(changes);
    const dataRoot = dataRootAbs();

    // 0. 冲突探测（快照前）：目标已存在则中止（copyFile 会覆盖，不能容忍）
    for (const { from, to } of changes) {
        if (await fileExists(to)) throw new Error(`rewrite: 目标已存在，为避免覆盖中止 ${to}`);
        if (!(await fileExists(from))) throw new Error(`rewrite: 源资产不存在 ${from}`);
    }

    // 1. 快照（工作空间级；仓库密钥未初始化时内核返回「请先初始化数据仓库密钥」）
    let snapshotCreated = false;
    if (!options.skipSnapshot) {
        await postStrict('/api/repo/createSnapshot', {
            memo: options.snapshotMemo ?? '图片管理：引用重写前快照',
        });
        snapshotCreated = true;
    }

    // 2. 文件就位（relink 前置：目标文件必须已存在）
    for (const { from, to } of changes) {
        await postStrict('/api/file/copyFile', { src: from, dest: `${dataRoot}/${to}` });
    }

    // 3. relinkAsset 预检 + 改写（mappings 字段名 oldPath/newPath 已按内核契约核对 §8.8；
    //    数量无上限；部分失败逐项保留，已应用的映射不回滚——仅全失败才 code!==0）
    const mappings = changes.map(({ from, to }) => ({ oldPath: from, newPath: to }));
    await postStrict<unknown>('/api/asset/relinkAsset', { mappings, dryRun: true });
    const relinkResult = await postStrict<RelinkResult>('/api/asset/relinkAsset', { mappings, dryRun: false });
    const relinkItems = Array.isArray(relinkResult.items) ? relinkResult.items : [];
    const relinkOk = relinkItems.filter((item) => item?.ok === 1).length;
    const relinkFailed = relinkItems.length - relinkOk;

    // 4. 收尾：旧文件入资产历史（可恢复）后删除。
    //    createAssetHistory 仅支持全局 data/assets（box 级不支持，§8.8 项 7），且失败
    //    不阻塞删除——历史失败仅损失一个恢复点，删除失败才记入 removeFailed。
    const removed: string[] = [];
    const removeFailed: string[] = [];
    for (const { from } of changes) {
        try {
            await post('/api/history/createAssetHistory', { path: from });
        } catch {
            // 历史条目失败不影响收尾删除
        }
        try {
            await postStrict('/api/file/removeFile', { path: `/data/${from}` });
            removed.push(from);
        } catch {
            removeFailed.push(from);
        }
    }

    return { snapshotCreated, relinkResult, relinkOk, relinkFailed, removed, removeFailed };
}
