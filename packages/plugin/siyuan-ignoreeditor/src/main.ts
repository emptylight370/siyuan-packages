import { Plugin } from 'siyuan';
import { createApp } from 'vue';
import type { App as VueApp } from 'vue';
import AddIgnoreDialog from './AddIgnoreDialog.vue';
import App from './App.vue';

let plugin: Plugin | null = null;
export function usePlugin(pluginProps?: Plugin): Plugin {
    // console.log('usePlugin', pluginProps, plugin);
    if (pluginProps) {
        plugin = pluginProps;
    }
    if (!plugin && !pluginProps) {
        console.error('need bind plugin');
    }
    return plugin!;
}

let app: VueApp<Element> | null = null;
export function init(plugin: Plugin) {
    // bind plugin hook
    usePlugin(plugin);

    const div = document.createElement('div');
    div.id = usePlugin().name;
    const instance = createApp(App);
    instance.mount(div);
    app = instance;
    document.body.appendChild(div);
}

export function destroy() {
    app?.unmount();
    const div = document.getElementById(usePlugin().name);
    if (div) document.body.removeChild(div);
}

// 文档树右键「加入忽略」：挂载追加规则弹窗，关闭时销毁 app 并移除挂载容器
export function openAddIgnoreDialog(docPath: string) {
    const div = document.createElement('div');
    div.classList.toggle('ignore-add-dialog');
    const dialog = createApp(AddIgnoreDialog, {
        docPath,
        onClose: () => {
            dialog.unmount();
            div.remove();
        },
    });
    dialog.mount(div);
    document.body.appendChild(div);
}
