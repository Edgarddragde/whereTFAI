<script setup>
import { computed } from 'vue';
import { S, campus } from '../store/state.js';
import { toggleCategory } from '../store/navigation.js';
import { CATEGORIES } from '../lib/categories.js';

const chips = computed(() => {
  if (S.status !== 'ready') return [];
  const counts = {};
  for (const p of campus.pois) counts[p.cat] = (counts[p.cat] || 0) + 1;
  return Object.entries(CATEGORIES).filter(([key]) => counts[key]);
});
</script>

<template>
  <div id="chips" role="toolbar" aria-label="Categories">
    <button v-for="[key, c] in chips" :key="key" :class="{ on: S.cat === key }" @click="toggleCategory(key)">
      <component :is="c.icon" :size="16" />{{ c.label }}
    </button>
  </div>
</template>

<style>
#chips {
  display: flex; gap: 8px; padding: 10px 12px 6px; overflow-x: auto; scrollbar-width: none;
  -webkit-overflow-scrolling: touch;
}
#chips::-webkit-scrollbar { display: none; }
#chips button {
  flex: none; display: flex; align-items: center; gap: 6px; height: 34px; padding: 0 13px;
  background: var(--bg); border-radius: 17px; box-shadow: 0 1px 6px rgba(0, 0, 0, 0.16);
  font-size: 14px; font-weight: 500; white-space: nowrap;
}
#chips button.on { background: var(--accent); color: #fff; }
</style>
