// 写回：putFile multipart 覆盖写 + 静默失败自校验（重读比对）。
// 依据（impl-single-image.md 结论 D）：putFile 契约是 multipart 表单
// （path/isDir/file FileHeader/modTime 毫秒），路径基准为工作空间根；
// 失败可能静默，写回后必须重读字节比对确认落盘。

import { readFileFromCandidates } from './read';

export type WriteResult = { ok: true } | { ok: false; reason: string };

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
        if (a[i] !== b[i]) return false;
    }
    return true;
}

/**
 * 把压缩产物写回原存储路径并自校验。
 * @param fileName 原始文件名（multipart filename）
 */
export async function writeWorkspaceFile(
    storagePath: string,
    fileName: string,
    product: Uint8Array,
): Promise<WriteResult> {
    const form = new FormData();
    form.append('path', storagePath);
    form.append('isDir', 'false');
    form.append('modTime', String(Date.now()));
    form.append('file', new Blob([product.buffer as ArrayBuffer], { type: 'application/octet-stream' }), fileName);

    const response = await fetch('/api/file/putFile', { method: 'POST', body: form });
    if (response.status !== 200) return { ok: false, reason: `putFile http ${response.status}` };

    // 自校验：重读并与产物逐字节比对
    const verify = await readFileFromCandidates([storagePath]);
    if (!verify) return { ok: false, reason: 'verify-read-failed' };
    if (!bytesEqual(verify.data, product)) return { ok: false, reason: 'verify-mismatch' };
    return { ok: true };
}
