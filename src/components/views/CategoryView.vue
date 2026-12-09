<script setup>
import { computed } from 'vue';
import SheetPanel from '../SheetPanel.vue';
import PlaceRow from '../rows/PlaceRow.vue';
import { S, campus } from '../../store/state.js';
import { CATEGORIES } from '../../lib/categories.js';
import { haversine } from '../../lib/geo.js';

const cat = computed(() => CATEGORIES[S.cat]);
const near = computed(() => (S.me && S.onCampus ? S.me : null));

const list = computed(() => {
  const ref = near.value;
  return campus.pois.filter(p => p.cat === S.cat)
    .concat(campus.places.filter(p => p.cats?.includes(S.cat)))
    .sort((a, b) => (ref ? haversine(ref, a.center) - haversine(ref, b.center) : (a.unnamed - b.unnamed) || a.name.localeCompare(b.name)));
});

const detail = p => (p.kind === 'poi' ? (p.host ? `in ${p.host.name}` : p.tags.operator || cat.value.one) : '');
</script>

<template>
  <SheetPanel :title="cat.label" :sub="`${list.length} on campus${near ? ' · nearest first' : ''}`" closable>
    <PlaceRow v-for="p in list" :key="p.id" :place="p" :detail="detail(p)" />
  </SheetPanel>
</template>
