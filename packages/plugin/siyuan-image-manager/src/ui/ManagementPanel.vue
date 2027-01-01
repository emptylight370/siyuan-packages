// 管理面板：图片管理阶段双入口（顶栏 = 工作空间范围 / 文档菜单 = 当前文档范围）的共用面板（management.md §2/§4）。 //
首期范围（§4 定稿）：全量资产列表（扫描进度 + 引用状态徽标）； // 单张图片处理：列表选中 →
复用现有单张压缩预览全链路（compressSingleImage）； // 整理 / 查重 / 转码页签占位，随后续步骤接入。页签套用思源
layout-tab-bar 类名。
<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { SyButton, SySettingPanel } from 'sy-vite-component';

import type { ScannedAsset } from '../management/scan';
import { fillAssetSizes, isImageAsset } from '../management/scan';
import type { ManagementStrings } from './management';
import { formatBytes } from './preview';

const props = defineProps<{
  /** 扫描范围：workspace（顶栏入口）/ document（文档菜单入口） */
  scope: 'workspace' | 'document';
  /** document 范围下的文档 ID */
  docId?: string;
  mobile: boolean;
  strings: ManagementStrings;
  /** 扫描（由编排层注入：workspace → scanWorkspaceAssets / document → scanDocAssets） */
  scan: () => Promise<{ assets: ScannedAsset[]; scannedDocCount: number; docTruncated?: boolean }>;
  /** 单张压缩（由编排层注入：复用 compressSingleImage 全链路） */
  onCompress: (asset: ScannedAsset) => void;
}>();

const emit = defineEmits<{ close: [] }>();
const show = defineModel<boolean>('show', { default: true });

const assets = ref<ScannedAsset[]>([]);
const scanning = ref(false);
const scannedDocs = ref(0);
const docTruncated = ref(false);
const selectedPath = ref<string | null>(null);
const errorText = ref<string | null>(null);

/** 仅显示图片文件（按扩展名过滤，滤掉 PDF 等资源） */
const imageAssets = computed(() => assets.value.filter(isImageAsset));

const scopeLabel = computed(() =>
  props.scope === 'workspace' ? strings.value.scopeWorkspace : strings.value.scopeDocument,
);
const selected = computed(() => assets.value.find((a) => a.path === selectedPath.value) ?? null);

const strings = computed(() => props.strings);

async function runScan(): Promise<void> {
  scanning.value = true;
  errorText.value = null;
  try {
    const result = await props.scan();
    assets.value = result.assets;
    scannedDocs.value = result.scannedDocCount;
    docTruncated.value = result.docTruncated ?? false;
    // 文件大小懒探测（statAsset 有限并发，就地填充不阻塞列表渲染）
    void fillAssetSizes(assets.value);
  } catch (e) {
    // 扫描失败（内核 API 错误 / 响应形态不符）必须可见——静默空结果会被误判为无资产
    errorText.value = `${strings.value.scanFailed}: ${e instanceof Error ? e.message : String(e)}`;
    assets.value = [];
    scannedDocs.value = 0;
    docTruncated.value = false;
  } finally {
    scanning.value = false;
  }
}

function select(asset: ScannedAsset): void {
  selectedPath.value = selectedPath.value === asset.path ? null : asset.path;
}

function compressSelected(): void {
  if (selected.value) props.onCompress(selected.value);
}

function statusLabel(asset: ScannedAsset): string {
  if (asset.missing) return `${strings.value.statusMissing}（${strings.value.missingBadge}）`;
  return asset.referenced ? strings.value.statusReferenced : strings.value.statusUnused;
}

const onClose = () => {
  show.value = false;
  emit('close');
};

type ManagementTab = 'assets' | 'organize' | 'dedupe';
const tabs: ManagementTab[] = ['assets', 'organize', 'dedupe'];
const activeTab = ref<ManagementTab>('assets');

function tabLabel(tab: ManagementTab): string {
  switch (tab) {
    case 'assets':
      return strings.value.tabAssets;
    case 'organize':
      return strings.value.tabOrganize;
    case 'dedupe':
      return strings.value.tabDedupe;
  }
}

onMounted(() => {
  void runScan();
});
</script>

