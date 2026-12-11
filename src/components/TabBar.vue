<script setup>
import { Map, Star, Calendar } from '@lucide/vue';
import { S } from '../store/state.js';
import { setTab } from '../store/navigation.js';

const TABS = [
  { id: 'explore', label: 'Explore', icon: Map },
  { id: 'events', label: 'Events', icon: Star },
  { id: 'schedule', label: 'Schedule', icon: Calendar }
];
</script>

<template>
  <nav id="tabs" aria-label="Sections">
    <button v-for="t in TABS" :key="t.id" :class="{ on: S.tab === t.id }" @click="setTab(t.id)">
      <component :is="t.icon" :size="22" />
      {{ t.label }}
    </button>
  </nav>
</template>

<style>
#tabs {
  position: absolute; left: 0; bottom: 0; width: var(--ui-w); z-index: 7; display: flex;
  height: calc(var(--tabs-h) + var(--safe-bottom)); padding-bottom: var(--safe-bottom);
  background: var(--bg); border-top: 1px solid var(--line);
}
#tabs button { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; font-size: 11px; font-weight: 600; color: var(--muted); }
#tabs button.on { color: var(--accent); }
@media (min-width: 760px) {
  #tabs { left: 12px; bottom: 12px; border-radius: 16px; border: 0; box-shadow: var(--shadow); }
}
</style>
