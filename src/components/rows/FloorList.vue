<script setup>
import { computed } from 'vue';
import { ArrowUpRight } from '@lucide/vue';
import { S, MIN_WALLS } from '../../store/state.js';
import { showFloor, hideFloor } from '../../store/navigation.js';
import { facility } from '../../store/display.js';

const props = defineProps({ place: { type: Object, required: true } });
const fac = computed(() => facility(props.place));

const floors = computed(() => (fac.value?.levels || []).map(l => {
  const rooms = l.rooms.filter(r => !r.kind);
  return {
    page: l.page,
    label: l.label,
    detail: l.scanned || rooms.length < 2 ? 'Room numbers not available' : `${rooms.length} rooms · ${rooms[0].n} to ${rooms[rooms.length - 1].n}`,
    usable: !!l.t && (l.walls || 0) >= MIN_WALLS && !props.place.noIndoor,
    action: rooms.length < 2 ? 'Show layout' : 'Show rooms'
  };
}));

const plan = computed(() => (/^https:\/\//.test(fac.value?.plan || '') ? fac.value.plan : null));
const unsure = computed(() => S.floor != null && fac.value?.levels.find(l => l.page === S.floor)?.unsure);
</script>

<template>
  <template v-if="floors.length">
    <h3>Floors <button v-if="S.floor != null" class="link" @click="hideFloor">Back to 3D</button></h3>
    <p v-if="unsure" class="hint">This plan may be turned around on the map. Check against the official PDF.</p>
    <template v-for="f in floors" :key="f.page">
      <button v-if="f.usable" class="row floor" :class="{ on: S.floor === f.page }" @click="showFloor(f.page)">
        <span class="row-main"><b>{{ f.label }}</b><small>{{ f.detail }}</small></span>
        <span class="row-meta">{{ S.floor === f.page ? 'Showing' : f.action }}</span>
      </button>
      <div v-else class="row">
        <span class="row-main"><b>{{ f.label }}</b><small>{{ f.detail }}</small></span>
        <span class="row-meta">No layout</span>
      </div>
    </template>
    <a v-if="plan" class="row" :href="plan" target="_blank" rel="noopener">
      <span class="row-main"><b>Floor plan</b><small>Official PDF</small></span>
      <span class="row-meta"><ArrowUpRight :size="16" /></span>
    </a>
  </template>
</template>

<style>
.row.floor .row-meta { color: var(--accent); }
.row.floor.on .row-meta { color: var(--accent); font-weight: 700; }
</style>
