<template>
  <div class="sim-preview">
    <div class="sim-preview__body">
      <div class="sim-preview__images">
        <figure>
          <img :src="originalUrl" alt="original" />
          <figcaption>{{ strings.before }}</figcaption>
        </figure>
        <figure>
          <img :src="productUrl" alt="compressed" />
          <figcaption>{{ strings.after }}</figcaption>
        </figure>
      </div>
      <div class="sim-preview__info">
        <span>{{ strings.originalSize }}: {{ originalSizeLabel }}</span>
        <span>{{ strings.newSize }}: {{ productSizeLabel }}</span>
        <span>{{ strings.saved }}: {{ savedLabel }}</span>
        <span>{{ strings.dimensions }}: {{ width }} × {{ height }}</span>
        <span>{{ strings.format }}: {{ format.toUpperCase() }}</span>
      </div>
      <div class="sim-preview__params">
        <div class="sim-preview__params-title">{{ strings.params }}</div>
        <div v-if="format === 'jpeg'" class="sim-preview__fields">
          <label
            >{{ strings.quality
            }}<input v-model.number="params.quality" class="b3-slider" type="range" min="1" max="100" /><span
              class="sim-preview__value"
              >{{ params.quality }}</span
            ></label
          >
          <label
            >{{ strings.progressive }}<input v-model="params.progressive" class="b3-switch" type="checkbox"
          /></label>
          <label
            >{{ strings.subsampling }}
            <select v-model="params.chromaSubsampling" class="b3-select">
              <option value="auto">Auto</option>
              <option value="444">4:4:4</option>

              <option value="420">4:2:0</option>
              <option value="411">4:1:1</option>
            </select>
          </label>
        </div>
        <div v-else-if="format === 'png'" class="sim-preview__fields">
          <label
            >{{ strings.level
            }}<input v-model.number="params.level" class="b3-slider" type="range" min="1" max="6" /><span
              class="sim-preview__value"
              >{{ params.level }}</span
            ></label
          >
        </div>
        <div v-else-if="format === 'webp'" class="sim-preview__fields">
          <label>{{ strings.lossless }}<input v-model="params.lossless" class="b3-switch" type="checkbox" /></label>
          <label v-if="!params.lossless"
            >{{ strings.quality
            }}<input v-model.number="params.quality" class="b3-slider" type="range" min="1" max="100" /><span
              class="sim-preview__value"
              >{{ params.quality }}</span
            ></label
          >
          <label
            >{{ strings.method
            }}<input v-model.number="params.method" class="b3-slider" type="range" min="0" max="6" /><span
              class="sim-preview__value"
              >{{ params.method }}</span
            ></label
          >
        </div>
        <div v-else-if="format === 'avif'" class="sim-preview__fields">
          <label v-if="!params.lossless"
            >{{ strings.quality
            }}<input v-model.number="params.quality" class="b3-slider" type="range" min="1" max="100" /><span
              class="sim-preview__value"
              >{{ params.quality }}</span
            ></label
          >
          <label>{{ strings.lossless }}<input v-model="params.lossless" class="b3-switch" type="checkbox" /></label>
        </div>
        <button class="b3-button b3-button--outline" :disabled="compressing" @click="onRecompressClick">
          {{ strings.recompress }}
        </button>
      </div>
    </div>
    <div class="sim-preview__actions">
      <button class="b3-button b3-button--outline" @click="onCancel">{{ strings.cancel }}</button>
      <button class="b3-button" @click="onConfirm">{{ strings.confirm }}</button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { formatBytes } from './preview';

// 注意：props 类型内联声明。defineProps<T>() 引用跨文件导入的接口时，
// @vue/compiler-sfc 需要读文件系统解析类型，rolldown-vite 构建下不可用（编译期报错）。
// params 为调用方传入的 reactive 对象，字段直接编辑即可触发「重新压缩」使用最新值。
const props = defineProps<{
  originalUrl: string;
  productUrl: string;
  originalSize: number;
  productSize: number;
  width: number;
  height: number;
  format: string;
  params: Record<string, unknown>;
  compressing: boolean;
  strings: {
    title: string;
    confirm: string;
    cancel: string;
    before: string;
    after: string;
    originalSize: string;
    newSize: string;
    saved: string;
    dimensions: string;
    format: string;
    params: string;
    quality: string;
    progressive: string;
    subsampling: string;
    method: string;
    level: string;
    lossless: string;
    recompress: string;
  };
}>();

const emit = defineEmits<{
  confirm: [];
  cancel: [];
  recompress: [];
}>();

const originalSizeLabel = computed(() => formatBytes(props.originalSize));
const productSizeLabel = computed(() => formatBytes(props.productSize));
const savedLabel = computed(() => {
  if (props.originalSize <= 0) return '0%';
  const ratio = Math.round(((props.originalSize - props.productSize) / props.originalSize) * 100);
  return `${ratio}%`;
});

const onConfirm = () => emit('confirm');
const onCancel = () => emit('cancel');
const onRecompressClick = () => emit('recompress');
</script>

<style lang="scss" scoped>
.sim-preview {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  height: 100%;
  box-sizing: border-box;

  // 上方滚动容器：内容超出时滚动，底栏不随动
  &__body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  &__images {
    display: flex;
    flex-direction: column;
    gap: 12px;

    figure {
      margin: 0;

      img {
        // 宽度撑满（99% 预留纵向滚动条）、高度按原始比例自适应；溢出交给 __body 滚动处理
        display: block;
        width: 99%;
        height: auto;
        border: 1px solid var(--b3-border-color);
        border-radius: var(--b3-border-radius);
        background: var(--b3-theme-background);
      }

      figcaption {
        text-align: center;
        font-size: 12px;
        color: var(--b3-theme-on-surface);
        padding-top: 4px;
      }
    }
  }

  &__info {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 16px;
    font-size: 12px;
    color: var(--b3-theme-on-surface);
  }

  &__params {
    display: flex;
    flex-direction: column;
    gap: 8px;
    border: 1px solid var(--b3-border-color);
    border-radius: var(--b3-border-radius);
    padding: 10px;

    &-title {
      font-size: 12px;
      font-weight: bold;
      color: var(--b3-theme-on-surface);
    }

    .sim-preview__fields {
      display: flex;
      flex-direction: column;
      gap: 8px;

      label {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        font-size: 13px;

        .b3-slider {
          flex: 1;
          max-width: 220px;
        }

        .sim-preview__value {
          min-width: 36px;
          text-align: right;
          font-size: 12px;
          color: var(--b3-theme-on-surface);
        }

        .b3-select {
          min-width: 110px;
        }
      }
    }
  }

  &__actions {
    flex: none;
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    padding-top: 12px;
    border-top: 1px solid var(--b3-border-color);
  }
}
</style>
