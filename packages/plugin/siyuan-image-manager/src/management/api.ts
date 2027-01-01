// 管理模块内核 API 请求封装：同源 /api/* POST JSON。
// 使用自写 fetch 而非 fetchSyncPost：后者对空响应体（典型 = 端点不存在返回 404 空 body）
// 直接 JSON.parse 抛「Unexpected end of JSON input」，丢失 URL 上下文；这里显式处理，
// 让错误信息直接指向端点与 HTTP 状态（management.md 实现原则：内部 API 允许调用，
// 但失败必须可定位）。
// post 用于「错误视为空」的读场景（扫描枚举）；postStrict 用于写操作
// （错误必须上抛，携带内核返回的 msg，如快照未初始化仓库密钥的提示）。

interface KernelResponse {
    code: number;
    msg: string;
    data?: unknown;
}

export async function postRaw<T = unknown>(url: string, data?: unknown): Promise<KernelResponse & { data?: T }> {
    const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data ?? {}),
    });
    const text = await response.text();
    if (!text.trim()) {
        throw new Error(`${url}: 空响应（HTTP ${response.status}）——接口可能不存在`);
    }
    let json: KernelResponse & { data?: T };
    try {
        json = JSON.parse(text) as KernelResponse & { data?: T };
    } catch {
        throw new Error(`${url}: 响应不是 JSON（HTTP ${response.status}）：${text.slice(0, 120)}`);
    }
    return json;
}

/** 调用内核 API：code === 0 返回 data，否则返回 null（错误视为空，读场景）。 */
export async function post<T>(url: string, data?: unknown): Promise<T | null> {
    try {
        const res = await postRaw<T>(url, data);
        return res.code === 0 ? (res.data as T) : null;
    } catch {
        return null;
    }
}

/** 调用内核 API：任何失败（HTTP/解析/code!==0）都抛出携带 URL 上下文的错误（写操作语义）。 */
export async function postStrict<T = unknown>(url: string, data?: unknown): Promise<T> {
    const res = await postRaw<T>(url, data);
    if (res.code !== 0) throw new Error(res.msg || `${url}: kernel code ${res.code}`);
    return res.data as T;
}
