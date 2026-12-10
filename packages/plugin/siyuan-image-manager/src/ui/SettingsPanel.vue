<!-- 设置面板：SySettingPanel（共享 lib）承载，按格式分组的全局默认压缩参数。
     数据契约：调用方传入 reactive 的 FormatParams 副本（面板直接编辑其字段），
     「保存」按钮 emit save（调用方读取同一对象落盘）；「恢复默认值」把字段
     重置为 DEFAULT_PARAMS（仅内存态，仍需保存落盘）。关闭即弃，无还原逻辑。 -->
<template>
  <SySettingPanel
    v-model:show="show"
    :z-index="21"
    :width="mobile ? '92vw' : '720px'"
    :height="mobile ? '92vh' : '80vh'"
    @close="onClose">
    <template #header>
      <h2>{{ strings.title }}</h2>
    </template>

    <template #default>
      <div class="fn__flex-column" style="width: 100%">
        <div class="fn__flex-1 sim-settings__scroll">
          <!-- JPEG -->
          <section class="sim-settings__group">
            <h3 class="sim-settings__group-title">JPEG</h3>
            <div class="sim-settings__fields">
              <label class="sim-settings__row">
                <span class="sim-settings__name"
                  >{{ strings.quality }}
                  <span
                    class="b3-tooltips b3-tooltips__ne sim-settings__help"
                    :aria-label="strings.qualityTip"
                    @click.stop.prevent
                    ><svg><use xlink:href="#iconHelp"></use></svg
                  ></span>
                </span>
                <input v-model.number="params.jpeg.quality" class="b3-slider" type="range" min="1" max="100" />
                <span class="sim-settings__value">{{ params.jpeg.quality }}</span>
              </label>
              <label class="sim-settings__row">
                <span class="sim-settings__name"
                  >{{ strings.progressive }}
                  <span
                    class="b3-tooltips b3-tooltips__ne sim-settings__help"
                    :aria-label="strings.progressiveTip"
                    @click.stop.prevent
                    ><svg><use xlink:href="#iconHelp"></use></svg
                  ></span>
                </span>
                <input v-model="params.jpeg.progressive" class="b3-switch" type="checkbox" />
              </label>
              <label class="sim-settings__row">
                <span class="sim-settings__name"
                  >{{ strings.subsampling }}
                  <span
                    class="b3-tooltips b3-tooltips__ne sim-settings__help"
                    :aria-label="strings.subsamplingTip"
                    @click.stop.prevent
                    ><svg><use xlink:href="#iconHelp"></use></svg
                  ></span>
                </span>
                <select v-model="params.jpeg.chromaSubsampling" class="b3-select">
                  <option value="auto">Auto</option>
                  <option value="444">4:4:4</option>
                  <option value="420">4:2:0</option>
                  <option value="411">4:1:1</option>
                </select>
              </label>
            </div>
            <details class="sim-settings__adv">
              <summary>{{ strings.advanced }}</summary>
              <div class="sim-settings__fields">
                <label class="sim-settings__row">
                  <span class="sim-settings__name"
                    >{{ strings.trellis }}
                    <span
                      class="b3-tooltips b3-tooltips__ne sim-settings__help"
                      :aria-label="strings.trellisTip"
                      @click.stop.prevent
                      ><svg><use xlink:href="#iconHelp"></use></svg
                    ></span>
                  </span>
                  <input v-model="params.jpeg.trellisMultipass" class="b3-switch" type="checkbox" />
                </label>
                <label class="sim-settings__row">
                  <span class="sim-settings__name"
                    >{{ strings.trellisLoops }}
                    <span
                      class="b3-tooltips b3-tooltips__ne sim-settings__help"
                      :aria-label="strings.trellisLoopsTip"
                      @click.stop.prevent
                      ><svg><use xlink:href="#iconHelp"></use></svg
                    ></span>
                  </span>
                  <input v-model.number="params.jpeg.trellisLoops" class="b3-slider" type="range" min="1" max="5" />
                  <span class="sim-settings__value">{{ params.jpeg.trellisLoops }}</span>
                </label>
              </div>
            </details>
          </section>

          <!-- PNG -->
          <section class="sim-settings__group">
            <h3 class="sim-settings__group-title">PNG</h3>
            <div class="sim-settings__fields">
              <label class="sim-settings__row">
                <span class="sim-settings__name"
                  >{{ strings.level }}
                  <span
                    class="b3-tooltips b3-tooltips__ne sim-settings__help"
                    :aria-label="strings.levelTip"
                    @click.stop.prevent
                    ><svg><use xlink:href="#iconHelp"></use></svg
                  ></span>
                </span>
                <input v-model.number="params.png.level" class="b3-slider" type="range" min="1" max="6" />
                <span class="sim-settings__value">{{ params.png.level }}</span>
              </label>
            </div>
          </section>

          <!-- WebP -->
          <section class="sim-settings__group">
            <h3 class="sim-settings__group-title">WebP</h3>
            <div class="sim-settings__fields">
              <label class="sim-settings__row">
                <span class="sim-settings__name"
                  >{{ strings.lossless }}
                  <span
                    class="b3-tooltips b3-tooltips__ne sim-settings__help"
                    :aria-label="strings.losslessTip"
                    @click.stop.prevent
                    ><svg><use xlink:href="#iconHelp"></use></svg
                  ></span>
                </span>
                <input v-model="params.webp.lossless" class="b3-switch" type="checkbox" />
              </label>
              <label v-if="!params.webp.lossless" class="sim-settings__row">
                <span class="sim-settings__name">{{ strings.quality }}</span>
                <input v-model.number="params.webp.quality" class="b3-slider" type="range" min="1" max="100" />
                <span class="sim-settings__value">{{ params.webp.quality }}</span>
              </label>
              <label class="sim-settings__row">
                <span class="sim-settings__name"
                  >{{ strings.method }}
                  <span
                    class="b3-tooltips b3-tooltips__ne sim-settings__help"
                    :aria-label="strings.methodTip"
                    @click.stop.prevent
                    ><svg><use xlink:href="#iconHelp"></use></svg
                  ></span>
                </span>
                <input v-model.number="params.webp.method" class="b3-slider" type="range" min="0" max="6" />
                <span class="sim-settings__value">{{ params.webp.method }}</span>
              </label>
              <label class="sim-settings__row">
                <span class="sim-settings__name"
                  >{{ strings.sharpYuv }}
                  <span
                    class="b3-tooltips b3-tooltips__ne sim-settings__help"
                    :aria-label="strings.sharpYuvTip"
                    @click.stop.prevent
                    ><svg><use xlink:href="#iconHelp"></use></svg
                  ></span>
                </span>
                <input v-model="params.webp.useSharpYuv" class="b3-switch" type="checkbox" />
              </label>
              <!-- 近无损仅无损模式下生效（libwebp near_lossless 仅作用于 lossless 编码） -->
              <label v-if="params.webp.lossless" class="sim-settings__row">
                <span class="sim-settings__name"
                  >{{ strings.nearLossless }}
                  <span
                    class="b3-tooltips b3-tooltips__ne sim-settings__help"
                    :aria-label="strings.nearLosslessTip"
                    @click.stop.prevent
                    ><svg><use xlink:href="#iconHelp"></use></svg
                  ></span>
                </span>
                <input v-model.number="params.webp.nearLossless" class="b3-slider" type="range" min="0" max="100" />
                <span class="sim-settings__value">{{ params.webp.nearLossless }}</span>
              </label>
            </div>
          </section>

          <!-- AVIF -->
          <section class="sim-settings__group">
            <h3 class="sim-settings__group-title">AVIF</h3>
            <div class="sim-settings__fields">
              <label class="sim-settings__row">
                <span class="sim-settings__name">{{ strings.lossless }}</span>
                <input v-model="params.avif.lossless" class="b3-switch" type="checkbox" />
              </label>
              <label v-if="!params.avif.lossless" class="sim-settings__row">
                <span class="sim-settings__name"
                  >{{ strings.quality }}
                  <span
                    class="b3-tooltips b3-tooltips__ne sim-settings__help"
                    :aria-label="strings.avifQualityTip"
                    @click.stop.prevent
                    ><svg><use xlink:href="#iconHelp"></use></svg
                  ></span>
                </span>
                <input v-model.number="params.avif.quality" class="b3-slider" type="range" min="1" max="100" />
                <span class="sim-settings__value">{{ params.avif.quality }}</span>
              </label>
            </div>
          </section>

          <!-- GIF -->
          <section class="sim-settings__group">
            <h3 class="sim-settings__group-title">GIF</h3>
            <p class="sim-settings__note">{{ strings.gifNote }}</p>
            <div class="sim-settings__fields">
              <label class="sim-settings__row">
                <span class="sim-settings__name">{{ strings.gifLossless }}</span>
                <input v-model="params.gif.lossless" class="b3-switch" type="checkbox" />
              </label>
              <label v-if="!params.gif.lossless" class="sim-settings__row">
                <span class="sim-settings__name">{{ strings.gifQuality }}</span>
                <input v-model.number="params.gif.quality" class="b3-slider" type="range" min="1" max="100" />
                <span class="sim-settings__value">{{ params.gif.quality }}</span>
              </label>
            </div>
          </section>

          <!-- TIFF：仅有损档门控开关；lossless/quality 在压缩弹窗内选择 -->
          <section class="sim-settings__group">
            <h3 class="sim-settings__group-title">TIFF</h3>
            <div class="sim-settings__fields">
              <label class="sim-settings__row">
                <span class="sim-settings__name">{{ strings.tiffAllowLossy }}</span>
                <input v-model="params.tiff.allowLossy" class="b3-switch" type="checkbox" />
              </label>
            </div>
            <p class="sim-settings__note sim-settings__note--warning">{{ strings.tiffWarning }}</p>
          </section>
        </div>

        <div class="sim-settings__actions">
          <SyButton class="sim-settings__btn" @click="restoreDefaults">{{ strings.restore }}</SyButton>
          <SyButton class="sim-settings__btn" @click="onSaveClick">{{ strings.save }}</SyButton>
        </div>
      </div>
    </template>
  </SySettingPanel>
