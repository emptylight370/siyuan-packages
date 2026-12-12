<template>
  <div class="sim-preview">
    <div class="sim-preview__body">
      <div class="sim-preview__toolbar">
        <button
          class="b3-button b3-button--small"
          :class="{ 'is-active': layout === 'vertical' }"
          @click="layout = 'vertical'">
          {{ strings.vertical }}
        </button>
        <button
          class="b3-button b3-button--small"
          :class="{ 'is-active': layout === 'horizontal' }"
          @click="layout = 'horizontal'">
          {{ strings.horizontal }}
        </button>
      </div>
      <div class="sim-preview__images" :class="`is-${layout}`">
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
        <span
          ><b>{{ strings.originalSize }}</b
          >{{ originalSizeLabel }}</span
        >
        <span
          ><b>{{ strings.newSize }}</b
          >{{ productSizeLabel }}</span
        >
        <span
          ><b>{{ strings.saved }}</b
          >{{ savedLabel }}</span
        >
        <span
          ><b>{{ strings.dimensions }}</b
          >{{ width }} × {{ height }}</span
        >
        <span
          ><b>{{ strings.format }}</b
          >{{ formatName }}</span
        >
        <span v-if="similarity"
          ><b>{{ strings.similarity }}</b
          >{{ similarityLabel }}</span
        >
      </div>
    </div>
    <div class="sim-preview__footer">
      <div class="sim-preview__params">
        <div class="sim-preview__params-head">
          <span class="sim-preview__params-title">{{ strings.params }}</span>
          <button class="b3-button b3-button--small sim-preview__params-toggle" @click="paramsOpen = !paramsOpen">
            <svg><use :xlink:href="paramsOpen ? '#iconDown' : '#iconUp'"></use></svg>
          </button>
        </div>
        <div v-show="paramsOpen" class="sim-preview__fields">
          <template v-if="format === 'jpeg'">
            <label
              >{{ strings.quality }}
              <span
                class="b3-tooltips b3-tooltips__n sim-preview__help"
                :aria-label="strings.qualityTip"
                @click.stop.prevent
                ><svg><use xlink:href="#iconHelp"></use></svg
              ></span>
              <input v-model.number="params.quality" class="b3-slider" type="range" min="1" max="100" />
              <span class="sim-preview__value">{{ params.quality }}</span>
            </label>
            <label class="sim-preview__check">
              <input v-model="params.progressive" class="b3-switch" type="checkbox" />
              {{ strings.progressive }}
              <span
                class="b3-tooltips b3-tooltips__n sim-preview__help"
                :aria-label="strings.progressiveTip"
                @click.stop.prevent
                ><svg><use xlink:href="#iconHelp"></use></svg
              ></span>
            </label>
            <label class="sim-preview__check"
              >{{ strings.subsampling }}
              <span
                class="b3-tooltips b3-tooltips__n sim-preview__help"
                :aria-label="strings.subsamplingTip"
                @click.stop.prevent
                ><svg><use xlink:href="#iconHelp"></use></svg
              ></span>
              <select v-model="params.chromaSubsampling" class="b3-select">
                <option value="auto">Auto</option>
                <option value="444">4:4:4</option>
                <option value="420">4:2:0</option>
                <option value="411">4:1:1</option>
              </select>
            </label>
          </template>
          <template v-else-if="format === 'png'">
            <label
              >{{ strings.level }}
              <span
                class="b3-tooltips b3-tooltips__n sim-preview__help"
                :aria-label="strings.levelTip"
                @click.stop.prevent
                ><svg><use xlink:href="#iconHelp"></use></svg
              ></span>
              <input v-model.number="params.level" class="b3-slider" type="range" min="1" max="6" />
              <span class="sim-preview__value">{{ params.level }}</span>
            </label>
          </template>
          <template v-else-if="format === 'webp'">
            <label class="sim-preview__check">
              <input v-model="params.lossless" class="b3-switch" type="checkbox" />
              {{ strings.lossless }}
              <span
                class="b3-tooltips b3-tooltips__n sim-preview__help"
                :aria-label="strings.losslessTip"
                @click.stop.prevent
                ><svg><use xlink:href="#iconHelp"></use></svg
              ></span>
            </label>
            <label v-if="!params.lossless"
              >{{ strings.quality }}
              <input v-model.number="params.quality" class="b3-slider" type="range" min="1" max="100" />
              <span class="sim-preview__value">{{ params.quality }}</span>
            </label>
            <label
              >{{ strings.method }}
              <span
                class="b3-tooltips b3-tooltips__n sim-preview__help"
                :aria-label="strings.methodTip"
                @click.stop.prevent
                ><svg><use xlink:href="#iconHelp"></use></svg
              ></span>
              <input v-model.number="params.method" class="b3-slider" type="range" min="0" max="6" />
              <span class="sim-preview__value">{{ params.method }}</span>
            </label>
          </template>
          <template v-else-if="format === 'gif'">
            <!-- 动图固定无损帧优化，有损量化不适用（全局调色板污染），隐藏参数 -->
            <span v-if="animated" class="sim-preview__value">{{ strings.gifAnimated }}</span>
            <template v-else>
              <label class="sim-preview__check">
                <input v-model="params.lossless" class="b3-switch" type="checkbox" />
                {{ strings.gifLossless }}
              </label>
              <label v-if="!params.lossless"
                >{{ strings.gifQuality }}
                <input v-model.number="params.quality" class="b3-slider" type="range" min="1" max="100" />
                <span class="sim-preview__value">{{ params.quality }}</span>
              </label>
            </template>
          </template>
          <template v-else-if="format === 'tiff'">
            <!-- 有损档受设置面板「允许有损压缩」门控（allowLossy）：未启用时不出现 -->
            <template v-if="params.allowLossy">
              <label class="sim-preview__check">
                <input v-model="params.lossless" class="b3-switch" type="checkbox" />
                {{ strings.tiffLossless }}
              </label>
              <label v-if="!params.lossless"
                >{{ strings.tiffQuality }}
                <input v-model.number="params.quality" class="b3-slider" type="range" min="1" max="100" />
                <span class="sim-preview__value">{{ params.quality }}</span>
              </label>
            </template>
          </template>
          <template v-else-if="format === 'avif'">
            <label class="sim-preview__check">
              <input v-model="params.lossless" class="b3-switch" type="checkbox" />
              {{ strings.lossless }}
            </label>
            <label v-if="!params.lossless"
              >{{ strings.quality }}
              <span
                class="b3-tooltips b3-tooltips__n sim-preview__help"
                :aria-label="strings.avifQualityTip"
                @click.stop.prevent
                ><svg><use xlink:href="#iconHelp"></use></svg
              ></span>
              <input v-model.number="params.quality" class="b3-slider" type="range" min="1" max="100" />
              <span class="sim-preview__value">{{ params.quality }}</span>
            </label>
          </template>
          <details v-if="format === 'jpeg' || format === 'webp'" class="sim-preview__params-adv" @toggle="onAdvToggle">
            <summary>{{ advOpen ? strings.advancedExpanded : strings.advancedCollapsed }}</summary>
            <div class="sim-preview__params-adv-fields">
              <template v-if="format === 'jpeg'">
                <label class="sim-preview__check">
                  <input v-model="params.trellisMultipass" class="b3-switch" type="checkbox" />
                  {{ strings.trellis }}
                  <span
                    class="b3-tooltips b3-tooltips__n sim-preview__help"
                    :aria-label="strings.trellisTip"
                    @click.stop.prevent
                    ><svg><use xlink:href="#iconHelp"></use></svg
                  ></span>
                </label>
                <label
                  >{{ strings.trellisLoops }}
                  <span
                    class="b3-tooltips b3-tooltips__n sim-preview__help"
                    :aria-label="strings.trellisLoopsTip"
                    @click.stop.prevent
                    ><svg><use xlink:href="#iconHelp"></use></svg
                  ></span>
                  <input v-model.number="params.trellisLoops" class="b3-slider" type="range" min="1" max="5" />
                  <span class="sim-preview__value">{{ params.trellisLoops }}</span>
                </label>
              </template>
              <template v-else-if="format === 'webp'">
                <label class="sim-preview__check">
                  <input v-model="params.useSharpYuv" class="b3-switch" type="checkbox" />
                  {{ strings.sharpYuv }}
                  <span
                    class="b3-tooltips b3-tooltips__n sim-preview__help"
                    :aria-label="strings.sharpYuvTip"
                    @click.stop.prevent
                    ><svg><use xlink:href="#iconHelp"></use></svg
                  ></span>
                </label>
                <label v-if="params.lossless"
                  >{{ strings.nearLossless }}
                  <span
                    class="b3-tooltips b3-tooltips__n sim-preview__help"
                    :aria-label="strings.nearLosslessTip"
                    @click.stop.prevent
                    ><svg><use xlink:href="#iconHelp"></use></svg
                  ></span>
                  <input v-model.number="params.nearLossless" class="b3-slider" type="range" min="0" max="100" />
                  <span class="sim-preview__value">{{ params.nearLossless }}</span>
                </label>
              </template>
            </div>
          </details>
          <button class="b3-button b3-button--outline" :disabled="compressing" @click="onRecompressClick">
            {{ strings.recompress }}
          </button>
        </div>
      </div>
      <div class="sim-preview__actions">
        <button class="b3-button b3-button--outline" @click="onCancel">{{ strings.cancel }}</button>
        <button
          class="b3-button"
          :disabled="applyDisabled"
          :title="applyDisabled ? strings.noGain : undefined"
          @click="onConfirm">
          {{ strings.confirm }}
        </button>
      </div>
    </div>
  </div>
