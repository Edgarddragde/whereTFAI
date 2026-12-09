<script setup>
import { eventState } from '../../store/display.js';
import { fmtClock } from '../../lib/geo.js';

defineProps({ event: { type: Object, required: true } });
</script>

<template>
  <span class="time">{{ fmtClock(event.startMin) }}<i v-if="eventState(event) === 'live'" class="live">Live</i></span>
</template>

<style>
.time .live { display: flex; align-items: center; gap: 4px; margin-top: 2px; font-style: normal; font-size: 11px; font-weight: 700; color: #16a34a; }
.time .live::before { content: ''; width: 7px; height: 7px; border-radius: 50%; background: #22c55e; box-shadow: 0 0 0 3px rgba(34, 197, 94, 0.25); }
</style>
