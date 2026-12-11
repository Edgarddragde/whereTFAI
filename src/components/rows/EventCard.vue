<script setup>
import { computed } from 'vue';
import { ArrowUpRight } from '@lucide/vue';
import { isLink } from '../../store/display.js';
import { fmtClock } from '../../lib/geo.js';

const props = defineProps({ event: { type: Object, required: true } });

const where = computed(() => {
  const e = props.event;
  if (e.roomAt) return `Room ${e.roomAt.n} · ${e.roomAt.label}`;
  if (e.room) return `Room ${String(e.room).replace(/^0+/, '')} · room not on the map, showing the building`;
  return 'Showing the building';
});
</script>

<template>
  <div class="event-card">
    <span class="time">{{ fmtClock(event.startMin) }}</span>
    <span class="row-main"><b>{{ event.title }}</b><small>{{ where }}</small></span>
    <a v-if="isLink(event.link)" class="link" :href="event.link" target="_blank" rel="noopener">Details <ArrowUpRight :size="14" /></a>
  </div>
</template>

<style>
.event-card { display: flex; align-items: center; gap: 12px; margin: 0 0 12px; padding: 12px; border-radius: 14px; background: color-mix(in srgb, #7c3aed 12%, transparent); }
.event-card .time { color: #7c3aed; }
.event-card .link { color: #7c3aed; padding: 6px 0 6px 6px; white-space: nowrap; text-decoration: none; }
</style>