</template>

<script setup lang="ts">
import { SyButton, SySettingPanel } from 'sy-vite-component';
import { DEFAULT_PARAMS, type FormatParams } from '../core/settings';
import type { SettingsStrings } from './settings';

const props = defineProps<{
  /** 全局默认参数（reactive 副本，面板直接编辑；保存由调用方读取同一对象落盘） */
  params: FormatParams;
  mobile: boolean;
  strings: SettingsStrings;
}>();

const emit = defineEmits<{ save: []; close: [] }>();

const show = defineModel<boolean>('show', { default: true });

const onClose = () => {
  show.value = false;
  emit('close');
};

/** 保存后关闭面板：落盘在调用方的 save 处理中异步进行，参数快照已同步取得，卸载不影响写入 */
const onSaveClick = () => {
  emit('save');
  onClose();
};

/** 恢复默认值：仅重置内存态（仍需「保存」落盘）。 */
const restoreDefaults = () => {
  Object.assign(props.params, structuredClone(DEFAULT_PARAMS));
};
</script>

<style lang="scss" scoped>
.sim-settings {
  &__scroll {
    overflow-y: auto;
    padding-right: 4px;
  }

  &__group {
    padding: 8px 0;

    & + .sim-settings__group {
      border-top: 1px solid var(--b3-border-color);
    }
  }

  &__group-title {
    margin: 0 0 8px;
    font-size: 13px;
    font-weight: bold;
  }

  &__fields {
    display: flex;
    flex-direction: column;
    gap: 8px;
    font-size: 12px;
    color: var(--b3-theme-on-surface);
  }

  &__row {
    display: flex;
    align-items: center;
    gap: 8px;

    .b3-slider {
      width: 160px;
    }

    .b3-select {
      max-width: 120px;
    }
  }

  &__name {
    min-width: 180px;
    display: inline-flex;
    align-items: center;
  }

  &__value {
    min-width: 28px;
    text-align: right;
  }

  // 问号说明图标：与预览面板同款（b3-tooltips 锚点，顶部弹出）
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

  &__adv {
    margin-top: 8px;

    summary {
      cursor: pointer;
      user-select: none;
      font-size: 12px;
      color: var(--b3-theme-on-surface);
    }

    .sim-settings__fields {
      margin-top: 8px;
    }
  }

  &__note {
    margin: 0 0 8px;
    font-size: 12px;
    color: var(--b3-theme-on-surface);

    &--warning {
      color: var(--b3-callout-warning);
    }
  }

  &__actions {
    flex: none;
    border-top: 1px solid var(--b3-border-color);
    padding-top: 8px;
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }
}
</style>
