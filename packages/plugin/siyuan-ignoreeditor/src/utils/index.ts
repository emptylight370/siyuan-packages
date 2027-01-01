import type { Component } from 'vue';
import { createApp } from 'vue';

export function getDomByVueComponent(component: Component) {
    const div = document.createElement('div');
    const app = createApp(component);
    app.mount(div);
    return div;
}

// 内核对同步类忽略文件不剥 BOM，带 BOM 时第一条规则会失效，因此读入后统一去掉、保存时不写回
export const stripBom = (text: string) => (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
export const normalizeText = (text: string) => stripBom(text).replace(/\r\n?/g, '\n');
