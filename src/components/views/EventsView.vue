<script setup>
import { computed } from 'vue';
import SheetPanel from '../SheetPanel.vue';
import EventRow from '../rows/EventRow.vue';
import { campus } from '../../store/state.js';
import { currentEvents, eventState, eventsLabel, plural } from '../../store/display.js';

const list = computed(() => currentEvents());

const sub = computed(() => {
  const n = list.value.length;
  if (!n) return '';
  const mapped = list.value.filter(e => e.place).length;
  const live = list.value.filter(e => eventState(e) === 'live').length;
  return [
    plural(n, 'event'),
    live ? `${live} live now` : '',
    `${mapped} on the map`,
    n > mapped ? `${n - mapped} list only` : ''
  ].filter(Boolean).join(' · ');
});
</script>

<template>
  <SheetPanel :title="`Events · ${eventsLabel()}`" :sub="sub">
    <EventRow v-for="e in list" :key="e.id" :event="e" />
    <p v-if="!list.length" class="empty">{{ campus.events.length ? 'No more events today.' : 'No events listed.' }}</p>
  </SheetPanel>
</template>
