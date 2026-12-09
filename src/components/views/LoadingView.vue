<script setup>
import SheetPanel from '../SheetPanel.vue';
import { S } from '../../store/state.js';
</script>

<template>
  <SheetPanel :title="S.status === 'failed' ? 'Could not load the map' : 'Loading map…'">
    <p v-if="S.status === 'failed'" class="empty">Check your connection and reload.</p>
  </SheetPanel>
</template>
