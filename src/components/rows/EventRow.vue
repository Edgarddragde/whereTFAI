<script setup>
import EventTime from './EventTime.vue';
import { openEvent } from '../../store/navigation.js';
import { eventWhere } from '../../store/display.js';

defineProps({ event: { type: Object, required: true } });
</script>

<template>
  <button class="row" @click="openEvent(event)">
    <EventTime :event="event" />
    <span class="row-main"><b>{{ event.title }}</b><small>{{ eventWhere(event) }}</small></span>
    <span v-if="!event.place" class="row-meta">↗</span>
  </button>
</template>