<template>
  <SySettingPanel
    v-model:show="show"
    :width="mobile ? '92vw' : '720px'"
    :height="mobile ? '92vh' : '80vh'"
    @close="onClose">
    <template #header>
      <span class="sim-mgmt__title">{{ strings.title }}</span>
      <span class="sim-mgmt__scope">{{ scopeLabel }}</span>
    </template>
    <div class="sim-mgmt">
      <div class="layout-tab-bar fn__flex">
        <div
          v-for="tab in tabs"
          :key="tab"
          class="item item--full"
          :class="{ 'item--focus': activeTab === tab }"
          @click="activeTab = tab">
          <span class="fn__flex-1"></span>
          <span class="item__text">{{ tabLabel(tab) }}</span><span class="fn__flex-1"></span>
        </div>
      </div>

      <template v-if="activeTab === 'assets'">
        <div v-if="scanning" class="sim-mgmt__scanning">{{ strings.scanning }}</div>
        <div v-else-if="errorText" class="sim-mgmt__error">{{ errorText }}</div>
        <template v-else>
          <div class="sim-mgmt__meta">{{ strings.scanDone.replace('%d', String(scannedDocs)) }}</div>
          <div v-if="docTruncated" class="sim-mgmt__truncated">{{ strings.docTruncated }}</div>
          <div v-if="imageAssets.length === 0" class="sim-mgmt__empty">{{ strings.empty }}</div>
          <ul v-else class="sim-mgmt__list">
            <li
              v-for="asset in imageAssets"
              :key="asset.path"
              class="sim-mgmt__row"
              :class="{ 'is-selected': asset.path === selectedPath, 'is-missing': asset.missing }"
              @click="select(asset)">
              <span class="sim-mgmt__path" :title="asset.path">{{ asset.path }}</span>
              <span v-if="asset.missing" class="sim-mgmt__badge is-missing">{{ strings.missingBadge }}</span>
              <span v-else-if="!asset.referenced" class="sim-mgmt__badge is-unused">{{ strings.statusUnused }}</span>
              <span class="sim-mgmt__refs">{{ strings.colRefs.replace('%d', String(asset.refCount)) }}</span>
              <span class="sim-mgmt__size">{{ asset.size === undefined ? '—' : formatBytes(asset.size) }}</span>
            </li>
          </ul>
          <div class="sim-mgmt__actions">
            <span class="sim-mgmt__selected" :title="selected?.path">{{ selected?.path ?? '' }}</span>
            <SyButton class="sim-mgmt__btn" :disabled="!selected" @click="compressSelected">
              {{ strings.compressSelected }}
            </SyButton>
          </div>
        </template>
      </template>
      <div v-else class="sim-mgmt__empty">{{ strings.tabComingSoon }}</div>
    </div>
  </SySettingPanel>
</template>

<style lang="scss" scoped>
.sim-mgmt {
  display: flex;
  flex-direction: column;
  height: 100%;
  gap: 8px;
  // 防横向溢出：长路径（无空格不可断行）在 flex 子项里默认 min-width:auto 撑开行宽，
  // 导致弹窗整体左右滚动——所有 flex 子项显式允许收缩 + 容器横向裁剪
  min-width: 0;
  overflow-x: hidden;
  // 宿主 .config__panel 全局样式可能限宽/居中——内部元素统一推满弹窗宽度
  width: 100%;

  & > * {
    width: 100%;
  }

  &__title {
    font-weight: 600;
  }
  &__scope {
    margin-left: 8px;
    font-size: 12px;
    color: var(--b3-theme-on-surface);
  }
  &__scanning,
  &__meta,
  &__empty {
    font-size: 12px;
    color: var(--b3-theme-on-surface);
  }
  &__error {
    font-size: 12px;
    color: var(--b3-theme-error);
    word-break: break-all;
  }
  &__truncated {
    font-size: 12px;
    color: var(--b3-theme-warning);
  }
  &__list {
    flex: 1;
    overflow: auto;
    margin: 0;
    padding: 0;
    list-style: none;
    border: 1px solid var(--b3-border-color);
    border-radius: 4px;
  }
  &__row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 8px;
    font-size: 12px;
    cursor: pointer;
    min-width: 0;

    &:hover {
      background: var(--b3-list-hover);
    }
    &.is-selected {
      background: var(--b3-theme-primary-lightest);
    }
    &.is-missing .sim-mgmt__path {
      text-decoration: line-through;
      opacity: 0.6;
    }
  }
  &__path {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    direction: rtl; // 长路径保留尾部（文件名）可见
    text-align: left;
  }
  &__badge {
    flex-shrink: 0;
    font-size: 11px;
    padding: 0 4px;
    border-radius: 3px;
    background: var(--b3-theme-surface-lighter);

    &.is-missing {
      color: var(--b3-theme-error);
    }
  }
  &__refs {
    flex-shrink: 0;
    color: var(--b3-theme-on-surface);
  }
  &__size {
    flex-shrink: 0;
    min-width: 56px;
    text-align: right;
    color: var(--b3-theme-on-surface);
  }
  &__actions {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    min-width: 0;
  }
  &__selected {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
    color: var(--b3-theme-on-surface);
  }
}
</style>
