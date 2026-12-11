<script setup>
import { computed } from 'vue';
import { LocateFixed } from '@lucide/vue';
import SheetPanel from '../SheetPanel.vue';
import PlaceRow from '../rows/PlaceRow.vue';
import { S, ME, campus } from '../../store/state.js';
import { startFromMe } from '../../store/navigation.js';
import { plural } from '../../store/display.js';

const results = computed(() => (S.query
  ? campus.search(S.query)
  : campus.places.filter(p => p.kind === 'building').sort((a, b) => a.name.localeCompare(b.name))));

const title = computed(() => {
  if (S.pick) return S.stops.length === 1 ? 'Where are you starting?' : 'Add a stop';
  return S.query ? plural(results.value.length, 'result') : 'All buildings';
});

const offerMe = computed(() => S.pick && S.me && S.onCampus && !S.stops.includes(ME));
</script>

<template>
  <SheetPanel :title="title" closable>
    <button v-if="offerMe" class="row" @click="startFromMe">
      <span class="badge me"><LocateFixed :size="20" /></span><span class="row-main"><b>My location</b></span>
    </button>
    <PlaceRow v-for="p in results" :key="p.id" :place="p" />
    <p v-if="!results.length" class="empty">Nothing found for “{{ S.query }}”. Try a building name or number.</p>
  </SheetPanel>
</template>
