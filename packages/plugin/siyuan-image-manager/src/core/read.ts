// 文件读取：图片 src → 候选存储路径探测 + getFile 读原始字节。
// 依据（impl-single-image.md 结论 B/D + 源码核对补充）：
// - 规范存储形式是 data-src（相对工作空间 data/），路径部分已 URL 编码；
// - ?style=thumb 是内核缩略图参数（定位真实文件前剥掉）；?box=<笔记本ID> 表示资源在该笔记本本地；
// - assets 落盘三级规则（getAssetsDir）：文档级 <data>/<box>/<docDir>/assets →
//   笔记本级 <data>/<box>/assets → 全局 <data>/assets；文档级与笔记本级引用均带 ?box=
// - putFile/getFile 路径基准是工作空间根而非 data/，写资源必须 /data/...；
// - getFile 返回原始字节（非 JSON 包装），失败 HTTP 202 + {code,msg}；sy-api 现封装按纯文本语义，不适用。

export interface ResolvedImage {
    /** 候选存储路径（工作空间根基准），按优先级排序；由 readFile 探测确认实际落点 */
    candidates: string[];
    /** 原始文件名（写回 multipart filename 用） */
    fileName: string;
}

/**
 * 把文档内图片的 src/data-src 解析为候选存储路径列表。
 * 返回 null 表示无法定位（外链、file://、非 assets 等），调用方应跳过。
 *
 * @param src 图片 src 或 data-src
 * @param docDir 当前文档路径去掉 .sy 后缀（来自 protyle.path，如 /20230101120000-abc），
 *               用于文档级 assets 候选；缺失时跳过文档级候选
 */
export function resolveStoragePath(src: string, docDir?: string): ResolvedImage | null {
    const raw = (src || '').trim();
    if (!raw) return null;

    // 排除内核无法读到的本地路径形式
    if (/^(file:|\\\\|[a-zA-Z]:)/i.test(raw)) return null;

    const hashIndex = raw.indexOf('#');
    const withoutHash = hashIndex >= 0 ? raw.slice(0, hashIndex) : raw;
    const queryIndex = withoutHash.indexOf('?');
    const encodedPath = queryIndex >= 0 ? withoutHash.slice(0, queryIndex) : withoutHash;
    const query = queryIndex >= 0 ? withoutHash.slice(queryIndex + 1) : '';

    let decoded: string;
    try {
        decoded = decodeURIComponent(encodedPath);
    } catch {
        return null;
    }

    // 归一为相对 data/ 的形式（src 可能是 /assets/x.png 或 assets/x.png）
    const rel = decoded.replace(/^\/+/, '');

    // MVP 仅处理内部 assets/ 下的位图资源；emojis 从目录枚举接入（阶段二）
    if (!rel.startsWith('assets/') || rel.includes('..')) return null;

    const params = new URLSearchParams(query);
    // style=thumb 等渲染参数只影响显示，不影响存储位置；box 表示资源在该笔记本本地
    const box = params.get('box') ?? '';
    if (box && !/^[0-9]{14,20}$/.test(box)) return null;

    const fileName = rel.slice(rel.lastIndexOf('/') + 1);

    // 候选顺序即探测顺序：笔记本级在前（同路径双落点时内核解析顺序未知，先试更常见的）
    const candidates: string[] = [];
    if (box) {
        candidates.push(`/data/${box}/${rel}`);
        if (docDir) candidates.push(`/data/${box}/${docDir}/${rel}`);
    } else {
        // 全局引用（不含 ?box=）
        candidates.push(`/data/${rel}`);
    }

    return { candidates, fileName };
}

export interface ReadResult {
    data: Uint8Array;
    /** 实际命中（读回成功）的存储路径，写回必须用它 */
    storagePath: string;
}

/**
 * 依次探测候选路径并读取原始字节，返回首个命中项。
 * 全部未命中（含加密笔记本拒绝、文件被移动）返回 null。
 */
export async function readFileFromCandidates(candidates: string[]): Promise<ReadResult | null> {
    for (const storagePath of candidates) {
        const response = await fetch('/api/file/getFile', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ path: storagePath }),
        });
        if (response.status !== 200) continue;
        const buffer = await response.arrayBuffer();
        if (buffer.byteLength === 0) continue;
        return { data: new Uint8Array(buffer), storagePath };
    }
    return null;
}
