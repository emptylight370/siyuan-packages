// 管理模块内核 API 请求封装：同源 /api/* POST JSON，fetchSyncPost 由思源宿主提供。
// post/postRaw 用于「错误视为空」的读场景（扫描枚举）；postStrict 用于写操作
// （错误必须上抛，携带内核返回的 msg，如快照未初始化仓库密钥的提示）。
import { fetchSyncPost, type IWebSocketData } from 'siyuan';

/** 调用内核 API：code === 0 返回 data，否则返回 null（msg 由调用方按需取用 postRaw）。 */
export async function post<T>(url: string, data?: unknown): Promise<T | null> {
    const res: IWebSocketData = await fetchSyncPost(url, data);
    return res.code === 0 ? (res.data as T) : null;
}

/** 与 post 相同但保留完整响应，供调用方读取内核错误 msg。 */
export async function postRaw(url: string, data?: unknown): Promise<IWebSocketData> {
    return await fetchSyncPost(url, data);
}

/** 调用内核 API：code !== 0 直接抛出内核 msg（写操作语义）。 */
export async function postStrict<T>(url: string, data?: unknown): Promise<T> {
    const res: IWebSocketData = await fetchSyncPost(url, data);
    if (res.code !== 0) throw new Error(res.msg || `kernel API error: ${url} (code ${res.code})`);
    return res.data as T;
}
