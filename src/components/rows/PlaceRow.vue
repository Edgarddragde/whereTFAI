<script setup>
import { computed } from 'vue';
import { pickPlace } from '../../store/navigation.js';
import { placeSub, placeBadge, distFromMe } from '../../store/display.js';
import { walkMinutes } from '../../lib/geo.js';

const props = defineProps({ place: { type: Object, required: true }, detail: { type: String, default: '' } });
const badge = computed(() => placeBadge(props.place));
const dist = computed(() => distFromMe(props.place));
</script>

<template>
  <button class="row" @click="pickPlace(place)">
    <span class="badge" :class="badge.cls" :style="{ '--c': badge.color }"><component :is="badge.icon" v-if="badge.icon" :size="20" />{{ badge.text }}</span>
    <span class="row-main"><b>{{ place.name }}</b><small>{{ detail || placeSub(place) }}</small></span>
    <span v-if="dist != null" class="row-meta">{{ walkMinutes(dist) }} min</span>
  </button>
</template>