</template>
<script setup lang="ts">
import { computed, ref } from 'vue';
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
  animated: boolean;
  similarity?: { ssim: number; psnr: number };
  /** 当前产物无收益（no-gain）：禁用「应用」 */
  applyDisabled: boolean;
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
    vertical: string;
    horizontal: string;
    advancedCollapsed: string;
    advancedExpanded: string;
    trellis: string;
    trellisLoops: string;
    sharpYuv: string;
    nearLossless: string;
    gifLossless: string;
    gifQuality: string;
    tiffLossless: string;
    tiffQuality: string;
    qualityTip: string;
    progressiveTip: string;
    subsamplingTip: string;
    trellisTip: string;
    trellisLoopsTip: string;
    levelTip: string;
    losslessTip: string;
    methodTip: string;
    sharpYuvTip: string;
    nearLosslessTip: string;
    avifQualityTip: string;
    gifAnimated: string;
    similarity: string;
    noGain: string;
  };
}>();

const emit = defineEmits<{
  confirm: [];
  cancel: [];
  recompress: [];
}>();
// 布局自适应初值：横图（宽/高 > 1.2）适合上下堆叠（每张图更大），
// 竖图/方图适合左右对比（两图完整可见且同高对齐）；工具栏可手动切换
const layout = ref<'vertical' | 'horizontal'>(props.width / props.height > 1.2 ? 'vertical' : 'horizontal');

