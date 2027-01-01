<template>
  <div class="b3-dialog--open">
    <div class="b3-dialog" style="z-index: 30">
      <div class="b3-dialog__scrim" @click="close"></div>
      <div class="b3-dialog__container" style="width: min(720px, 90vw)">
        <svg class="b3-dialog__close" @click="close">
          <use xlink:href="#iconCloseRound"></use>
        </svg>
        <div class="b3-dialog__header" onselectstart="return false;">
          <h2>{{ plugin.i18n?.addToIgnoreTitle }}</h2>
        </div>
        <div class="b3-dialog__content">
          <SyInput
            v-model="pattern"
            :label="plugin.i18n?.addToIgnoreRuleLabel"
            style="padding-left: 0; padding-right: 0" />
          <div class="config-name">{{ plugin.i18n?.addToIgnoreTargetLabel }}</div>
          <SySelect v-model="target" :options="targetOptions" />
        </div>
        <div class="b3-dialog__actions">
          <SyButton @click="close">{{ plugin.i18n?.cancel }}</SyButton>
          <SySpace />
          <SyButton @click="confirmAppend">{{ plugin.i18n?.confirm }}</SyButton>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { getRawFile, putRawFile, pushErrMsg, pushMsg } from 'sy-api';
import { SyButton, SyInput, SySelect, SySpace } from 'sy-vite-component';
import { normalizeText, stripBom } from '@/utils';
import { usePlugin } from '@/main';
import { ref } from 'vue';

const props = defineProps<{ docPath: string }>();
const emit = defineEmits<{ close: [] }>();

const plugin = usePlugin();

// ignore 系列文件中仅这三个为 gitignore 语法；searchignore/refsearchignore 是 SQL 条件，不提供
const GITIGNORE_FILES = ['indexignore', 'syncignore', 'embeddingignore'] as const;

const targetOptions = GITIGNORE_FILES.map((value) => ({ value, text: plugin.i18n?.[value] ?? value }));
const pattern = ref(props.docPath);
const target = ref<(typeof GITIGNORE_FILES)[number]>('indexignore');

const close = () => emit('close');

// 追加前重读目标文件：读取失败绝不写入（避免覆盖既有规则），文件不存在则从空内容开始
async function confirmAppend() {
  const rule = pattern.value.trim();
  if (!rule) {
    pushErrMsg(plugin.i18n?.addToIgnoreEmptyRule);
    return;
  }
  const file = `/data/.siyuan/${target.value}`;
  const res = await getRawFile(file);
  if (!res.ok) {
    pushErrMsg(`Load ${file} failed: ${res.message}`);
    return;
  }
  let content = res.exists ? normalizeText(res.content) : '';
  if (content && !content.endsWith('\n')) {
    content += '\n';
  }
  content += `${rule}\n`;
  const put = await putRawFile(file, stripBom(content));
  if (!put.ok) {
    pushErrMsg(`Save ${file} failed: ${put.message}`);
    return;
  }
  pushMsg(plugin.i18n?.addToIgnoreSuccess.replace('{file}', plugin.i18n?.[target.value] ?? target.value));
  close();
}
</script>
