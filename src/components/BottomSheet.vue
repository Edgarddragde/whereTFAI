<script setup>
import { computed, watchEffect } from 'vue';
import { sheet, sheetHeight } from '../store/sheet.js';

const visible = computed(() => sheetHeight());
const style = computed(() => ({
  height: `${sheet.heights.full}px`,
  transform: `translateY(${sheet.heights.full - (sheet.drag ?? visible.value)}px)`,
  '--visible': `${visible.value}px`
}));

watchEffect(() => document.documentElement.style.setProperty('--sheet-visible', `${visible.value}px`));
</script>

<template>
  <section id="sheet" aria-live="polite" :data-snap="sheet.snap" :class="{ dragging: sheet.drag != null || sheet.instant }" :style="style">
    <slot />
  </section>
</template>

<style>
#sheet {
  position: absolute; left: 0; width: var(--ui-w); z-index: 6;
  bottom: calc(var(--tabs-h) + var(--safe-bottom));
  background: var(--bg); border-radius: 18px 18px 0 0; box-shadow: 0 -2px 16px rgba(0, 0, 0, 0.14);
  display: flex; flex-direction: column;
  transition: transform 0.28s cubic-bezier(0.2, 0.8, 0.2, 1);
  will-change: transform;
}
#sheet.dragging { transition: none; }
#sheet[data-snap="peek"] #sheet-body { visibility: hidden; }
@media (min-width: 760px) {
  #sheet { left: 12px; border-radius: 18px; bottom: calc(var(--tabs-h) + 20px); }
}
@media (prefers-reduced-motion: reduce) {
  #sheet { transition: none; }
}
</style>