// 参数区域折叠状态：折叠后仅保留标题行与箭头按钮（保留高度以显示展开入口）
const paramsOpen = ref(true);
// 高级设置 details 折叠状态：经 @toggle 与原生 details 同步（收起/展开文案随之切换）
const advOpen = ref(false);
const onAdvToggle = (e: Event) => {
  advOpen.value = (e.target as HTMLDetailsElement).open;
};

// 信息行显示用格式名：由机器值派生（不设单独的 formatLabel prop，避免双数据源）
const FORMAT_NAMES: Record<string, string> = {
  jpeg: 'JPEG',
  png: 'PNG',
  webp: 'WebP',
  avif: 'AVIF',
  gif: 'GIF',
  tiff: 'TIFF',
};
const formatName = computed(() => FORMAT_NAMES[props.format] ?? props.format.toUpperCase());

const originalSizeLabel = computed(() => formatBytes(props.originalSize));
const productSizeLabel = computed(() => formatBytes(props.productSize));
// 相似度展示：SSIM 百分比 + PSNR（像素级一致时 PSNR 记 ∞）
const similarityLabel = computed(() => {
  const s = props.similarity;
  if (!s) return '';
  const psnr = Number.isFinite(s.psnr) ? `${s.psnr.toFixed(1)} dB` : '∞';
  return `SSIM ${(s.ssim * 100).toFixed(2)}% · PSNR ${psnr}`;
});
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

  // 上方滚动容器：仅图片区可能滚动，底栏（参数+按钮）固定不随动
  &__body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  &__toolbar {
    display: flex;
    justify-content: flex-end;
    gap: 4px;

    .b3-button.is-active {
      background: var(--b3-theme-primary);
      color: var(--b3-theme-primary-text);
    }
  }
  // 图片区不参与 flex 收缩（上下堆叠保持自然高度，溢出由 __body 滚动）；
  // 左右模式才等高填充（flex:1 + min-height:0，两图 contain 完整可见）
  &__images {
    display: flex;
    flex-direction: column;
    gap: 12px;

    &.is-horizontal {
      flex: 1;
      min-height: 0;
      flex-direction: row;
    }

    figure {
      margin: 0;
      display: flex;
      flex-direction: column;

      img {
        display: block;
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
    // 上下堆叠：宽度撑满（99% 预留纵向滚动条）、高度自适应，溢出走 __body 滚动
    &.is-vertical figure img {
      width: 99%;
      height: auto;
    }

    // 左右对比：两图各占一半宽、等高 contain，完整可见且同高对齐
    &.is-horizontal figure {
      flex: 1;
      min-height: 0;
      min-width: 0;

      img {
        flex: 1;
        min-height: 0;
        width: 100%;
        height: 100%;
        object-fit: contain;
      }
    }
  }
  // 信息行：处理前后对比（大小/节省/尺寸/格式），随图片区底部展示
  &__info {
    flex: none;
    display: flex;
    flex-wrap: wrap;
    gap: 4px 16px;
    font-size: 12px;
    color: var(--b3-theme-on-surface);

    b {
      font-weight: 500;
      margin-right: 4px;
      color: var(--b3-theme-on-background);
    }
  }

  // 问号说明图标：b3-tooltips 的锚点（方向统一 __n 顶部弹出）
  &__help {
    display: inline-flex;
    width: 12px;
    height: 12px;
    margin-left: 2px;
    flex-shrink: 0;
    vertical-align: middle;
    fill: var(--b3-theme-on-surface);
    cursor: help;

    svg {
      width: 100%;
      height: 100%;
    }
  }

  // 固定底栏：参数 + 按钮，常驻可见
  &__footer {
    flex: none;
    border-top: 1px solid var(--b3-border-color);
    padding-top: 8px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  &__params {
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 12px;
    color: var(--b3-theme-on-surface);
    &-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }

    &-toggle {
      padding: 2px 6px;

      svg {
        width: 12px;
        height: 12px;
        fill: currentColor;
      }
    }

    &-title {
      font-weight: bold;
    }

    .sim-preview__fields {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px 16px;

      label {
        display: flex;
        align-items: center;
        gap: 6px;

        .b3-slider {
          width: 140px;
        }

        .b3-select {
          max-width: 110px;
        }
      }

      .sim-preview__value {
        min-width: 28px;
        text-align: right;
      }
    }

    // 高级设置折叠框：占满一行（fields 是 wrap 容器），展开后字段布局与外层一致
    &-adv {
      flex-basis: 100%;

      summary {
        cursor: pointer;
        user-select: none;
        font-weight: 500;
        list-style: none;

        // 文本后的实心三角：收起时向右、展开时向下（CSS border 三角）
        &::after {
          content: '';
          display: inline-block;
          margin-left: 4px;
          border: 4px solid transparent;
          border-left-color: currentColor;
          vertical-align: middle;
        }

        &::-webkit-details-marker {
          display: none;
        }
      }

      &[open] summary::after {
        border-left-color: transparent;
        border-top-color: currentColor;
        transform: translateY(2px);
      }
    }

    &-adv-fields {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px 16px;
      padding: 4px 0 0 12px;
    }
  }
  &__actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }
}
</style>
