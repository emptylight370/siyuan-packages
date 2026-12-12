<template>
  <span class="cns">
    <input
      type="range"
      class="b3-slider"
      :min="min"
      :max="max"
      :step="step"
      :disabled="disabled"
      :value="modelValue"
      @input="onSliderInput" />
    <button class="cns__btn" :disabled="disabled || modelValue <= min" @click="stepBy(-1)">−</button>
    <span class="cns__value">{{ modelValue }}</span>
    <button class="cns__btn" :disabled="disabled || modelValue >= max" @click="stepBy(1)">＋</button>
  </span>
</template>

<script lang="ts" setup>
// 数值滑条 + 步进值（− 值 ＋）一体：三个控件编辑同一个 modelValue。
// 分工：滑条粗调、−/＋ 逐个微调（无长按连发）；方向键/PageUp/PageDown 为
// 原生 range 自带能力。滑条宽度由消费方经 --cns-slider-width 控制（默认 140px）。
const {
  modelValue,
  min,
  max,
  step = 1,
  disabled = false,
} = defineProps<{
  modelValue: number;
  min: number;
  max: number;
  step?: number;
  disabled?: boolean;
}>();
const emit = defineEmits<{ 'update:modelValue': [number] }>();

const clamp = (v: number) => Math.min(max, Math.max(min, v));
function onSliderInput(e: Event) {
  emit('update:modelValue', clamp((e.target as HTMLInputElement).valueAsNumber));
}
function stepBy(dir: number) {
  emit('update:modelValue', clamp(modelValue + dir * step));
}
</script>

<style lang="scss" scoped>
.cns {
  display: inline-flex;
  align-items: center;
  gap: 4px;

  .b3-slider {
    width: var(--cns-slider-width, 140px);
  }
}
.cns__btn {
  border: none;
  background: transparent;
  color: var(--b3-theme-on-surface);
  font-size: 12px;
  line-height: 1;
  padding: 0 2px;
  cursor: pointer;

  &:hover:not(:disabled) {
    color: var(--b3-theme-primary);
  }
  &:disabled {
    opacity: 0.4;
    cursor: default;
  }
}
.cns__value {
  min-width: 28px;
  text-align: center;
}
</style>
