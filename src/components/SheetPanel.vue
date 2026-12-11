<script setup>
import { X } from '@lucide/vue';
import { dragHandlers } from '../store/sheet.js';
import { closeSheet } from '../store/navigation.js';

defineProps({
  title: { type: String, default: '' },
  sub: { type: String, default: '' },
  closable: Boolean
});
</script>

<template>
  <div class="sheet-head" v-on="dragHandlers">
    <span class="grip"></span>
    <div class="sheet-titles">
      <h2 id="sheet-title">{{ title }}</h2>
      <p v-if="sub" id="sheet-sub">{{ sub }}</p>
    </div>
    <button v-if="closable" id="sheet-close" aria-label="Close" @click="closeSheet"><X :size="18" /></button>
  </div>
  <div id="sheet-body">
    <slot />
  </div>
</template>

<style>
.sheet-head {
  position: relative; flex: none; display: flex; align-items: center; gap: 10px;
  padding: 20px 16px 10px; min-height: 78px; touch-action: none; cursor: grab; user-select: none;
}
.grip { position: absolute; top: 8px; left: 50%; width: 38px; height: 4px; margin-left: -19px; border-radius: 2px; background: var(--line); }
.sheet-titles { flex: 1; min-width: 0; }
#sheet-title { font-size: 20px; font-weight: 700; line-height: 1.2; overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
#sheet-sub { color: var(--muted); font-size: 14px; margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
#sheet-close { flex: none; width: 34px; height: 34px; border-radius: 50%; background: var(--bg-2); color: var(--muted); display: grid; place-items: center; }
#sheet-body {
  flex: none; overflow-y: auto; overscroll-behavior: contain; -webkit-overflow-scrolling: touch;
  padding: 0 16px 20px; height: calc(var(--visible, 300px) - 78px);
}
</style>
