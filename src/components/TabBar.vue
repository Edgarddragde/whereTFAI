<script setup>
import { S } from '../store/state.js';
import { setTab } from '../store/navigation.js';

const TABS = [
  { id: 'explore', label: 'Explore', paths: ['m9 4-6 2.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5z', 'M9 4v13.5M15 6.5V20'] },
  { id: 'events', label: 'Events', paths: ['m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-3-5.4 3 1.1-6L3.2 9.4l6.1-.8z'] },
  { id: 'schedule', label: 'Schedule', rect: true, paths: ['M3.5 10h17M8 3v4M16 3v4'] }
];
</script>

<template>
  <nav id="tabs" aria-label="Sections">
    <button v-for="t in TABS" :key="t.id" :class="{ on: S.tab === t.id }" @click="setTab(t.id)">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect v-if="t.rect" x="3.5" y="5" width="17" height="15" rx="2.5" />
        <path v-for="d in t.paths" :key="d" :d="d" />
      </svg>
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
